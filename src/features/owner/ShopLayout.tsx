import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { ShopTab } from '../../app/router';
import type { KeyValueStore } from '../../data/local/storage';
import type { OwnerApi } from '../../data/remote/ownerApi';
import { Card } from '../../ui/Card';
import { checkName, SHOP_NAME_MAX } from './model/limits';
import { nameProblemMessage, ownerErrorMessage } from './model/messages';
import { allowedTabs, can, landingTab, type ShopRole } from './model/roles';
import { DevicesScreen } from './DevicesScreen';
import { ErrorText, OwnerHeader, type OwnerNavigate } from './OwnerUi';
import { OwnerStaffScreen } from './OwnerStaffScreen';
import { DayScreen } from './history/DayScreen';
import { HistoryScreen, type HistoryRange } from './history/HistoryScreen';
import { TodayScreen } from './TodayScreen';
import { officeQueueAuthor } from './todayWriter';
import { SettingsScreen } from './settings/SettingsScreen';
import { useAction } from './useAction';
import { useLeaveGuard, type LeaveGuard } from './useLeaveGuard';

export interface ShopLayoutProps {
  api: OwnerApi;
  shopId: string;
  tab: ShopTab;
  /** A day of the history tab (`#/owner/shop/<id>/history/<date>`). */
  date?: string;
  /** A closing of that day (`…/history/<date>/<n>`). */
  closingNo?: number;
  navigate: OwnerNavigate;
  store: KeyValueStore;
  now: () => Date;
  /** origin + pathname, for invite links; defaults to the current page. */
  redirectBase?: string;
  email: string | null;
  /** The signed-in account's auth uid (the pending-edit queue author of «Σήμερα»). */
  userId: string | null;
  onSignOut: () => void;
  /** Leaves the owner area back to the register. */
  onExit: () => void;
}

const TABS: { tab: ShopTab; label: string }[] = [
  { tab: 'today', label: 'Σήμερα' },
  { tab: 'history', label: 'Ιστορικό' },
  { tab: 'settings', label: 'Ρυθμίσεις' },
  { tab: 'staff', label: 'Προσωπικό' },
  { tab: 'devices', label: 'Συσκευές' },
];

type Load = { status: 'loading' } | { status: 'error'; message: string } | { status: 'missing' } | { status: 'ready'; name: string; role: ShopRole; myName: string };

