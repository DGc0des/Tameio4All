import type { DeviceContext, DeviceError, StaffSession } from '../../../data/remote/deviceApi';
import { deviceErrorMessage } from './messages';

/** What the phone shows. Derived only by gateReducer; PhoneApp renders it and never decides on its own. */
export type Gate =
  /** `notice`: why this reload happened, shown if it ends on the entry screen (set by a mid-use not_a_device). */
  | { s: 'loading'; notice?: string }
  | { s: 'unconfigured' }
  | { s: 'offline_no_cache' }
  /** The context load failed for a reason other than the network: no cached register, only a retry. */
  | { s: 'load_error'; error: DeviceError }
  /** Not in a store: the entry screen (JoinScreen). */
  | { s: 'unpaired'; notice: string | null }
  | { s: 'signed_out'; ctx: DeviceContext; offline: boolean }
  | { s: 'ready'; ctx: DeviceContext; session: StaffSession; offline: boolean };

export type GateEvent =
  | { t: 'no_client' }
  | { t: 'loaded'; ctx: DeviceContext | null; stored: StaffSession | null }
  | { t: 'load_failed'; error: DeviceError; cached: DeviceContext | null; stored: StaffSession | null }
  | { t: 'paired' }
  | { t: 'signed_in'; session: StaffSession }
  | { t: 'signed_out' }
  | { t: 'server_error'; error: DeviceError }
  /** The load is taking long: what the phone could show meanwhile (the load goes on; its answer still counts). */
  | { t: 'slow'; cached: DeviceContext | null; stored: StaffSession | null }
  /** «Δοκίμασε ξανά» on a screen with nothing to lose. An offline register / sign-in is re-checked in place instead. */
  | { t: 'retry' };

/** A session counts only for the same shop and the same business date as the context. */
const matches = (ctx: DeviceContext, session: StaffSession): boolean =>
  session.shopId === ctx.shopId && session.businessDate === ctx.businessDate;

function fromContext(ctx: DeviceContext, stored: StaffSession | null, offline: boolean): Gate {
  return stored !== null && matches(ctx, stored) ? { s: 'ready', ctx, session: stored, offline } : { s: 'signed_out', ctx, offline };
}

/**
 * A load's answer counts while the phone waits for one: `loading`, or an offline state that a load running in the
 * background may bring back online (without passing through `loading`, which would unmount what is being typed).
 */
const isOffline = (g: Gate): boolean => (g.s === 'ready' || g.s === 'signed_out') && g.offline;
const awaitsLoad = (g: Gate): boolean => g.s === 'loading' || g.s === 'offline_no_cache' || isOffline(g);

/** `loading` means "fetch the context again": PhoneApp re-runs its one load path whenever the gate enters it. */
const RELOAD: Gate = { s: 'loading' };

const unpairedBy = (error: DeviceError): Gate => ({ s: 'unpaired', notice: deviceErrorMessage(error) });

export function gateReducer(g: Gate, e: GateEvent): Gate {
  switch (e.t) {
    case 'no_client':
      return { s: 'unconfigured' };
    case 'loaded':
      if (!awaitsLoad(g)) return g;
      if (e.ctx !== null) return fromContext(e.ctx, e.stored, false);
      return { s: 'unpaired', notice: g.s === 'loading' ? (g.notice ?? null) : null };
    case 'load_failed':
      if (!awaitsLoad(g)) return g;
      // invalid_code: the stored link was replaced (load.ts tried it once); the entry screen asks for the new one.
      if (e.error.code === 'device_revoked' || e.error.code === 'not_a_device' || e.error.code === 'invalid_code') {
        return unpairedBy(e.error);
      }
      // Undecided, and there is an offline register / sign-in on screen: it stays, the next check may decide.
      if (isOffline(g)) return g;
      // Only a dropped connection falls back to the cache; any other failure must not show a stale register.
      if (e.error.code !== 'network') return { s: 'load_error', error: e.error };
      return e.cached === null ? { s: 'offline_no_cache' } : fromContext(e.cached, e.stored, true);
    case 'slow': {
      // Not after the server said «not in a store» (the load carries that notice): only its answer decides then.
      if (g.s !== 'loading' || g.notice !== undefined || e.cached === null) return g;
      const shown = fromContext(e.cached, e.stored, true);
      return shown.s === 'ready' ? shown : g;
    }
    case 'paired':
      return RELOAD;
    case 'signed_in':
      if (g.s !== 'signed_out') return g;
      // A cached (offline) or mismatched context may be another day's: reload before opening the register.
      return g.offline || !matches(g.ctx, e.session) ? RELOAD : { s: 'ready', ctx: g.ctx, session: e.session, offline: false };
    case 'signed_out':
      return g.s === 'ready' ? { s: 'signed_out', ctx: g.ctx, offline: g.offline } : g;
    case 'retry':
      return g.s === 'offline_no_cache' || g.s === 'load_error' ? RELOAD : g;
    case 'server_error':
      switch (e.error.code) {
        case 'device_revoked':
          return unpairedBy(e.error);
        case 'not_a_device':
          // Reload through the one load path: it re-joins once with a stored key (silent return), or lands on
          // the entry screen with this notice. A late one (another screen call failing after that) changes nothing.
          return g.s === 'ready' || g.s === 'signed_out' ? { s: 'loading', notice: deviceErrorMessage(e.error) } : g;
        case 'session_invalid':
        case 'wrong_day':
          // The day may have changed: the context is stale too.
          return g.s === 'ready' || g.s === 'signed_out' ? RELOAD : g;
        case 'wrong_closing':
        case 'not_submitted':
        case 'no_more_closings':
          // The register handles these (resync / a message); the session and the day are still fine.
          return g;
        default:
          return g;
      }
  }
}
