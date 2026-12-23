import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import { clearCachedContext, clearStaffSession, loadCachedContext, loadStaffSession, saveStaffSession } from '../../data/local/phone';
import type { ThemePref } from '../../data/local/prefs';
import type { KeyValueStore } from '../../data/local/storage';
import type { DeviceApi, DeviceError, StaffSession } from '../../data/remote/deviceApi';
import { RegisterScreen } from '../register/RegisterScreen';
import type { ShareFn } from '../register/share';
import { Card } from '../../ui/Card';
import { Sheet } from '../../ui/Sheet';
import { JoinScreen } from './JoinScreen';
import { gateReducer } from './model/gate';
import { joinStore } from './model/join';
import { loadGate } from './model/load';
import { deviceErrorMessage } from './model/messages';
import { platformLabel } from './model/platform';
import { SignInScreen } from './SignInScreen';

/** A store link that was opened (`#/join/<key>`); `key: null` = the link was malformed. */
export type JoinLink = { key: string | null };

const MALFORMED_LINK = 'Ο σύνδεσμος δεν είναι σωστός.';

/** A start this slow opens the cached register (when there is one to open) while the load goes on. */
export const SLOW_LOAD_MS = 4000;
/** While offline and visible, the phone asks the server again this often. */
export const OFFLINE_RECHECK_MS = 25_000;

export interface PhoneAppProps {
  /** null = the server connection is not configured. */
  api: DeviceApi | null;
  store: KeyValueStore;
  now: () => Date;
  newId: () => string;
  share: ShareFn;
  themePref: ThemePref;
  /** false while the owner area is on screen (the phone stays mounted, hidden). */
  active: boolean;
  onTheme: () => void;
  onOwner: () => void;
  /** The store link in the address bar right now (App parses it), or null. Taken once, then `onLinkTaken`. */
  link: JoinLink | null;
  /** The link has been taken: App replaces the hash with `#/` (so a reload does not run it again). */
  onLinkTaken: () => void;
}

function Message({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="app">
      <header className="top">
        <h1>{title}</h1>
      </header>
      <main className="page">
        <Card>{children}</Card>
      </main>
    </div>
  );
}

function RetryScreen({ onRetry }: { onRetry: () => void }) {
  return (
    <Message title="Δεν υπάρχει σύνδεση">
      <p className="sub">Το ταμείο χρειάζεται σύνδεση την πρώτη φορά που ανοίγει σε αυτή τη συσκευή.</p>
      <button type="button" className="btn btn-primary" onClick={onRetry}>
        Δοκίμασε ξανά
      </button>
    </Message>
  );
}

function LoadErrorScreen({ error, onRetry }: { error: DeviceError; onRetry: () => void }) {
  return (
    <Message title="Ταμείο">
      <p role="alert">{deviceErrorMessage(error)}</p>
      <button type="button" className="btn btn-primary" onClick={onRetry}>
        Δοκίμασε ξανά
      </button>
    </Message>
  );
}

const OfflineBanner = ({ checking, onRetry }: { checking: boolean; onRetry: () => void }) => (
  <p className="notice" role="status">
    Εκτός σύνδεσης{' '}
    <button type="button" className="btn btn-text" disabled={checking} onClick={onRetry}>
      {checking ? 'Έλεγχος…' : 'Δοκίμασε ξανά'}
    </button>
  </p>
);

