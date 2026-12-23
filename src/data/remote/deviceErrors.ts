import type { FieldKey } from '../../features/register/live/fields';
import type { DeviceError } from './deviceApi';
import { parseStaleCurrent } from './live';

const NETWORK_RE = /failed to fetch|networkerror|load failed|fetch failed|network request failed|request_timeout/i;
const str = (x: unknown): string => (typeof x === 'string' ? x : '');

/** Server functions raise these as the error message (join_shop). */
const RAISED = new Set(['invalid_code', 'not_a_device_session', 'other_shop']);

/** A refusal our server names itself: it wins over any HTTP status. */
const isRefusal = (err: unknown): boolean =>
  typeof err === 'object' && err !== null && (RAISED.has(str((err as { message?: unknown }).message)) || (err as { code?: unknown }).code === '42501');

/** Codes a `{ok:false,error}` payload may carry. */
const PLAIN = [
  'not_a_device',
  'device_revoked',
  'staff_not_found',
  'bad_pin',
  'pin_not_set',
  'session_invalid',
  'wrong_day',
  'config_mismatch',
  'bad_inputs',
  'idempotency_conflict',
  'bad_field',
  'too_many_expenses',
  'wrong_closing',
  'not_submitted',
  'no_more_closings',
] as const;
type Plain = (typeof PLAIN)[number];
const isPlain = (s: string): s is Plain => (PLAIN as readonly string[]).includes(s);

/**
 * HTTP statuses of a gateway or an overloaded server: nothing was decided, so the caller may retry. PostgREST
 * answers what our functions raise with 400 (22023), 403/401 (42501) and 409 (23505), and an unexpected Postgres
 * error with 500, which is deliberately not here.
 */
const TRANSIENT_STATUS = new Set([429, 502, 503, 504]);

/** Never throws, whatever it is given. `status` = the HTTP status of an rpc reply, when there is one. */
export function mapDeviceError(err: unknown, status?: number): DeviceError {
  if (status !== undefined && TRANSIENT_STATUS.has(status) && !isRefusal(err)) return { code: 'network' };
  if (typeof err !== 'object' || err === null) return { code: 'unknown', detail: String(err) };
  const e = err as Record<string, unknown>;
  const message = str(e.message);
  const name = str(e.name);
  const code = str(e.code);

  if (name === 'AuthRetryableFetchError' || NETWORK_RE.test(message)) return { code: 'network' };
  if (RAISED.has(message)) {
    if (message === 'invalid_code') return { code: 'invalid_code' };
    if (message === 'other_shop') return { code: 'other_shop' };
    return { code: 'not_a_device' };
  }
  // 42501 = insufficient privilege: device functions are granted to `authenticated` only, so a browser with
  // no auth session (calling as anon) lands here. Such a browser is not a paired device.
  if (code === '42501' || code === 'PGRST301' || code === 'PGRST303' || code === 'session_not_found' || code === 'refresh_token_not_found') {
    return { code: 'not_a_device' };
  }
  return { code: 'unknown', detail: message || code || name || 'error' };
}

/** For `{ok:false,error}` payloads. null when the payload is a success. Unknown codes become `unknown`. */
export function fromServerResult(json: unknown, ctx?: { key?: FieldKey }): DeviceError | null {
  if (typeof json !== 'object' || json === null) return { code: 'unknown', detail: 'bad_response' };
  const j = json as Record<string, unknown>;
  if (j.ok === true) return null;
  const error = str(j.error);
  if (j.ok !== false) return { code: 'unknown', detail: 'bad_response' };
  if (error === 'staff_locked' || error === 'device_locked') {
    return { code: error, lockedUntil: typeof j.locked_until === 'string' ? j.locked_until : null };
  }
  if (error === 'draft_changed') {
    return typeof j.revision === 'number' && Number.isSafeInteger(j.revision)
      ? { code: 'draft_changed', revision: j.revision }
      : { code: 'unknown', detail: 'bad_response' };
  }
  if (error === 'stale') {
    const current = ctx?.key === undefined ? null : parseStaleCurrent(ctx.key, j.current);
    return current ? { code: 'stale', current } : { code: 'unknown', detail: 'bad_response' };
  }
  if (isPlain(error)) return { code: error };
  return { code: 'unknown', detail: error || 'error' };
}
