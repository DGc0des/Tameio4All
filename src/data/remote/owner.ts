import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { parseJoinKey } from '../../app/joinKey';
import { parseInviteToken } from '../../app/inviteToken';
import { isMemberRole, isShopRole } from '../../features/owner/model/roles';
import { MAX_CLOSINGS_PER_DAY } from '../../features/owner/model/limits';
import { isCashMode } from '../../features/register/live/fields';
import { mapError, type OwnerError } from './errors';
import { parseDayDetail, parseHistoryList } from './history';
import { openShopChannel, parseFieldAck, parseSnapshot, parseStaleCurrent } from './live';
import type { DeviceRow, InviteInfo, MemberRow, OwnerApi, Result, SessionInfo, ShopRow, StaffRow } from './ownerApi';

/**
 * supabase-js's auth responses are a success/failure union whose `data` shape differs per branch
 * (e.g. `user: User` vs `user: null`), which `run`'s generic can't unify against a fixed T. These
 * calls only need ok/error, never the payload, so the response is read structurally instead.
 */
type AuthCall = PromiseLike<{ data: unknown; error: unknown }>;

/** Awaits a supabase call; never throws — errors (returned or thrown) become OwnerError. */
async function run<T>(call: PromiseLike<{ data: T; error: unknown }>): Promise<Result<T>> {
  try {
    const { data, error } = await call;
    return error ? { ok: false, error: mapError(error) } : { ok: true, data };
  } catch (e) {
    return { ok: false, error: mapError(e) };
  }
}

const BAD_RESPONSE = { code: 'unknown', detail: 'bad_response' } as const;

/** An `{ok:false,error}` payload from an owner function → OwnerError (unknown codes stay `unknown`). */
const payloadError = (j: Record<string, unknown> | null): OwnerError =>
  j && j.ok === false && typeof j.error === 'string' ? mapError({ message: j.error }) : BAD_RESPONSE;

/** A store-key payload: anything parseJoinKey refuses is a bad response, never shown as a key. */
const keyResult = (r: Result<unknown>): Result<string> => {
  if (!r.ok) return r;
  const key = typeof r.data === 'string' ? parseJoinKey(r.data) : null;
  return key === null ? { ok: false, error: BAD_RESPONSE } : { ok: true, data: key };
};

/** An invite-token payload: anything parseInviteToken refuses is a bad response. */
const tokenResult = (r: Result<unknown>): Result<string> => {
  if (!r.ok) return r;
  const t = typeof r.data === 'string' ? parseInviteToken(r.data) : null;
  return t === null ? { ok: false, error: BAD_RESPONSE } : { ok: true, data: t };
};

const isRec = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const strOrNull = (x: unknown): string | null | undefined => (x === null ? null : typeof x === 'string' ? x : undefined);

const done = (r: Result<unknown>): Result<void> => (r.ok ? { ok: true, data: undefined } : r);

/** RLS hides rows the caller doesn't own, so an update that touched nothing means "not yours". */
const oneRow = (r: Result<unknown[] | null>): Result<void> =>
  !r.ok ? r : (r.data?.length ?? 0) > 0 ? { ok: true, data: undefined } : { ok: false, error: { code: 'not_owner' } };

const toInfo = (s: Session | null): SessionInfo | null =>
  s ? { email: s.user.email ?? null, userId: s.user.id ?? null, anonymous: s.user.is_anonymous === true } : null;

/** en-CA formats as YYYY-MM-DD. */
const ATHENS_DATE = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Athens' });

/** How long a sign-out waits for auth-js before the stored session is removed anyway. */
export const FORGET_SESSION_MS = 3000;

/**
 * The one path for owner reads and writes. `forgetSession` removes the stored session: auth-js keeps it when it cannot
 * refresh an expired token (no connection), and the person would be signed in again later.
 */
