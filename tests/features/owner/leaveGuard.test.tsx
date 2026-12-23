// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ownerHash, parseAppRoute, useHash } from '../../../src/app/router';
import type { ClosingInputs } from '../../../src/core/formula';
import { juiceBarPreset } from '../../../src/core/presets';
import { memoryStore } from '../../../src/data/local/storage';
import type { OwnerApi } from '../../../src/data/remote/ownerApi';
import type { ClosingVersion, DayDetail } from '../../../src/features/owner/history/types';
import { ShopLayout } from '../../../src/features/owner/ShopLayout';
import { fail, fakeApi, ok } from './fakeApi';

const SHOP = '3f2c1a9e-5b7d-4c8e-9f10-112233445566';
const DATE = '2026-11-09';
const DAY_HASH = ownerHash({ name: 'shop', shopId: SHOP, tab: 'history', date: DATE });
const LIST_HASH = ownerHash({ name: 'shop', shopId: SHOP, tab: 'history' });
const inputs = (hundreds: number): ClosingInputs => ({ schema: 2, counts: { '10000': hundreds }, channelCents: { wolt: 1000 }, expenses: [] });
const version = (id: string, hundreds: number): ClosingVersion => ({
  id, kind: 'staff', authorName: 'ΜΑΡΙΑ', createdAt: '2026-11-09T19:42:00Z', configId: 'cfg1', inputs: inputs(hundreds), correctsId: null,
});
const day: DayDetail = {
  today: '2026-11-11', businessDate: DATE, cashMode: 'separate', closingsPlanned: 2, liveClosingNo: null, configs: { cfg1: juiceBarPreset }, staffNames: {},
  closings: [{ closingNo: 1, versions: [version('k1', 1)], open: null }, { closingNo: 2, versions: [version('k2', 2)], open: null }],
};

const onSignOut = vi.fn();
const onExit = vi.fn();
/** The real hash router around the layout, as App and OwnerApp do it. */
function Harness({ api }: { api: OwnerApi }) {
  const [hash, setHash] = useHash();
  const r = parseAppRoute(hash);
  if (r.area !== 'owner' || r.route.name !== 'shop') return <p>αλλού: {hash}</p>;
  return (
    <ShopLayout
      api={api} shopId={r.route.shopId} tab={r.route.tab} date={r.route.date} closingNo={r.route.closingNo}
      navigate={(to, o) => setHash(ownerHash(to), o)} store={STORE} now={NOW} email="o@t.gr" userId="u1" onSignOut={onSignOut} onExit={onExit}
    />
  );
}
const STORE = memoryStore();
const NOW = () => new Date(2026, 10, 11, 12);

const box = () => screen.getByLabelText('100€') as HTMLInputElement;
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const dialog = () => screen.queryByRole('dialog', { name: 'Οι αλλαγές δεν αποθηκεύτηκαν' });
const stay = () => fireEvent.click(within(dialog()!).getByRole('button', { name: 'Συνέχεια διόρθωσης' }));
const discard = () => fireEvent.click(within(dialog()!).getByRole('button', { name: 'Έξοδος χωρίς αποθήκευση' }));
const pill = (name: string) => within(screen.getByRole('group', { name: 'Κλεισίματα' })).getByRole('button', { name });

