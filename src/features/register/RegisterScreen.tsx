import { useEffect, useMemo, useRef, useState } from 'react';
import { closingOfLabel } from '../../app/closingLabel';
import { formatDayEl, formatTimeEl } from '../../app/dates';
import { isShopConfig } from '../../core/config';
import type { EntryMode } from '../../core/denominations';
import type { ClosingInputs } from '../../core/formula';
import { buildSupplierHistory, type SupplierHistory } from '../../core/suggestions';
import { loadEntryMode, saveEntryMode } from '../../data/local/openClosing';
import type { ThemePref } from '../../data/local/prefs';
import type { KeyValueStore } from '../../data/local/storage';
import type { DeviceApi, DeviceContext, DeviceError, StaffSession } from '../../data/remote/deviceApi';
import { Card } from '../../ui/Card';
import { deviceErrorMessage } from '../phone/model/messages';
import { BottomBar } from './BottomBar';
import { deriveClosing, envelopeBlockReason, submitBlockReason } from './derive';
import { EnvelopeSheet } from './EnvelopeSheet';
import { CashierSheet, HeaderMenu } from './HeaderMenu';
import { useLiveClosing } from './live/useLiveClosing';
import { SIGN_OUT_DRAIN_MS, type Writer } from './live/syncEngine';
import { LiveClosingView } from './LiveClosingView';
import { changedSinceSubmit, sameClosing, unsentBoxes } from './live/fields';
import {
  CHANGED_SINCE_SUBMIT, CONNECTING_SUBMIT_REASON, HALTED_SUBMIT_REASON, INVALID_CONFIG_MESSAGE, OFFLINE_SUBMIT_REASON, PENDING_SUBMIT_REASON,
} from './messages';
import type { ShareFn } from './share';
import { canStartNext, StartNextSheet, startNextLabel } from './StartNextSheet';
import { SubmitSheet, type SubmitTarget } from './SubmitSheet';

export interface RegisterProps {
  /** The server's view of this phone (shop, business date). The closing itself comes from the live snapshot. */
  ctx: DeviceContext;
  /** The signed-in cashier: shown in the header, author of new expense lines, token for every call. */
  session: StaffSession;
  api: DeviceApi;
  /** Must be a stable object: the live engine remounts when it changes. */
  store: KeyValueStore;
  now: () => Date;
  newId: () => string;
  share: ShareFn;
  themePref: ThemePref;
  active: boolean;
  /** Showing a cached context: submitting needs the server. */
  offline: boolean;
  onTheme: () => void;
  onOwner: () => void;
  onSignOut: () => void;
  /** Every server failure goes here; the phone gate decides what it means (sign in again, unpair, nothing). */
  onServerError: (e: DeviceError) => void;
}

const TOAST_MS = 2500;
/** A failed submit whose sheet is gone: longer, it asks the person to do something. */
const FAILED_SUBMIT_TOAST_MS = 6000;

type SheetName = 'envelope' | 'submit' | 'cashier' | 'next';