/** The phone shell: store entry → staff sign-in → register, driven only by gateReducer. */
export function PhoneApp({ api, store, now, newId, share, themePref, active, onTheme, onOwner, link: linkProp, onLinkTaken }: PhoneAppProps) {
  const [gate, dispatch] = useReducer(gateReducer, { s: 'loading' });
  const label = useMemo(() => platformLabel(typeof navigator === 'undefined' ? '' : navigator.userAgent), []);

  // The one load path (incl. the silent re-join with a stored key: model/load.ts). `running` is the load whose
  // answer counts: a newer one replaces it, and a late answer of a replaced one is dropped.
  const running = useRef<object | null>(null);
  // The person tapped «Δοκίμασε ξανά» on the offline banner and a load is still running.
  const [checking, setChecking] = useState(false);
  const load = useCallback(async () => {
    if (api === null) return dispatch({ t: 'no_client' });
    const mine = {};
    running.current = mine;
    const isCurrent = () => running.current === mine;
    const answer = await loadGate(api, store, label, isCurrent);
    if (!isCurrent()) return;
    running.current = null;
    setChecking(false);
    dispatch(answer);
  }, [api, store, label]);

  // Runs on mount and whenever the gate asks for a reload by entering `loading`. An answer that takes long (an
  // expired access token without a connection: auth-js retries for ~25 s) must not keep the register away: after
  // SLOW_LOAD_MS the cached one opens, offline, and the answer lands later.
  const reloading = gate.s === 'loading';
  useEffect(() => {
    if (!reloading) return;
    void load();
    const slow = setTimeout(
      () => dispatch({ t: 'slow', cached: loadCachedContext(store), stored: loadStaffSession(store) }),
      SLOW_LOAD_MS,
    );
    return () => clearTimeout(slow);
  }, [reloading, load, store]);

  // Stored state follows the gate: the session lives exactly as long as `ready`.
  useEffect(() => {
    if (gate.s === 'ready') saveStaffSession(store, gate.session);
    if (gate.s === 'signed_out' || gate.s === 'unpaired') clearStaffSession(store);
    if (gate.s === 'unpaired') clearCachedContext(store);
  }, [gate, store]);

  // While offline, ask the server again when the browser regains its connection, when the page is looked at again,
  // and every OFFLINE_RECHECK_MS while it is (a check right after a reconnect can still fail). In the background and
  // one at a time: the register / sign-in screen stays as it is, and the gate changes only if the answer decides.
  const offline = gate.s === 'offline_no_cache' || ((gate.s === 'ready' || gate.s === 'signed_out') && gate.offline);
  const recheck = useCallback(() => {
    if (running.current === null) void load();
  }, [load]);
  useEffect(() => {
    if (!offline) return;
    const whenVisible = () => {
      if (document.visibilityState === 'visible') recheck();
    };
    window.addEventListener('online', recheck);
    document.addEventListener('visibilitychange', whenVisible);
    const timer = setInterval(whenVisible, OFFLINE_RECHECK_MS);
    return () => {
      window.removeEventListener('online', recheck);
      document.removeEventListener('visibilitychange', whenVisible);
      clearInterval(timer);
    };
  }, [offline, recheck]);
  const checkNow = () => {
    setChecking(true);
    recheck();
  };
  const retry = useCallback(() => dispatch({ t: 'retry' }), []);

  // Link intake: the link is copied into state once (a re-render or StrictMode's second effect run with the
  // same link must not take it twice) and App clears the hash. A later, new link is taken again.
  const [link, setLink] = useState<JoinLink | null>(null);
  const linkTaken = useRef(false);
  useEffect(() => {
    if (linkProp === null) {
      linkTaken.current = false;
      return;
    }
    if (linkTaken.current) return;
    linkTaken.current = true;
    setLink({ key: linkProp.key });
    onLinkTaken();
  }, [linkProp, onLinkTaken]);

  // A link on a phone that is already in a store: same store → nothing to do; another store → ask first.
  const [linkNotice, setLinkNotice] = useState<string | null>(null);
  const [switchKey, setSwitchKey] = useState<string | null>(null);
  const [switching, setSwitching] = useState(false);
  const inStore = gate.s === 'signed_out' || gate.s === 'ready';
  const actedOn = useRef<JoinLink | null>(null);
  useEffect(() => {
    if (link === null || !inStore || api === null || actedOn.current === link) return;
    actedOn.current = link;
    const key = link.key;
    if (key === null) {
      setLink(null);
      return setLinkNotice(MALFORMED_LINK);
    }
    void joinStore(api, store, key, label).then((r) => {
      if (!r.ok && r.error.code === 'other_shop') return setSwitchKey(key);
      setLink(null);
      if (!r.ok) setLinkNotice(deviceErrorMessage(r.error));
    });
  }, [link, inStore, api, store, label]);

  const cancelSwitch = useCallback(() => {
    setSwitchKey(null);
    setLink(null);
  }, []);
  const confirmSwitch = async () => {
    if (api === null || switchKey === null) return;
    setSwitching(true);
    const r = await joinStore(api, store, switchKey, label, { switchShop: true });
    setSwitching(false);
    setSwitchKey(null);
    setLink(null);
    if (!r.ok) return setLinkNotice(deviceErrorMessage(r.error));
    // The stored session and context are the old store's: gone before the reload, or a slow one would open them.
    clearStaffSession(store);
    clearCachedContext(store);
    dispatch({ t: 'paired' });
  };

  const onPaired = useCallback(() => {
    setLink(null);
    dispatch({ t: 'paired' });
  }, []);
  const signedOutShopId = gate.s === 'signed_out' ? gate.ctx.shopId : '';
  const onSignedIn = useCallback(
    (signed: StaffSession) => {
      // device.ts only knows the shop after a successful context(); offline it comes from the cached one.
      const session = signed.shopId === '' ? { ...signed, shopId: signedOutShopId } : signed;
      // Stored before the event: if the gate reloads, the fresh context finds it and opens the register.
      saveStaffSession(store, session);
      dispatch({ t: 'signed_in', session });
    },
    [store, signedOutShopId],
  );
  const onServerError = useCallback(
    (error: DeviceError) => {
      if (error.code === 'session_invalid' || error.code === 'wrong_day') clearStaffSession(store);
      dispatch({ t: 'server_error', error });
    },
    [store],
  );

  const onSignOut = useCallback(() => dispatch({ t: 'signed_out' }), []);

  /** Above the sign-in screen / register: what became of a link, and the switch-store question. */
  const linkOverlay = (shopName: string) => (
    <>
      {linkNotice !== null && (
        <p className="notice" role="alert">
          {linkNotice}{' '}
          <button type="button" className="btn btn-text" onClick={() => setLinkNotice(null)}>
            Κλείσιμο
          </button>
        </p>
      )}
      {switchKey !== null && (
        <Sheet title="Αλλαγή καταστήματος" onClose={cancelSwitch}>
          <p>{`Η συσκευή είναι στο «${shopName}». Να μπει στο κατάστημα του συνδέσμου;`}</p>
          <button type="button" className="btn btn-text" onClick={cancelSwitch}>
            Άκυρο
          </button>{' '}
          <button type="button" className="btn btn-primary" disabled={switching} onClick={() => void confirmSwitch()}>
            Αλλαγή
          </button>
        </Sheet>
      )}
    </>
  );

  switch (gate.s) {
    case 'loading':
      return <p className="notice-soft">Φόρτωση…</p>;
    case 'unconfigured':
      return (
        <Message title="Ταμείο">
          <p>Η εφαρμογή δεν έχει ρυθμιστεί σωστά και δεν μπορεί να συνδεθεί. Ενημέρωσε τον υπεύθυνο του καταστήματος.</p>
        </Message>
      );
    case 'offline_no_cache':
      return <RetryScreen onRetry={retry} />;
    case 'load_error':
      return <LoadErrorScreen error={gate.error} onRetry={retry} />;
    case 'unpaired':
      // api is non-null here: without a client the gate is `unconfigured`.
      // A new link remounts the screen, so its key is filled in and tried once.
      return (
        api && (
          <JoinScreen
            key={link === null ? 'typed' : `link:${link.key ?? ''}`}
            api={api}
            store={store}
            label={label}
            notice={link !== null && link.key === null ? MALFORMED_LINK : gate.notice}
            initialKey={link?.key ?? null}
            onJoined={onPaired}
            onOwner={onOwner}
          />
        )
      );
    case 'signed_out':
      return (
        api && (
          <>
            {gate.offline && <OfflineBanner checking={checking} onRetry={checkNow} />}
            {linkOverlay(gate.ctx.shopName)}
            <SignInScreen api={api} shopName={gate.ctx.shopName} offline={gate.offline} onSignedIn={onSignedIn} onServerError={onServerError} onOwner={onOwner} />
          </>
        )
      );
    case 'ready': {
      const { ctx, session } = gate;
      // api is non-null here: without a client the gate is `unconfigured`.
      if (api === null) return null;
      // The register computes with the open closing's pinned config (from its snapshot), not ctx.config.
      return (
        <>
          {gate.offline && <OfflineBanner checking={checking} onRetry={checkNow} />}
          {linkOverlay(ctx.shopName)}
          <RegisterScreen
            key={`${ctx.shopId}:${ctx.businessDate}`}
            ctx={ctx}
            session={session}
            api={api}
            store={store}
            now={now}
            newId={newId}
            share={share}
            themePref={themePref}
            active={active}
            offline={gate.offline}
            onTheme={onTheme}
            onOwner={onOwner}
            onSignOut={onSignOut}
            onServerError={onServerError}
          />
        </>
      );
    }
  }
}