async function edit(saveClosing?: OwnerApi['saveClosing']) {
  const api = fakeApi({
    listShops: vi.fn(() => ok([{ id: SHOP, name: 'Μαγαζί', role: 'owner' as const, myName: 'Ιδιοκτήτης' }])),
    closingDay: vi.fn(() => ok(day)), ...(saveClosing ? { saveClosing } : {}),
  });
  render(<Harness api={api} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Διόρθωση' }));
  await screen.findByLabelText('100€');
  return api;
}
const unloadBlocked = () => {
  const e = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(e);
  return e.defaultPrevented;
};

beforeEach(async () => {
  window.history.replaceState(null, '', LIST_HASH);
  window.history.pushState(null, '', DAY_HASH);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('leaving an unsaved correction', () => {
  const ways: [string, () => void, () => void][] = [
    ['a tab', () => fireEvent.click(screen.getByRole('button', { name: 'Συσκευές' })), () => expect(window.location.hash).toContain('/devices')],
    ['the header arrow', () => fireEvent.click(screen.getByRole('button', { name: 'Πίσω' })), () => expect(screen.getByText(/αλλού/)).toBeTruthy()],
    ['← Ιστορικό', () => fireEvent.click(screen.getByRole('button', { name: '← Ιστορικό' })), () => expect(window.location.hash).toBe(LIST_HASH)],
    ['another closing', () => fireEvent.click(pill('1ο')), () => expect(screen.getByText('100€ × 1')).toBeTruthy()],
    ['«Άκυρο»', () => fireEvent.click(screen.getByRole('button', { name: 'Άκυρο' })), () => expect(screen.getByText('100€ × 2')).toBeTruthy()],
    ['sign-out', () => fireEvent.click(screen.getByRole('button', { name: 'Αποσύνδεση' })), () => expect(onSignOut).toHaveBeenCalledTimes(1)],
    ['← Ταμείο', () => fireEvent.click(screen.getByRole('button', { name: '← Ταμείο' })), () => expect(onExit).toHaveBeenCalledTimes(1)],
  ];

  it.each(ways)('%s asks first; staying keeps the typed value, leaving goes on', async (_n, go, landed) => {
    await edit();
    type('100€', '9');
    go();
    expect(dialog()).not.toBeNull();
    stay();
    expect(dialog()).toBeNull();
    expect(box().value).toBe('9');
    expect(window.location.hash).toBe(DAY_HASH);
    go();
    discard();
    expect(dialog()).toBeNull();
    landed();
  });

  it.each(ways)('%s does not ask when nothing changed', async (_n, go, landed) => {
    await edit();
    type('100€', '9');
    type('100€', '2');
    go();
    expect(dialog()).toBeNull();
    landed();
  });

  it('an invalid box, and a description still without an amount, also count as changes', async () => {
    await edit();
    type('WOLT', '1.234');
    fireEvent.click(screen.getByRole('button', { name: 'Άκυρο' }));
    expect(dialog()).not.toBeNull();
    stay();
    type('WOLT', '10');
    fireEvent.click(screen.getByRole('button', { name: '+ Έξοδο' }));
    expect(unloadBlocked()).toBe(false); // an empty line is nothing to lose
    type('Περιγραφή εξόδου 1', 'Πάγος');
    expect(unloadBlocked()).toBe(true);
  });

  it('the pill of the shown closing neither asks nor loses the value', async () => {
    await edit();
    type('100€', '9');
    fireEvent.click(pill('2ο'));
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(dialog()).toBeNull();
    expect(box().value).toBe('9');
  });

  it('browser back asks, keeps the page and address, then really goes back', async () => {
    await edit();
    type('100€', '9');
    window.history.back();
    await waitFor(() => expect(dialog()).not.toBeNull());
    expect(window.location.hash).toBe(DAY_HASH);
    stay();
    expect(box().value).toBe('9');
    window.history.back();
    await waitFor(() => expect(dialog()).not.toBeNull());
    discard();
    await waitFor(() => expect(window.location.hash).toBe(LIST_HASH));
    await screen.findByRole('button', { name: 'Αυτή η εβδομάδα' });
    expect(dialog()).toBeNull();
  });

  it('an address that leaves the owner area asks too', async () => {
    await edit();
    type('100€', '9');
    window.location.hash = '#/';
    await waitFor(() => expect(dialog()).not.toBeNull());
    expect(box().value).toBe('9');
  });

  it('closing the page warns only while something is unsaved', async () => {
    await edit();
    expect(unloadBlocked()).toBe(false);
    type('100€', '9');
    expect(unloadBlocked()).toBe(true);
    type('100€', '2');
    expect(unloadBlocked()).toBe(false);
  });

  it('never asks after a successful save', async () => {
    await edit();
    type('100€', '9');
    fireEvent.click(screen.getByRole('button', { name: 'Αποθήκευση' }));
    await screen.findByRole('button', { name: 'Διόρθωση' });
    await waitFor(() => expect(unloadBlocked()).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: '← Ιστορικό' }));
    expect(dialog()).toBeNull();
    expect(window.location.hash).toBe(LIST_HASH);
  });

  it('a save that lands while the question is open answers it: the page moves on', async () => {
    let settle: (r: { ok: true; data: { closingId: string; repeat: boolean } }) => void = () => {};
    await edit(vi.fn(() => new Promise<{ ok: true; data: { closingId: string; repeat: boolean } }>((res) => { settle = res; })));
    type('100€', '9');
    fireEvent.click(screen.getByRole('button', { name: 'Αποθήκευση' }));
    fireEvent.click(screen.getByRole('button', { name: '← Ιστορικό' }));
    expect(dialog()).not.toBeNull();
    settle({ ok: true, data: { closingId: 'k3', repeat: false } });
    await waitFor(() => expect(window.location.hash).toBe(LIST_HASH));
    expect(dialog()).toBeNull();
  });

  it('never asks for «Φόρτωση νέας»', async () => {
    const api = await edit(vi.fn(() => fail<{ closingId: string; repeat: boolean }>({ code: 'closing_changed', currentId: 'k9' })));
    type('100€', '9');
    fireEvent.click(screen.getByRole('button', { name: 'Αποθήκευση' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Το κλείσιμο άλλαξε' })).getByRole('button', { name: 'Φόρτωση νέας' }));
    expect(dialog()).toBeNull();
    await waitFor(() => expect(api.closingDay).toHaveBeenCalledTimes(2));
  });
});
