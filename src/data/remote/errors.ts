/**
 * Every failure an owner action can report. Server functions raise these codes as the error
 * message (Plan 3 migrations); Auth errors carry a `code`. A new server error needs a case here
 * and a Greek message in features/owner/model/messages.ts.
 */
export type OwnerError =
  | { code: 'not_owner' }
  | { code: 'version_conflict'; currentVersion: number | null }
  | { code: 'staff_name_taken' }
  | { code: 'bad_pin_format' }
  | { code: 'bad_config' }
  | { code: 'bad_field' }
  | { code: 'too_many_expenses' }
  | { code: 'wrong_day' }
  | { code: 'closing_changed'; currentId: string | null }
  | { code: 'bad_inputs' }
  | { code: 'config_mismatch' }
  | { code: 'no_closing_day' }
  | { code: 'idempotency_conflict' }
  | { code: 'bad_range' }
  | { code: 'draft_changed' }
  | { code: 'bad_closing_plan' }
  | { code: 'bad_day_change_time' }
  | { code: 'wrong_closing' }
  | { code: 'too_many_shops' }
  | { code: 'too_many_staff' }
  | { code: 'too_many_versions' }
  | { code: 'confirm_mismatch' }
  | { code: 'too_many_members' }
  | { code: 'already_member' }
  | { code: 'already_owner' }
  | { code: 'bad_member' }
  | { code: 'invite_invalid' }
  | { code: 'invite_expired' }
  | { code: 'invite_wrong_email' }
  | { code: 'invite_unconfirmed' }
  | { code: 'bad_name' }
  | { code: 'invalid_credentials' }
  | { code: 'email_not_confirmed' }
  | { code: 'email_taken' }
  | { code: 'weak_password' }
  | { code: 'same_password' }
  | { code: 'rate_limited' }
  | { code: 'link_invalid' }
  | { code: 'session_expired' }
  | { code: 'network' }
  | { code: 'unknown'; detail: string };

const NETWORK_RE = /failed to fetch|networkerror|load failed|fetch failed|network request failed|request_timeout/i;
const str = (x: unknown): string => (typeof x === 'string' ? x : '');

/** Never throws, whatever it is given. */
export function mapError(err: unknown): OwnerError {
  if (typeof err !== 'object' || err === null) return { code: 'unknown', detail: String(err) };
  const e = err as Record<string, unknown>;
  const message = str(e.message);
  const code = str(e.code);
  const name = str(e.name);

  if (name === 'AuthRetryableFetchError' || NETWORK_RE.test(message)) return { code: 'network' };
  if (message === 'version_conflict') {
    const m = /current version is (\d+)/.exec(str(e.details));
    return { code: 'version_conflict', currentVersion: m?.[1] !== undefined ? Number(m[1]) : null };
  }
  if (message === 'closing_changed') return { code: 'closing_changed', currentId: null };
  if (message === 'bad_inputs' || message === 'config_mismatch' || message === 'no_closing_day' || message === 'idempotency_conflict' || message === 'bad_range' || message === 'draft_changed'
      || message === 'bad_closing_plan' || message === 'bad_day_change_time' || message === 'wrong_closing') {
    return { code: message };
  }
  if (message === 'not_owner' || message === 'staff_name_taken' || message === 'bad_pin_format' || message === 'bad_config' || message === 'bad_field' || message === 'too_many_expenses' || message === 'wrong_day'
      || message === 'too_many_shops' || message === 'too_many_staff' || message === 'too_many_versions' || message === 'confirm_mismatch'
      || message === 'too_many_members'
      || message === 'already_member'
      || message === 'already_owner'
      || message === 'bad_member'
      || message === 'invite_invalid'
      || message === 'invite_expired'
      || message === 'invite_wrong_email'
      || message === 'invite_unconfirmed') {
    return { code: message };
  }
  switch (code) {
    case '23505': // unique name index on a direct staff rename
      return { code: 'staff_name_taken' };
    case '23514': // length CHECK on a direct rename
      return { code: 'bad_name' };
    case 'PGRST301':
    case 'PGRST303':
    case 'session_not_found':
    case 'refresh_token_not_found':
      return { code: 'session_expired' };
    case 'invalid_credentials':
      return { code: 'invalid_credentials' };
    case 'email_not_confirmed':
      return { code: 'email_not_confirmed' };
    case 'user_already_exists':
    case 'email_exists':
      return { code: 'email_taken' };
    case 'weak_password':
      return { code: 'weak_password' };
    case 'same_password':
      return { code: 'same_password' };
    case 'over_email_send_rate_limit':
    case 'over_request_rate_limit':
      return { code: 'rate_limited' };
  }
  return { code: 'unknown', detail: message || code || name || 'error' };
}
