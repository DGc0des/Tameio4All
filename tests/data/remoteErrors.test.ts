import { describe, expect, it } from 'vitest';
import { mapError } from '../../src/data/remote/errors';

describe('mapError', () => {
  it('maps server function errors by message', () => {
    expect(mapError({ message: 'not_owner', code: '42501' })).toEqual({ code: 'not_owner' });
    expect(mapError({ message: 'staff_name_taken', code: '23505' })).toEqual({ code: 'staff_name_taken' });
    expect(mapError({ message: 'bad_pin_format', code: '22023' })).toEqual({ code: 'bad_pin_format' });
    expect(mapError({ message: 'bad_config', code: '22023' })).toEqual({ code: 'bad_config' });
    expect(mapError({ message: 'version_conflict', code: 'P0001', details: 'current version is 7' }))
      .toEqual({ code: 'version_conflict', currentVersion: 7 });
    expect(mapError({ message: 'version_conflict', code: 'P0001', details: null }))
      .toEqual({ code: 'version_conflict', currentVersion: null });
  });

  it('maps the owner cap errors', () => {
    for (const code of ['too_many_shops', 'too_many_staff', 'too_many_versions'] as const) {
      expect(mapError({ message: code, code: '22023' })).toEqual({ code });
    }
  });

  it('maps the stage 5 closing plan errors', () => {
    for (const code of ['bad_closing_plan', 'wrong_closing', 'bad_day_change_time'] as const) {
      expect(mapError({ message: code, code: '22023' })).toEqual({ code });
    }
  });

  it('maps the stage 6 member and invite errors', () => {
    for (const code of ['too_many_members', 'already_member', 'already_owner', 'bad_member', 'invite_invalid', 'invite_expired', 'invite_wrong_email', 'invite_unconfirmed'] as const) {
      expect(mapError({ message: code, code: '22023' })).toEqual({ code });
    }
  });

  it('maps the shop deletion confirmation error', () => {
    expect(mapError({ message: 'confirm_mismatch', code: '22023' })).toEqual({ code: 'confirm_mismatch' });
  });

  it('maps the stage 3 owner save and history errors', () => {
    for (const code of ['bad_inputs', 'config_mismatch', 'no_closing_day', 'idempotency_conflict', 'bad_range'] as const) {
      expect(mapError({ message: code })).toEqual({ code });
    }
    expect(mapError({ message: 'closing_changed' })).toEqual({ code: 'closing_changed', currentId: null });
  });

  it('maps direct-update constraint errors', () => {
    expect(mapError({ message: 'duplicate key value violates unique constraint "staff_shop_name_uidx"', code: '23505' }))
      .toEqual({ code: 'staff_name_taken' });
    expect(mapError({ message: 'new row violates check constraint "staff_name_check"', code: '23514' }))
      .toEqual({ code: 'bad_name' });
  });

  it('maps auth errors by code', () => {
    expect(mapError({ name: 'AuthApiError', code: 'invalid_credentials', message: 'Invalid login credentials' })).toEqual({ code: 'invalid_credentials' });
    expect(mapError({ name: 'AuthApiError', code: 'email_not_confirmed', message: '' })).toEqual({ code: 'email_not_confirmed' });
    expect(mapError({ name: 'AuthApiError', code: 'user_already_exists', message: '' })).toEqual({ code: 'email_taken' });
    expect(mapError({ name: 'AuthWeakPasswordError', code: 'weak_password', message: '' })).toEqual({ code: 'weak_password' });
    expect(mapError({ name: 'AuthApiError', code: 'same_password', message: 'New password should be different from the old password.' })).toEqual({ code: 'same_password' });
    expect(mapError({ name: 'AuthApiError', code: 'over_email_send_rate_limit', message: '' })).toEqual({ code: 'rate_limited' });
    expect(mapError({ code: 'PGRST303', message: 'JWT expired' })).toEqual({ code: 'session_expired' });
  });

  it('recognises network failures', () => {
    expect(mapError(new TypeError('Failed to fetch'))).toEqual({ code: 'network' });
    expect(mapError(new Error('request_timeout'))).toEqual({ code: 'network' });
    expect(mapError({ message: 'Error: request_timeout', code: '' })).toEqual({ code: 'network' });
    expect(mapError({ message: 'TypeError: Load failed', code: '' })).toEqual({ code: 'network' });
    expect(mapError({ name: 'AuthRetryableFetchError', message: '' })).toEqual({ code: 'network' });
  });

  it('never throws on foreign input', () => {
    expect(mapError(undefined)).toEqual({ code: 'unknown', detail: 'undefined' });
    expect(mapError('boom')).toEqual({ code: 'unknown', detail: 'boom' });
    expect(mapError({ message: 'something else' })).toEqual({ code: 'unknown', detail: 'something else' });
  });
});
