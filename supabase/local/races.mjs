// Two or more real sessions at once: what a SQL test file (one transaction) cannot show.
import assert from 'node:assert/strict';
import { connect } from './db.mjs';

const OWNER = '00000000-0000-0000-0000-0000000000a1';
const PHONES = ['00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d2'];
const CONFIG = { schema: 1, denominations: [10000, 5000], channels: [{ id: 'wolt', label: 'WOLT', type: 'delivery' }], maxExpenses: 30 };
const INPUTS = { schema: 2, counts: {}, channelCents: {}, expenses: [] };

/** A connection that acts as one signed-in person, like PostgREST does. */
async function as(database, uid, anonymous) {
  const db = await connect(database);
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: uid, role: 'authenticated', is_anonymous: anonymous })]);
  await db.query('set role authenticated');
  /** The function's result; `$n` parameters in order. */
  const call = async (sql, ...args) => (await db.query(`select ${sql} as r`, args)).rows[0].r;
  return { db, call, begin: () => db.query('begin'), commit: () => db.query('commit'), end: () => db.end() };
}

/** A shop with two joined phones (ΜΑΡΙΑ, ΝΙΚΟΣ signed in) and closing 1 of a `planned`-closing day. */
async function shop(database, planned = 3) {
  const root = await connect(database);
  await root.query(
    `insert into auth.users (id, instance_id, aud, role, email, is_anonymous, email_confirmed_at, created_at, updated_at)
     select u::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', case when u = $1 then 'a1@test.local' end, u <> $1, now(), now(), now()
       from unnest($2::text[]) u`, [OWNER, [OWNER, ...PHONES]]);
  const owner = await as(database, OWNER, false);
  const id = await owner.call(`public.create_shop('Shop', $1)`, CONFIG);
  await owner.db.query(`select public.set_closing_plan($1, $2, 'separate')`, [id, planned]);
  const key = await owner.call('public.owner_get_join_key($1)', id);
  const phones = [];
  for (const [i, uid] of PHONES.entries()) {
    const staff = await owner.call('public.create_staff($1, $2, $3)', id, ['ΜΑΡΙΑ', 'ΝΙΚΟΣ'][i], '123456');
    const phone = await as(database, uid, true);
    await phone.call(`public.join_shop($1, 'Ταμείο')`, key);
    const session = await phone.call(`public.staff_sign_in($1, '123456')`, staff);
    phones.push({ ...phone, uid, staff, token: session.token });
  }
  const closing = (await phones[0].call('public.get_open_closing($1)', phones[0].token)).closing;
  const date = closing.business_date;
  const actions = {
    write: (p, text, no = 1, field = 'c:wolt') => p.call('public.set_closing_field($1, $2, $3, $4, null, $5)', p.token, date, field, { text }, no),
    submit: (p, revision, k, no = 1) => p.call('public.submit_closing($1, $2, $3, $4, $5, $6, $7)', p.token, closing.config_id, date, INPUTS, revision, k, no),
    start: (p, no = 1) => p.call('public.start_next_closing($1, $2, $3)', p.token, date, no),
    save: (expected, k, revision, no = 1) =>
      owner.call('public.owner_save_closing($1, $2, $3, $4, $5, $6, $7, $8)', id, date, closing.config_id, INPUTS, expected, k, revision, no),
  };
  const end = async () => {
    for (const c of [owner, ...phones]) await c.end();
    await root.end();
  };
  return { id, key, root, owner, phones, closing, date, ...actions, end };
}

/** `first` runs inside an open transaction; `second` must wait for it; then `first` commits. Returns both results. */
async function behind(root, holder, first, second) {
  await holder.begin();
  const a = await first();
  let settled = false;
  const pending = second().finally(() => (settled = true));
  pending.catch(() => {}); // reported by the caller's await below
  for (let i = 0; ; i++) {
    const { rows } = await root.query(`select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`);
    if (rows.length > 0) break;
    assert(!settled && i < 500, 'the second session did not wait for the first');
    await new Promise((r) => setTimeout(r, 5));
  }
  await holder.commit();
  return [a, await pending];
}

