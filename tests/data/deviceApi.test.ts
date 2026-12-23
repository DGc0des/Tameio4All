import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import { createDeviceApi } from '../../src/data/remote/device';

type Reply = { data: unknown; error: unknown; status?: number };

function stub(
  opts: { user?: { is_anonymous: boolean } | null; rpc?: Record<string, Reply>; getSession?: () => Promise<unknown> } = {},
) {
  const user = opts.user === undefined ? { is_anonymous: true } : opts.user;
  const rpc = vi.fn((name: string) => Promise.resolve(opts.rpc?.[name] ?? { data: null, error: null }));
  const auth = {
    getSession: vi.fn(opts.getSession ?? (() => Promise.resolve({ data: { session: user ? { user } : null }, error: null }))),
    signInAnonymously: vi.fn(() => Promise.resolve({ data: {}, error: null })),
    signOut: vi.fn(() => Promise.resolve({ error: null })),
  };
  return { client: { rpc, auth } as unknown as SupabaseClient, rpc, auth };
}

// auth-js returns this when the stored access token expired and refreshing it failed (e.g. offline);
// the refresh token stays stored, so the phone is still paired.
const refreshFailed = () =>
  Promise.resolve({ data: { session: null }, error: { name: 'AuthRetryableFetchError', message: 'Failed to fetch' } });

const K = 'ABCDEFGHJKLMNPQR';