export function ShopLayout({ api, shopId, tab, date, closingNo, navigate, store, now, redirectBase, email, userId, onSignOut, onExit }: ShopLayoutProps) {
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [renaming, setRenaming] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  const rename = useAction();
  /** Unsaved correction edits: every way out of this layout goes through `guard.leave`. */
  const guard = useLeaveGuard();
  /** The history week shown (its Monday and Sunday), kept here because the list unmounts while a day is open. Per shop. */
  const [historyRange, setHistoryRange] = useState<({ shopId: string } & HistoryRange) | null>(null);
  const keepHistoryRange = useCallback((from: string, to: string) => setHistoryRange({ shopId, from, to }), [shopId]);

  const role = load.status === 'ready' ? load.role : null;
  const myName = load.status === 'ready' ? load.myName : '';
  const me = useMemo(() => ({ name: myName, id: officeQueueAuthor(userId ?? 'unknown') }), [myName, userId]);
  const tabAllowed = role === null || allowedTabs(role).includes(tab);
  useEffect(() => {
    if (role !== null && !tabAllowed) navigate({ name: 'shop', shopId, tab: landingTab(role) }, { replace: true });
  }, [role, tabAllowed, navigate, shopId]);

  // On the narrowest phones the tab strip scrolls: the open tab is always in view.
  const tabsRef = useRef<HTMLElement>(null);
  useEffect(() => {
    tabsRef.current?.querySelector('[aria-current]')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [tab, role]);

  useEffect(() => {
    let cancelled = false;
    setLoad({ status: 'loading' });
    void api.listShops().then((r) => {
      if (cancelled) return;
      if (!r.ok) return setLoad({ status: 'error', message: ownerErrorMessage(r.error) });
      const shop = r.data.find((s) => s.id === shopId);
      setLoad(shop ? { status: 'ready', name: shop.name, role: shop.role, myName: shop.myName } : { status: 'missing' });
    });
    return () => {
      cancelled = true;
    };
  }, [api, shopId, attempt]);

  const saveName = async (e: FormEvent) => {
    e.preventDefault();
    const n = checkName(draftName, SHOP_NAME_MAX);
    if (!n.ok) return rename.fail(nameProblemMessage(n.problem, SHOP_NAME_MAX));
    const r = await rename.run(() => api.renameShop(shopId, n.value));
    if (r.ok) {
      setLoad((l) => (l.status === 'ready' ? { ...l, name: n.value } : l));
      setRenaming(false);
    }
  };

  const back = () => guard.leave(() => navigate({ name: 'shops' }));
  if (load.status !== 'ready') {
    return (
      <div className="app">
        <OwnerHeader title="Κατάστημα" onBack={back} />
        <main className="page">
          {load.status === 'loading' && <p className="notice-soft">Φόρτωση…</p>}
          {load.status === 'missing' && <p className="notice-soft">Το κατάστημα δεν βρέθηκε.</p>}
          {load.status === 'error' && (
            <>
              <p className="form-error" role="alert">
                {load.message}
              </p>
              <button type="button" className="btn btn-text" onClick={retry}>
                Ξανά
              </button>
            </>
          )}
        </main>
      </div>
    );
  }

  if (!tabAllowed) return null;

  return (
    <div className="app">
      <OwnerHeader
        title={load.name}
        onBack={back}
        right={
          can(load.role, 'editShop') && (
          <button
            type="button"
            className="icon-btn"
            aria-label="Μετονομασία καταστήματος"
            onClick={() => {
              rename.clear();
              setDraftName(load.name);
              setRenaming(true);
            }}
          >
            ✎
          </button>
          )
        }
      />
      {renaming && (
        <Card>
          <form className="form" onSubmit={saveName} noValidate>
            <label className="labeled">
              Νέο όνομα καταστήματος
              <input className="text-field" value={draftName} onChange={(e) => setDraftName(e.target.value)} />
            </label>
            <div className="sheet-actions">
              <button type="button" className="btn btn-text" onClick={() => setRenaming(false)}>
                Άκυρο
              </button>
              <button type="submit" className="btn btn-primary" aria-label="Αποθήκευση ονόματος" disabled={rename.busy}>
                Αποθήκευση
              </button>
            </div>
            <ErrorText state={rename.state} />
          </form>
        </Card>
      )}
      <nav className="tabs" aria-label="Ενότητες καταστήματος" ref={tabsRef}>
        {TABS.filter((t) => allowedTabs(load.role).includes(t.tab)).map((t) => (
          <button key={t.tab} type="button" aria-current={t.tab === tab ? 'page' : undefined} onClick={() => guard.leave(() => navigate({ name: 'shop', shopId, tab: t.tab }))}>
            {t.label}
          </button>
        ))}
      </nav>
      <main className="page">
        <TabBody
          tab={tab}
          date={date}
          closingNo={closingNo}
          api={api}
          shopId={shopId}
          shopName={load.name}
          navigate={navigate}
          store={store}
          now={now}
          role={load.role}
          redirectBase={redirectBase}
          me={me}
          historyRange={historyRange?.shopId === shopId ? historyRange : null}
          onHistoryRange={keepHistoryRange}
          guard={guard}
        />
      </main>
      <footer className="notice-soft" style={{ padding: '0 12px 16px' }}>
        <button type="button" className="link" onClick={() => guard.leave(onExit)}>
          ← Ταμείο
        </button>{' '}
        · {email ?? ''}{' '}
        <button type="button" className="link" onClick={() => guard.leave(onSignOut)}>
          Αποσύνδεση
        </button>
      </footer>
      {guard.sheet}
    </div>
  );
}

interface TabBodyProps {
  tab: ShopTab;
  date?: string;
  closingNo?: number;
  api: OwnerApi;
  shopId: string;
  shopName: string;
  navigate: OwnerNavigate;
  store: KeyValueStore;
  now: () => Date;
  role: ShopRole;
  redirectBase?: string;
  me: { name: string; id: string };
  historyRange: HistoryRange | null;
  onHistoryRange: (from: string, to: string) => void;
  guard: LeaveGuard;
}

function TabBody({ tab, date, closingNo, api, shopId, shopName, navigate, store, now, role, redirectBase, me, historyRange, onHistoryRange, guard }: TabBodyProps) {
  if (tab === 'today') return <TodayScreen key={shopId} api={api} shopId={shopId} store={store} now={now} me={me} />;
  if (tab === 'history') {
    return date ? (
      // Not keyed by the closing: switching closings of one day keeps the loaded day.
      <DayScreen key={shopId + date} api={api} shopId={shopId} date={date} closingNo={closingNo} navigate={navigate} now={now} canCorrect={can(role, 'correct')} guard={guard} />
    ) : (
      <HistoryScreen key={shopId} api={api} shopId={shopId} shopName={shopName} navigate={navigate} initialRange={historyRange} onRangeLoaded={onHistoryRange} canOpenToday={allowedTabs(role).includes('today')} />
    );
  }
  if (tab === 'settings') {
    return <SettingsScreen key={shopId} api={api} shopId={shopId} shopName={shopName} navigate={navigate} store={store} now={now} redirectBase={redirectBase} />;
  }
  if (tab === 'staff') return <OwnerStaffScreen api={api} shopId={shopId} now={now} role={role} shopName={shopName} redirectBase={redirectBase} />;
  return <DevicesScreen api={api} shopId={shopId} shopName={shopName} />;
}