export function createOwnerApi(client: SupabaseClient, forgetSession: () => void): OwnerApi {
  const signOut = async () => {
    // Without a connection auth-js tries for ~25 s first; someone who closes the app meanwhile must still be signed out.
    const timer = setTimeout(forgetSession, FORGET_SESSION_MS);
    try {
      const { error } = await client.auth.signOut({ scope: 'local' });
      if (error) forgetSession();
    } catch {
      forgetSession();
    } finally {
      clearTimeout(timer);
    }
  };
  return {
    async session() {
      try {
        const { data, error } = await client.auth.getSession();
        return error && mapError(error).code === 'network' ? 'offline' : toInfo(data.session);
      } catch (e) {
        return mapError(e).code === 'network' ? 'offline' : null;
      }
    },
    onAuthChange(cb) {
      // INITIAL_SESSION also says null when the lookup merely failed; session() is what tells the two apart.
      const { data } = client.auth.onAuthStateChange((event, s) => {
        if (event !== 'INITIAL_SESSION' || s !== null) cb(toInfo(s));
      });
      return () => data.subscription.unsubscribe();
    },
    signIn: async (email, password) =>
      done(await run(client.auth.signInWithPassword({ email, password }) as AuthCall)),
    signUp: async (email, password, redirectTo) =>
      done(await run(client.auth.signUp({ email, password, options: { emailRedirectTo: redirectTo } }))),
    sendReset: async (email, redirectTo) => done(await run(client.auth.resetPasswordForEmail(email, { redirectTo }))),
    async exchangeCode(code) {
      const r = await run(client.auth.exchangeCodeForSession(code) as AuthCall);
      if (r.ok) return { ok: true, data: undefined };
      return r.error.code === 'network' ? r : { ok: false, error: { code: 'link_invalid' } };
    },
    updatePassword: async (password) => done(await run(client.auth.updateUser({ password }) as AuthCall)),
    signOut,
    async listShops() {
      const r = await run(client.rpc('my_shops'));
      if (!r.ok) return r;
      if (r.data !== null && !Array.isArray(r.data)) return { ok: false, error: BAD_RESPONSE };
      const rows: ShopRow[] = [];
      for (const x of (r.data ?? []) as unknown[]) {
        if (isRec(x) && typeof x.id === 'string' && typeof x.name === 'string' && isShopRole(x.role) && typeof x.my_name === 'string') {
          rows.push({ id: x.id, name: x.name, role: x.role, myName: x.my_name });
        }
      }
      return { ok: true, data: rows };
    },
    inviteMember: async (shopIds, email, name, role) =>
      tokenResult(await run(client.rpc('owner_invite_member', { p_shops: shopIds, p_email: email, p_name: name, p_role: role }))),
    async listMembers(shopId) {
      const r = await run(client.rpc('owner_list_members', { p_shop: shopId }));
      if (!r.ok) return r;
      if (r.data !== null && !Array.isArray(r.data)) return { ok: false, error: BAD_RESPONSE };
      const rows: MemberRow[] = [];
      for (const x of (r.data ?? []) as unknown[]) {
        if (!isRec(x)) continue;
        const email = strOrNull(x.email);
        const expiresAt = strOrNull(x.invite_expires_at);
        const acceptedAt = strOrNull(x.accepted_at);
        const status = x.status;
        if (typeof x.id === 'string' && typeof x.display_name === 'string' && isMemberRole(x.role)
            && (status === 'pending' || status === 'expired' || status === 'active')
            && email !== undefined && expiresAt !== undefined && acceptedAt !== undefined) {
          rows.push({ id: x.id, email, displayName: x.display_name, role: x.role, status, expiresAt, acceptedAt });
        }
      }
      return { ok: true, data: rows };
    },
    setMemberRole: async (memberId, role) => done(await run(client.rpc('owner_set_member_role', { p_member: memberId, p_role: role }))),
    removeMember: async (memberId) => done(await run(client.rpc('owner_remove_member', { p_member: memberId }))),
    reissueInvite: async (memberId) => tokenResult(await run(client.rpc('owner_reissue_invite', { p_member: memberId }))),
    async inviteInfo(token) {
      const r = await run(client.rpc('invite_info', { p_token: token }));
      if (!r.ok) return r;
      const j = r.data;
      if (isRec(j) && Array.isArray(j.shops) && isMemberRole(j.role) && typeof j.display_name === 'string'
          && typeof j.email === 'string' && typeof j.expires_at === 'string'
          && j.shops.every((s): s is { id: string; name: string } => isRec(s) && typeof s.id === 'string' && typeof s.name === 'string')) {
        const shops = (j.shops as { id: string; name: string }[]).map((s): { id: string; name: string } => ({ id: s.id, name: s.name }));
        const data: InviteInfo = { shops, role: j.role, displayName: j.display_name, email: j.email, expiresAt: j.expires_at };
        return { ok: true, data };
      }
      return { ok: false, error: BAD_RESPONSE };
    },
    async acceptInvite(token) {
      const r = await run(client.rpc('accept_shop_invite', { p_token: token }));
      if (!r.ok) return r;
      if (Array.isArray(r.data) && r.data.every((x) => typeof x === 'string')) return { ok: true, data: r.data as string[] };
      return { ok: false, error: BAD_RESPONSE };
    },
    createShop: (name, config) => run(client.rpc('create_shop', { p_name: name, p_config: config })),
    renameShop: async (shopId, name) => oneRow(await run(client.from('shops').update({ name }).eq('id', shopId).select('id'))),
    async latestConfig(shopId) {
      const r = await run(
        client.from('shop_configs').select('id, version, config').eq('shop_id', shopId).order('version', { ascending: false }).limit(1),
      );
      return r.ok ? { ok: true, data: (r.data as ConfigRowRaw[] | null)?.[0] ?? null } : r;
    },
    publishConfig: (shopId, expectedVersion, config) =>
      run(client.rpc('publish_config', { p_shop_id: shopId, p_expected_version: expectedVersion, p_config: config })),
    async dayChange(shopId) {
      const r = await run(client.from('shops').select('day_change_time, day_change_switch_at').eq('id', shopId).limit(1));
      if (!r.ok) return r;
      const row = (r.data as { day_change_time: string; day_change_switch_at: string | null }[] | null)?.[0];
      if (!row) return { ok: false, error: { code: 'not_owner' } };
      const switchAt = row.day_change_switch_at ? new Date(row.day_change_switch_at) : null;
      const pending = switchAt !== null && switchAt.getTime() > Date.now();
      return {
        ok: true,
        data: { time: row.day_change_time.slice(0, 5), fromDate: pending ? ATHENS_DATE.format(switchAt) : null },
      };
    },
    setDayChange: (shopId, time) => run(client.rpc('set_day_change_time', { p_shop_id: shopId, p_time: time })),
    async closingPlan(shopId) {
      const r = await run(client.from('shops').select('closings_per_day, cash_mode').eq('id', shopId).limit(1));
      if (!r.ok) return r;
      const row = (r.data as { closings_per_day: unknown; cash_mode: unknown }[] | null)?.[0];
      if (!row) return { ok: false, error: { code: 'not_owner' } };
      const n = row.closings_per_day;
      if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > MAX_CLOSINGS_PER_DAY || !isCashMode(row.cash_mode)) {
        return { ok: false, error: BAD_RESPONSE };
      }
      return { ok: true, data: { count: n, cashMode: row.cash_mode } };
    },
    async setClosingPlan(shopId, plan) {
      const r = await run(client.rpc('set_closing_plan', { p_shop_id: shopId, p_count: plan.count, p_cash_mode: plan.cashMode }));
      return r.ok ? { ok: true, data: undefined } : r;
    },
    async listStaff(shopId) {
      const r = await run(
        client.from('staff').select('id, name, active, locked_until, has_pin').eq('shop_id', shopId).is('erased_at', null).order('name'),
      );
      if (!r.ok) return r;
      const rows = (r.data ?? []) as { id: string; name: string; active: boolean; locked_until: string | null; has_pin: boolean }[];
      return {
        ok: true,
        data: rows.map((s): StaffRow => ({ id: s.id, name: s.name, active: s.active, lockedUntil: s.locked_until, hasPin: s.has_pin === true })),
      };
    },
    createStaff: (shopId, name, pin) => run(client.rpc('create_staff', { p_shop_id: shopId, p_name: name, p_pin: pin })),
    setStaffPin: async (staffId, pin) => done(await run(client.rpc('set_staff_pin', { p_staff_id: staffId, p_pin: pin }))),
    unlockStaff: async (staffId) => done(await run(client.rpc('unlock_staff', { p_staff_id: staffId }))),
    updateStaff: async (staffId, patch) => oneRow(await run(client.from('staff').update(patch).eq('id', staffId).select('id'))),
    eraseStaff: async (staffId) => done(await run(client.rpc('owner_erase_staff', { p_staff_id: staffId }))),
    deleteShop: async (shopId, confirmName) =>
      done(await run(client.rpc('owner_delete_shop', { p_shop_id: shopId, p_confirm_name: confirmName }))),
    async deleteAccount() {
      const r = done(await run(client.rpc('owner_delete_account')));
      if (r.ok) await signOut();
      return r;
    },
    joinKey: async (shopId) => keyResult(await run(client.rpc('owner_get_join_key', { p_shop_id: shopId }))),
    rotateJoinKey: async (shopId) => keyResult(await run(client.rpc('owner_rotate_join_key', { p_shop_id: shopId }))),
    async listDevices(shopId) {
      const r = await run(client.rpc('owner_list_devices', { p_shop_id: shopId }));
      if (!r.ok) return r;
      if (r.data !== null && !Array.isArray(r.data)) return { ok: false, error: BAD_RESPONSE };
      const rows = (r.data ?? []) as {
        user_id: string;
        label: string;
        created_at: string;
        last_seen_at: string | null;
        last_staff_name: string | null;
      }[];
      return {
        ok: true,
        data: rows.map(
          (d): DeviceRow => ({
            userId: d.user_id,
            label: d.label,
            createdAt: d.created_at,
            lastSeenAt: d.last_seen_at,
            lastStaffName: d.last_staff_name,
          }),
        ),
      };
    },
    renameDevice: async (userId, label) =>
      oneRow(await run(client.from('devices').update({ label }).eq('user_id', userId).select('user_id'))),
    removeDevice: async (userId) => done(await run(client.rpc('owner_remove_device', { p_device_user_id: userId }))),
    async todayClosing(shopId) {
      const r = await run(client.rpc('owner_get_open_closing', { p_shop_id: shopId }));
      if (!r.ok) return r;
      const j = r.data as Record<string, unknown> | null;
      if (j?.ok !== true) return { ok: false, error: payloadError(j) };
      const snap = parseSnapshot(j.closing);
      return snap ? { ok: true, data: snap } : { ok: false, error: BAD_RESPONSE };
    },
    async setTodayField(shopId, businessDate, closingNo, key, value, baseVersion) {
      const r = await run(
        client.rpc('owner_set_closing_field', {
          p_shop_id: shopId, p_business_date: businessDate, p_key: key, p_value: value, p_base_version: baseVersion, p_closing_no: closingNo,
        }),
      );
      if (!r.ok) return r;
      const j = r.data as Record<string, unknown> | null;
      if (j?.ok !== true) {
        if (j?.ok === false && j.error === 'stale') {
          const current = parseStaleCurrent(key, j.current);
          return current ? { ok: true, data: { stale: current } } : { ok: false, error: BAD_RESPONSE };
        }
        return { ok: false, error: payloadError(j) };
      }
      const ack = parseFieldAck(j);
      return ack ? { ok: true, data: ack } : { ok: false, error: BAD_RESPONSE };
    },
    async listClosings(shopId, from, to) {
      const r = await run(client.rpc('owner_list_closings', { p_shop_id: shopId, p_from: from, p_to: to }));
      if (!r.ok) return r;
      const j = r.data as Record<string, unknown> | null;
      if (j?.ok !== true) return { ok: false, error: payloadError(j) };
      const list = parseHistoryList(j);
      return list ? { ok: true, data: list } : { ok: false, error: BAD_RESPONSE };
    },
    async closingDay(shopId, businessDate) {
      const r = await run(client.rpc('owner_get_closing_day', { p_shop_id: shopId, p_business_date: businessDate }));
      if (!r.ok) return r;
      const j = r.data as Record<string, unknown> | null;
      if (j?.ok !== true) return { ok: false, error: payloadError(j) };
      const day = parseDayDetail(j);
      return day ? { ok: true, data: day } : { ok: false, error: BAD_RESPONSE };
    },
    async saveClosing(shopId, args) {
      const r = await run(
        client.rpc('owner_save_closing', {
          p_shop_id: shopId, p_business_date: args.businessDate, p_config_id: args.configId, p_inputs: args.inputs,
          p_expected_current_id: args.expectedCurrentId, p_idempotency_key: args.key, p_revision: args.revision ?? null, p_closing_no: args.closingNo,
        }),
      );
      if (!r.ok) return r;
      const j = r.data as Record<string, unknown> | null;
      if (j?.ok !== true) {
        if (j?.ok === false && j.error === 'closing_changed') {
          const id = j.current_id;
          return { ok: false, error: { code: 'closing_changed', currentId: typeof id === 'string' && id !== '' ? id : null } };
        }
        return { ok: false, error: payloadError(j) };
      }
      if (typeof j.closing_id !== 'string' || j.closing_id === '' || typeof j.repeat !== 'boolean') return { ok: false, error: BAD_RESPONSE };
      return { ok: true, data: { closingId: j.closing_id, repeat: j.repeat } };
    },
    live: (shop, me, h) => openShopChannel(client, shop, me, h),
  };
}

type ConfigRowRaw = { id: string; version: number; config: unknown };