describe('createDeviceApi', () => {
  it('session: no session and no error is "definitely none"; a session reports anonymity', async () => {
    expect(await createDeviceApi(stub({ user: null }).client).session()).toEqual({ ok: true, data: null });
    expect(await createDeviceApi(stub().client).session()).toEqual({ ok: true, data: { anonymous: true } });
    expect(await createDeviceApi(stub({ user: { is_anonymous: false } }).client).session()).toEqual({
      ok: true,
      data: { anonymous: false },
    });
  });

  it('session: a failed refresh ({session:null, error}) is not "no session"', async () => {
    const r = await createDeviceApi(stub({ getSession: refreshFailed }).client).session();
    expect(r).toEqual({ ok: false, error: { code: 'network' } });
  });

  it('session: a throwing getSession is not "no session"', async () => {
    const r = await createDeviceApi(stub({ getSession: () => Promise.reject(new TypeError('Failed to fetch')) }).client).session();
    expect(r).toEqual({ ok: false, error: { code: 'network' } });
  });

  // auth-js caches a failed refresh for 60 s; in that window supabase-js would send the publishable key as the
  // bearer token, and the server's 42501 would read as «not in a store» although the phone still is.
  it('a call never goes out without the phone\'s own token: a failed refresh is network, nothing is sent', async () => {
    const s = stub({ getSession: refreshFailed });
    const api = createDeviceApi(s.client);
    const network = { ok: false, error: { code: 'network' } };
    expect(await api.context()).toEqual(network);
    expect(await api.listStaff()).toEqual(network);
    expect(await api.signIn('s1', '123456')).toEqual(network);
    expect(await api.getOpenClosing('t')).toEqual(network);
    expect(await api.setField('t', '2026-11-07', 1, 'c:wolt', { text: '1' }, null)).toEqual(network);
    expect(await api.suggestionData('t')).toEqual(network);
    expect(s.rpc).not.toHaveBeenCalled();
  });

  it('a gateway status on an rpc is network, so the edit or the submit is kept and retried', async () => {
    const gone = { data: null, error: { message: 'upstream request timeout' }, status: 504 };
    const s = stub({ rpc: { set_closing_field: gone, submit_closing: gone } });
    const api = createDeviceApi(s.client);
    expect(await api.setField('t', '2026-11-07', 1, 'c:wolt', { text: '1' }, null)).toEqual({ ok: false, error: { code: 'network' } });
    const inputs = { schema: 2 as const, counts: {}, channelCents: {}, expenses: [] };
    expect(await api.submit('t', 'c', '2026-11-07', 1, inputs, 1, 'k')).toEqual({ ok: false, error: { code: 'network' } });
  });

  it('join does not sign in anonymously when the session lookup fails', async () => {
    const s = stub({ getSession: refreshFailed });
    expect(await createDeviceApi(s.client).join('A', 'L')).toEqual({ ok: false, error: { code: 'network' } });
    expect(s.auth.signInAnonymously).not.toHaveBeenCalled();
    expect(s.auth.signOut).not.toHaveBeenCalled();
    expect(s.rpc).not.toHaveBeenCalled();
  });

  it('join refuses an owner session without force, calling nothing', async () => {
    const s = stub({ user: { is_anonymous: false } });
    const r = await createDeviceApi(s.client).join('ABCD', 'Phone');
    expect(r).toEqual({ ok: false, error: { code: 'owner_signed_in' } });
    expect(s.rpc).not.toHaveBeenCalled();
    expect(s.auth.signOut).not.toHaveBeenCalled();
  });

  it('join with force signs the owner out, signs in anonymously, then joins', async () => {
    const s = stub({ user: { is_anonymous: false } });
    const r = await createDeviceApi(s.client).join(K, 'iPhone', { force: true });
    expect(r.ok).toBe(true);
    expect(s.auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
    expect(s.auth.signInAnonymously).toHaveBeenCalled();
    expect(s.rpc).toHaveBeenCalledWith('join_shop', { p_key: K, p_label: 'iPhone', p_switch: false });
  });

  it('join with switchShop asks the server to move the phone', async () => {
    const s = stub();
    await createDeviceApi(s.client).join(K, 'iPhone', { switchShop: true });
    expect(s.rpc).toHaveBeenCalledWith('join_shop', { p_key: K, p_label: 'iPhone', p_switch: true });
  });

  it('join maps a raised other_shop', async () => {
    const s = stub({ rpc: { join_shop: { data: null, error: { message: 'other_shop', code: '22023' } } } });
    expect(await createDeviceApi(s.client).join(K, 'L')).toEqual({ ok: false, error: { code: 'other_shop' } });
  });

  it('join signs in anonymously when there is no session; reuses an existing anonymous one', async () => {
    const none = stub({ user: null });
    await createDeviceApi(none.client).join('A', 'L');
    expect(none.auth.signInAnonymously).toHaveBeenCalled();
    const anon = stub();
    await createDeviceApi(anon.client).join('A', 'L');
    expect(anon.auth.signInAnonymously).not.toHaveBeenCalled();
  });

  it('join maps a raised invalid_code', async () => {
    const s = stub({ rpc: { join_shop: { data: null, error: { message: 'invalid_code', code: '22023' } } } });
    expect(await createDeviceApi(s.client).join('X', 'L')).toEqual({ ok: false, error: { code: 'invalid_code' } });
  });

  it('context: no rows is not paired; rows map to DeviceContext', async () => {
    const empty = stub({ rpc: { device_context: { data: [], error: null } } });
    expect(await createDeviceApi(empty.client).context()).toEqual({ ok: true, data: null });
    const row = { shop_id: 's1', shop_name: 'Shop', config_id: 'c1', version: 3, config: { a: 1 }, business_date: '2026-11-07' };
    const full = stub({ rpc: { device_context: { data: [row], error: null } } });
    expect(await createDeviceApi(full.client).context()).toEqual({
      ok: true,
      data: { shopId: 's1', shopName: 'Shop', configId: 'c1', config: { a: 1 }, businessDate: '2026-11-07' },
    });
  });

  it('signIn carries the shop id from the last context() and maps failures', async () => {
    const row = { shop_id: 's1', shop_name: 'Shop', config_id: 'c1', config: {}, business_date: '2026-11-07' };
    const good = stub({
      rpc: {
        device_context: { data: [row], error: null },
        staff_sign_in: { data: { ok: true, token: 't', staff_id: 'p1', name: 'ΜΑΡΙΑ', business_date: '2026-11-07' }, error: null },
      },
    });
    const api = createDeviceApi(good.client);
    const before = await api.signIn('p1', '123456');
    expect(before).toMatchObject({ ok: true, data: { shopId: '' } });
    await api.context();
    expect(await api.signIn('p1', '123456')).toEqual({
      ok: true,
      data: { token: 't', staffId: 'p1', name: 'ΜΑΡΙΑ', businessDate: '2026-11-07', shopId: 's1' },
    });
    expect(good.rpc).toHaveBeenCalledWith('staff_sign_in', { p_staff_id: 'p1', p_pin: '123456' });

    const locked = stub({ rpc: { staff_sign_in: { data: { ok: false, error: 'staff_locked', locked_until: 'T' }, error: null } } });
    expect(await createDeviceApi(locked.client).signIn('p1', '0')).toEqual({
      ok: false,
      error: { code: 'staff_locked', lockedUntil: 'T' },
    });
  });

  it('submit passes the server argument names and maps the result', async () => {
    const s = stub({ rpc: { submit_closing: { data: { ok: true, closing_id: 'cl1', repeat: true }, error: null } } });
    const inputs = { schema: 2 } as never;
    const r = await createDeviceApi(s.client).submit('tok', 'cfg', '2026-11-07', 2, inputs, 4, 'key');
    expect(r).toEqual({ ok: true, data: { closingId: 'cl1', repeat: true } });
    expect(s.rpc).toHaveBeenCalledWith('submit_closing', {
      p_token: 'tok',
      p_config_id: 'cfg',
      p_business_date: '2026-11-07',
      p_inputs: inputs,
      p_revision: 4,
      p_idempotency_key: 'key',
      p_closing_no: 2,
    });
    const refused = stub({ rpc: { submit_closing: { data: { ok: false, error: 'wrong_day' }, error: null } } });
    expect(await createDeviceApi(refused.client).submit('t', 'c', 'd', 1, inputs, 4, 'k')).toEqual({
      ok: false,
      error: { code: 'wrong_day' },
    });
  });

  it('setField sends p_closing_no', async () => {
    const s = stub({ rpc: { set_closing_field: { data: { ok: true, version: 1, revision: 2 }, error: null } } });
    await createDeviceApi(s.client).setField('tok', '2026-11-17', 3, 'c:wolt', { text: '1' }, null);
    expect(s.rpc).toHaveBeenCalledWith('set_closing_field', {
      p_token: 'tok', p_business_date: '2026-11-17', p_key: 'c:wolt', p_value: { text: '1' }, p_base_version: null, p_closing_no: 3,
    });
  });

  it('startNextClosing sends the live closing number and parses the started (next) closing', async () => {
    const closing = {
      id: 'oc2', business_date: '2026-11-17', config_id: 'cfg', config: {}, revision: 0, last_submit: null, fields: [],
      closing_no: 2, closings_planned: 3, cash_mode: 'running',
    };
    const s = stub({ rpc: { start_next_closing: { data: { ok: true, closing }, error: null } } });
    const r = await createDeviceApi(s.client).startNextClosing('tok', '2026-11-17', 1);
    expect(s.rpc).toHaveBeenCalledWith('start_next_closing', { p_token: 'tok', p_business_date: '2026-11-17', p_closing_no: 1 });
    expect(r).toEqual({
      ok: true,
      data: {
        id: 'oc2', businessDate: '2026-11-17', configId: 'cfg', config: {}, revision: 0, lastSubmit: null, fields: {},
        closingNo: 2, closingsPlanned: 3, cashMode: 'running',
      },
    });
    const junk = stub({ rpc: { start_next_closing: { data: { ok: true, closing: { ...closing, closing_no: 9 } }, error: null } } });
    expect(await createDeviceApi(junk.client).startNextClosing('t', 'd', 1)).toEqual({ ok: false, error: { code: 'unknown', detail: 'bad_response' } });
    for (const code of ['not_submitted', 'no_more_closings', 'wrong_closing']) {
      const refused = stub({ rpc: { start_next_closing: { data: { ok: false, error: code }, error: null } } });
      expect(await createDeviceApi(refused.client).startNextClosing('t', 'd', 1)).toEqual({ ok: false, error: { code } });
    }
  });

  it('suggestionData maps rows to {description, cents, date}', async () => {
    const s = stub({
      rpc: { expense_suggestion_data: { data: [{ description: 'Φρούτα', cents: 1250, business_date: '2026-11-06' }], error: null } },
    });
    expect(await createDeviceApi(s.client).suggestionData('tok')).toEqual({
      ok: true,
      data: [{ description: 'Φρούτα', cents: 1250, date: '2026-11-06' }],
    });
  });

  it('suggestionData sends the staff token', async () => {
    const s = stub({ rpc: { expense_suggestion_data: { data: [], error: null } } });
    await createDeviceApi(s.client).suggestionData('tok');
    expect(s.rpc).toHaveBeenCalledWith('expense_suggestion_data', { p_token: 'tok' });
  });

  it('suggestionData skips rows whose cents is not a safe non-negative integer', async () => {
    const rows = [
      { description: 'A', cents: 'abc', business_date: '2026-11-06' },
      { description: 'B', cents: null, business_date: '2026-11-06' },
      { description: 'C', cents: -5, business_date: '2026-11-06' },
      { description: 'D', cents: 1.5, business_date: '2026-11-06' },
      { description: 'E', cents: 1e20, business_date: '2026-11-06' },
      { description: 'F', cents: '700', business_date: '2026-11-06' },
      { description: 'G', cents: 0, business_date: '2026-11-06' },
    ];
    const s = stub({ rpc: { expense_suggestion_data: { data: rows, error: null } } });
    expect(await createDeviceApi(s.client).suggestionData('tok')).toEqual({
      ok: true,
      data: [
        { description: 'F', cents: 700, date: '2026-11-06' },
        { description: 'G', cents: 0, date: '2026-11-06' },
      ],
    });
  });

  it('never throws: a rejected call becomes a network error; signOut swallows failures', async () => {
    const s = stub();
    s.rpc.mockImplementation(() => Promise.reject(new TypeError('Failed to fetch')));
    const api = createDeviceApi(s.client);
    expect(await api.listStaff()).toEqual({ ok: false, error: { code: 'network' } });
    await expect(api.signOut('t')).resolves.toBeUndefined();
  });
});