const scenario = (run, planned) => async (database) => {
  const s = await shop(database, planned);
  try {
    return await run(s);
  } finally {
    await s.end();
  }
};
const message = (p) => p.then(() => 'ok', (e) => e.message);

export const races = [
  ['two starts open one closing', scenario(async (s) => {
    const [a, b] = s.phones;
    assert.equal((await s.submit(a, 0, 'k1')).ok, true);
    const [first, second] = await behind(s.root, a, () => s.start(a), () => s.start(b));
    assert.deepEqual([first.ok, first.closing.closing_no, second.ok, second.closing.closing_no], [true, 2, true, 2]);
    assert.equal((await s.root.query('select count(*)::int as n from public.open_closings')).rows[0].n, 2);
  })],
  ['a write and a submit that waited for a start are refused', scenario(async (s) => {
    const [a, b] = s.phones;
    await s.submit(a, 0, 'k1');
    const [, write] = await behind(s.root, a, () => s.start(a), () => s.write(b, '5'));
    assert.deepEqual(write, { ok: false, error: 'wrong_closing' });
    await s.submit(a, 0, 'k2', 2);
    const [, submit] = await behind(s.root, a, () => s.start(a, 2), () => s.submit(b, 0, 'k3', 2));
    assert.equal(submit.error, 'wrong_closing');
    assert.equal((await s.root.query('select count(*)::int as n from public.closings')).rows[0].n, 2);
  })],
  ['a start that waited for a write is refused', scenario(async (s) => {
    const [a, b] = s.phones;
    await s.submit(a, 0, 'k1');
    const [, start] = await behind(s.root, a, () => s.write(a, '7'), () => s.start(b));
    assert.equal(start.error, 'not_submitted');
  })],
  ['a submit that waited for a write is refused with the new revision', scenario(async (s) => {
    const [a, b] = s.phones;
    const [, submit] = await behind(s.root, a, () => s.write(a, '7'), () => s.submit(b, 0, 'k1'));
    assert.deepEqual([submit.ok, submit.error, Number(submit.revision)], [false, 'draft_changed', 1]);
  })],
  ['the same submit twice stores one row', scenario(async (s) => {
    const [a] = s.phones;
    const twin = await as(s.root.database, a.uid, true);
    const [first, second] = await behind(s.root, a, () => s.submit(a, 0, 'same'), () => s.submit({ ...twin, token: a.token }, 0, 'same'));
    await twin.end();
    assert.deepEqual([first.ok, second.ok, second.closing_id], [true, true, first.closing_id]);
    assert.equal((await s.root.query('select count(*)::int as n from public.closings')).rows[0].n, 1);
  })],
  ['an owner save that waited for a submit is told the closing changed', scenario(async (s) => {
    const [a] = s.phones;
    const { closing_id: v1 } = await s.submit(a, 0, 'k1');
    const [submit, save] = await behind(s.root, a, () => s.submit(a, 0, 'k2'), () => s.save(v1, 'o1', 0));
    assert.deepEqual([save.error, save.current_id], ['closing_changed', submit.closing_id]);
  })],
  ['the same owner save twice stores one correction', scenario(async (s) => {
    const { closing_id: v1 } = await s.submit(s.phones[0], 0, 'k1');
    const twin = await as(s.root.database, OWNER, false);
    const args = [s.id, s.date, s.closing.config_id, INPUTS, v1, 'o1', 0, 1];
    const [first, second] = await behind(s.root, s.owner, () => s.save(v1, 'o1', 0),
      () => twin.call('public.owner_save_closing($1, $2, $3, $4, $5, $6, $7, $8)', ...args));
    await twin.end();
    assert.deepEqual([first.repeat, second.repeat, second.closing_id], [false, true, first.closing_id]);
  })],
  ['a join that waited for a new store key is refused', scenario(async (s) => {
    const [a] = s.phones;
    const [, joined] = await behind(s.root, s.owner, () => s.owner.call('public.owner_rotate_join_key($1)', s.id),
      () => message(a.call(`public.join_shop($1, '')`, s.key)));
    assert.equal(joined, 'invalid_code');
    assert.equal((await s.root.query('select count(*)::int as n from public.devices')).rows[0].n, 0);
  })],
  ['a new store key that waited for a join removes that phone too', scenario(async (s) => {
    const [a] = s.phones;
    await behind(s.root, a, () => a.call(`public.join_shop($1, '')`, s.key), () => s.owner.call('public.owner_rotate_join_key($1)', s.id));
    assert.equal((await s.root.query('select count(*)::int as n from public.devices')).rows[0].n, 0);
  })],
  ['a wrong PIN tried from many sessions at once still locks after five', scenario(async (s) => {
    const [a] = s.phones;
    const twins = await Promise.all(Array.from({ length: 12 }, () => as(s.root.database, a.uid, true)));
    const answers = await Promise.all(twins.map((t) => t.call(`public.staff_sign_in($1, '000000')`, a.staff)));
    await Promise.all(twins.map((t) => t.end()));
    const errors = answers.map((x) => x.error);
    assert.equal(errors.filter((e) => e !== 'device_locked').length <= 5, true, errors.join());
    assert.equal((await a.call(`public.staff_sign_in($1, '123456')`, a.staff)).error, 'device_locked');
  })],
  ['no deadlock while everything runs at once', scenario(async (s) => {
    const until = Date.now() + 6000;
    const seen = new Map();
    let calls = 0;
    const loop = async (steps) => {
      for (let i = 0; Date.now() < until; i++) {
        calls += 1;
        await steps[i % steps.length](i).catch((e) => seen.set(e.code ?? e.message, e.message));
      }
    };
    const more = await Promise.all(s.phones.map((p) => as(s.root.database, p.uid, true)));
    const office = await as(s.root.database, OWNER, false);
    let key = s.key;
    const tokens = s.phones.map((p) => p.token);
    const phoneLoop = (p, i) => [
      () => s.write({ ...p, token: tokens[i] }, String(Date.now() % 1000)),
      () => s.write({ ...p, token: tokens[i] }, '1', 1, 'd:5000').catch(() => {}),
      (n) => s.submit({ ...p, token: tokens[i] }, n, `s${i}-${n}`),
      async () => { tokens[i] = (await p.call(`public.staff_sign_in($1, '123456')`, s.phones[i].staff)).token ?? tokens[i]; },
      () => p.call(`public.join_shop($1, 'Ταμείο')`, key),
    ];
    await Promise.all([
      loop(phoneLoop(s.phones[0], 0)), loop(phoneLoop(s.phones[1], 1)), loop(phoneLoop(more[0], 0)), loop(phoneLoop(more[1], 1)),
      loop([
        async () => { key = await s.owner.call('public.owner_rotate_join_key($1)', s.id); },
        () => s.owner.call(`public.set_staff_pin($1, '123456')`, s.phones[0].staff),
        () => s.owner.call(`public.owner_remove_device($1)`, PHONES[1]),
        () => new Promise((r) => setTimeout(r, 40)),
      ]),
      loop([
        () => office.call(`public.owner_set_closing_field($1, $2, 'c:wolt', $3, null, 1)`, s.id, s.date, { text: '9' }),
        () => office.call('public.owner_get_open_closing($1)', s.id),
        () => office.call(`public.set_day_change_time($1, '05:00')`, s.id),
      ]),
    ]);
    await Promise.all([...more, office].map((c) => c.end()));
    assert.equal(seen.has('40P01'), false, `deadlock after ${calls} calls`);
    const odd = [...seen].filter(([code]) => !['22023', '42501'].includes(code));
    assert.deepEqual(odd, []);
    return `${calls} calls`;
  })],
];