export function RegisterScreen(props: RegisterProps) {
  const { ctx, session, api, store, now, newId, share, themePref, active, offline, onTheme, onOwner, onSignOut, onServerError } = props;

  // The phone's side of the shared closing: every call carries the staff token (server-side identity).
  const writer = useMemo<Writer>(
    () => ({
      load: () => api.getOpenClosing(session.token),
      write: (e) => api.setField(session.token, e.businessDate, e.closingNo, e.key, e.value, e.baseVersion),
      live: (h) => api.live(ctx.shopId, { name: session.name }, h),
    }),
    [api, session.token, session.name, ctx.shopId],
  );
  const [fatal, setFatal] = useState<DeviceError | null>(null);
  // The queue's author is this cashier: another cashier's unsent edits on this phone are never sent with our token.
  const me = useMemo(() => ({ name: session.name, id: session.staffId }), [session.name, session.staffId]);
  const live = useLiveClosing(writer, store, ctx.shopId, me, now, {
    onFatal: (e) => {
      setFatal(e);
      onServerError(e);
    },
  });
  const { state, draft: liveDraft, edit, flush, focus, resync, drain, clearNotice, restart } = live;
  // Online, a cached snapshot of another business date (yesterday's, at startup) is not shown: anything
  // typed into it would be tagged with that day and dropped. The register waits for today's load instead.
  const staleDay = !offline && state.snapshot !== null && state.snapshot.businessDate !== ctx.businessDate;
  const snapshot = staleDay ? null : state.snapshot;
  const draft = staleDay ? null : liveDraft;
  // The closing's pinned config, never device_context's (an older/newer config would compute other totals).
  const config = snapshot !== null && isShopConfig(snapshot.config) ? snapshot.config : null;
  const derived = useMemo(() => (config !== null && draft !== null ? deriveClosing(config, draft) : null), [config, draft]);

  // How this phone shows/types the denomination boxes (a per-shop preference, not part of the closing).
  const [viewMode, setViewModeState] = useState<EntryMode>(() => loadEntryMode(store, ctx.shopId));
  const setViewMode = (m: EntryMode) => {
    setViewModeState(m);
    saveEntryMode(store, ctx.shopId, m);
  };

  const [history, setHistory] = useState<SupplierHistory>({});
  // Bumped after each successful submit so the just-submitted expense lines start suggesting.
  const [historyRound, setHistoryRound] = useState(0);
  const [sheet, setSheet] = useState<SheetName | null>(null);
  const [toast, setToast] = useState<{ text: string; ms: number } | null>(null);
  // Changes whenever a sheet opens or closes, so a slow submit can tell that its own sheet is gone.
  const sheetRound = useRef(0);
  useEffect(() => {
    sheetRound.current += 1;
  }, [sheet]);
  // Idempotency key of the submit sheet, with the inputs it was minted for. Until the server acknowledges
  // a submit, reopening the sheet for an unchanged closing keeps the key (a lost answer is then answered
  // `repeat`); any edit, an acknowledged submit or a `draft_changed` refusal makes the next send mint a new one.
  const submitKey = useRef<{ key: string; inputs: string } | null>(null);
  // Start-next sheet state; `startingNext` guards against a double tap, every path of the call settles `nextBusy`.
  const [nextBusy, setNextBusy] = useState(false);
  const [nextError, setNextError] = useState<string | null>(null);
  const startingNext = useRef(false);
  // A new closing never reuses the previous closing's submit key, and an open start-next sheet was about the
  // closing that just ended (someone else started this one): it must not turn into an offer to start the one after.
  const closingNoNow = state.snapshot?.closingNo;
  useEffect(() => {
    submitKey.current = null;
    setSheet((s) => (s === 'next' ? null : s));
  }, [closingNoNow]);

  useEffect(() => {
    let cancelled = false;
    void api.suggestionData(session.token).then((r) => {
      if (cancelled) return;
      if (r.ok) setHistory(buildSupplierHistory(r.data));
      else onServerError(r.error);
    });
    return () => {
      cancelled = true;
    };
  }, [api, onServerError, historyRound, session.token]);

  // The engine's notices (an offline edit lost to someone else, a day change) show once as a toast.
  useEffect(() => {
    if (state.notice === null) return;
    setToast({ text: state.notice, ms: TOAST_MS });
    clearNotice();
  }, [state.notice, clearNotice]);

  useEffect(() => {
    if (toast === null) return;
    const timer = setTimeout(() => setToast(null), toast.ms);
    return () => clearTimeout(timer);
  }, [toast]);

  // Leaving the register (e.g. into the owner area) must not leave a sheet mounted-but-hidden
  // with its listeners (Escape, outside click) still live.
  useEffect(() => {
    if (!active) {
      setSheet(null);
    }
  }, [active]);

  // Our queued edits go out with our token before the session ends (bounded wait). If some cannot be sent, the
  // sheet stays and says so: they stay stored under this cashier and are never sent as the next one.
  const unsent = unsentBoxes(state.pending, state.snapshot);
  const latest = useRef({ unsent, status: state.status });
  latest.current = { unsent, status: state.status };
  const [signingOut, setSigningOut] = useState(false);
  const signOutRunning = useRef(false);
  const [leftBehind, setLeftBehind] = useState(false);
  useEffect(() => {
    if (sheet === null) setLeftBehind(false);
  }, [sheet]);
  const signOut = async () => {
    if (signOutRunning.current) return;
    signOutRunning.current = true;
    setSigningOut(true);
    try {
      const sent = await drain(SIGN_OUT_DRAIN_MS);
      if (!sent && latest.current.unsent > 0) return setLeftBehind(true);
      // Without a connection the server cannot be told, and trying can take half a minute: don't wait for it.
      const told = api.signOut(session.token);
      if (latest.current.status === 'live') await told;
      onSignOut();
    } finally {
      signOutRunning.current = false;
      setSigningOut(false);
    }
  };
  const switchAnyway = () => {
    void api.signOut(session.token);
    onSignOut();
  };

  const openNext = () => {
    setNextError(null);
    setNextBusy(false);
    setSheet('next');
  };
  const startNext = async () => {
    if (snapshot === null || startingNext.current) return;
    startingNext.current = true;
    setNextBusy(true);
    setNextError(null);
    try {
      const r = await api.startNextClosing(session.token, snapshot.businessDate, snapshot.closingNo);
      if (r.ok) {
        setSheet(null);
        // One load path: the returned snapshot is not applied by hand.
        void resync();
      } else if (r.error.code === 'wrong_closing') {
        setSheet(null);
        void resync();
      } else if (
        r.error.code === 'session_invalid' || r.error.code === 'wrong_day' || r.error.code === 'not_a_device' || r.error.code === 'device_revoked'
      ) {
        setSheet(null);
        onServerError(r.error);
      } else {
        setNextError(deviceErrorMessage(r.error));
        // The server disagrees with what this phone shows: reload so the snapshot (and the button) follow it.
        if (r.error.code === 'not_submitted' || r.error.code === 'no_more_closings') void resync();
      }
    } finally {
      startingNext.current = false;
      setNextBusy(false);
    }
  };

  const header = (
    <header className="top">
      <div>
        <h1>Κλείσιμο ταμείου</h1>
        <button type="button" className="meta-btn" onClick={() => setSheet('cashier')}>
          {formatDayEl(snapshot?.businessDate ?? ctx.businessDate)} · {session.name}
        </button>
        {snapshot && snapshot.closingsPlanned > 1 && <p className="sub">{closingOfLabel(snapshot.closingNo, snapshot.closingsPlanned)}</p>}
        {snapshot?.lastSubmit && (
          <p className="sub">{`Υποβλήθηκε ${formatTimeEl(snapshot.lastSubmit.at)} · ${snapshot.lastSubmit.staffName}`}</p>
        )}
        {snapshot && changedSinceSubmit(snapshot) && (
          <p className="sub">
            <span className="badge">{CHANGED_SINCE_SUBMIT}</span> Κάνε ξανά Υποβολή.
          </p>
        )}
        {snapshot && canStartNext(snapshot, state.pending.some((p) => sameClosing(p, snapshot))) && (
          <button type="button" className="btn btn-text" onClick={openNext}>
            {startNextLabel(snapshot.closingNo + 1)}
          </button>
        )}
      </div>
      {active && <HeaderMenu themePref={themePref} onTheme={onTheme} onOwner={onOwner} />}
    </header>
  );
  const cashierSheet = active && sheet === 'cashier' && (
    <CashierSheet
      name={session.name}
      busy={signingOut}
      unsent={leftBehind ? unsent : 0}
      onSignOut={() => void signOut()}
      onSwitchAnyway={switchAnyway}
      onClose={() => setSheet(null)}
    />
  );
  // The engine stopped after a failure the gate did not take over (it would have unmounted us): offer a
  // fresh engine. Otherwise the engine is offline; the gate's own banner covers a cached context.
  const retryLive = () => {
    setFatal(null);
    restart();
  };
  const banner =
    fatal !== null ? (
      <p className="notice" role="alert">
        {deviceErrorMessage(fatal)}{' '}
        <button type="button" className="btn btn-text" onClick={retryLive}>
          Δοκίμασε ξανά
        </button>
      </p>
    ) : (
      !offline &&
      state.status === 'offline' && (
        <p className="notice" role="status">
          Εκτός σύνδεσης
        </p>
      )
    );

  // No boxes before there is a snapshot: the engine ignores edits without one.
  if (snapshot === null || draft === null || config === null || derived === null) {
    return (
      <div className="app">
        {header}
        {banner}
        <main className="page">
          {snapshot !== null && config === null ? (
            <Card>
              <p role="alert">{INVALID_CONFIG_MESSAGE}</p>
            </Card>
          ) : (
            fatal === null && (
              <p className="notice-soft">
                {state.status === 'offline' ? 'Το ταμείο θα φορτώσει μόλις υπάρξει σύνδεση.' : 'Φόρτωση…'}
              </p>
            )
          )}
        </main>
        {cashierSheet}
      </div>
    );
  }

  const envelopeDef = config.totals.find((t) => t.id === config.envelopeTotalId);
  const unsaved = state.pending.some((p) => sameClosing(p, snapshot));
  const submitBlocked =
    submitBlockReason(derived, draft) ??
    (fatal !== null ? HALTED_SUBMIT_REASON : null) ??
    (offline || state.status === 'offline' ? OFFLINE_SUBMIT_REASON : null) ??
    (unsaved ? PENDING_SUBMIT_REASON : null) ??
    (state.status !== 'live' ? CONNECTING_SUBMIT_REASON : null);

  const openSubmit = () => {
    const inputs = JSON.stringify(derived.inputs);
    if (submitKey.current?.inputs !== inputs) submitKey.current = { key: newId(), inputs };
    setSheet('submit');
  };

  // Sends exactly the closing the sheet froze: a closing that changed under the open sheet is refused by the
  // server (wrong_closing / wrong_day / config_mismatch), never written as the new one.
  const submit = async (inputs: ClosingInputs, revision: number, target: SubmitTarget) => {
    const json = JSON.stringify(inputs);
    if (submitKey.current?.inputs !== json) submitKey.current = { key: newId(), inputs: json };
    const key = submitKey.current.key;
    const round = sheetRound.current;
    const r = await api.submit(session.token, target.configId, target.businessDate, target.closingNo, inputs, revision, key);
    if (r.ok) {
      submitKey.current = null;
      setToast({ text: 'Το κλείσιμο υποβλήθηκε', ms: TOAST_MS });
      setHistoryRound((n) => n + 1);
      // «Υποβλήθηκε …» also arrives by broadcast; the load covers a missed one.
      void resync();
    } else {
      const ended = r.error.code === 'wrong_closing';
      if (ended || r.error.code === 'draft_changed') {
        // Someone changed the closing after this sheet's snapshot, or the next closing started: fetch it; the next
        // tap is a new submit.
        submitKey.current = null;
        void resync();
      } else {
        onServerError(r.error);
      }
      // The sheet of a closing that is over must not be tapped again: it goes.
      if (ended) setSheet((s) => (s === 'submit' ? null : s));
      // The sheet shows its own failure; when it is gone (closed while the answer was on its way) a toast does.
      if (ended || sheetRound.current !== round) {
        setToast({ text: `Η υποβολή δεν ολοκληρώθηκε. ${deviceErrorMessage(r.error)}`, ms: FAILED_SUBMIT_TOAST_MS });
      }
    }
    return r;
  };

  return (
    <div className="app">
      {header}
      {banner}
      <main className="page">
        <LiveClosingView
          key={`${snapshot.businessDate}:${snapshot.closingNo}`} // an open calculator belongs to the closing it was opened on
          config={config}
          draft={draft}
          derived={derived}
          viewMode={viewMode}
          onViewMode={setViewMode}
          presence={state.presence}
          edit={edit}
          flush={flush}
          focus={focus}
          author={{ kind: 'staff', id: session.staffId }}
          newId={newId}
          now={now}
          history={history}
          active={active}
        />
      </main>
      <BottomBar
        label={envelopeDef?.label ?? ''}
        amountCents={derived.totals[config.envelopeTotalId] ?? 0}
        envelopeBlocked={envelopeBlockReason(derived)}
        submitBlocked={submitBlocked}
        onEnvelope={() => setSheet('envelope')}
        onSubmit={openSubmit}
      />
      {active && sheet === 'envelope' && (
        <EnvelopeSheet denominations={config.denominations} envelope={derived.envelope} onClose={() => setSheet(null)} />
      )}
      {active && sheet === 'submit' && (
        <SubmitSheet
          config={config}
          configId={snapshot.configId}
          draft={draft}
          derived={derived}
          revision={snapshot.revision}
          closingNo={snapshot.closingNo}
          closingsPlanned={snapshot.closingsPlanned}
          blocked={submitBlocked}
          onSubmit={submit}
          onShare={share}
          onClose={() => setSheet(null)}
        />
      )}
      {active && sheet === 'next' && (
        <StartNextSheet
          nextNo={snapshot.closingNo + 1}
          cashMode={snapshot.cashMode}
          busy={nextBusy}
          error={nextError}
          onConfirm={() => void startNext()}
          onClose={() => setSheet(null)}
        />
      )}
      {cashierSheet}
      {toast !== null && (
        <div className="toast" role="status">
          {toast.text}
        </div>
      )}
    </div>
  );
}
