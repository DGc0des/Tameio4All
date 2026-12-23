// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { juiceBarPreset } from '../../../src/core/presets';
import { formatEuro } from '../../../src/core/money';
import { deriveClosing } from '../../../src/features/register/derive';
import { draftFromFields } from '../../../src/features/register/live/merge';
import { WRONG_DAY_NOTICE } from '../../../src/features/register/live/syncEngine';
import { CHANGED_SINCE_SUBMIT } from '../../../src/features/register/messages';
import { loadEntryMode, savePending, saveSnapshot } from '../../../src/data/local/openClosing';
import { memoryStore } from '../../../src/data/local/storage';
import type { LiveHandlers } from '../../../src/data/remote/live';
import type { Snapshot } from '../../../src/features/register/live/fields';
import { ownerErrorMessage } from '../../../src/features/owner/model/messages';
import { ShopLayout } from '../../../src/features/owner/ShopLayout';
import { TodayScreen } from '../../../src/features/owner/TodayScreen';
import { fakeLive, type FakeLive } from '../phone/fakeDeviceApi';
import { fail, fakeApi, ok } from './fakeApi';

afterEach(cleanup);

const SHOP = '3f2c1a9e-5b7d-4c8e-9f10-112233445566';
const snap = (over: Partial<Snapshot> = {}): Snapshot => ({
  id: 'oc-1', businessDate: '2026-11-07', configId: 'c1', config: juiceBarPreset, revision: 0, closingNo: 1, closingsPlanned: 1, cashMode: 'separate' as const, lastSubmit: null, fields: {}, ...over,
});

const ME = { name: "Ιδιοκτήτης", id: "owner" };

function setup(over: Parameters<typeof fakeApi>[0] = {}, store = memoryStore(), newId: () => string = () => 'id-1') {
  const channels: FakeLive[] = [];
  const api = fakeApi({
    todayClosing: vi.fn(() => ok(snap())),
    live: vi.fn((_s: string, _m: { name: string }, h: LiveHandlers) => {
      const l = fakeLive(h);
      channels.push(l);
      return l;
    }),
    ...over,
  });
  const view = render(<TodayScreen api={api} shopId={SHOP} store={store} now={() => new Date(2026, 10, 7, 22, 0)} me={ME} newId={newId} />);
  return { api, store, channels, ...view };
}
/** Waits for the closing to render. */
const loaded = () => screen.findByLabelText('100€');
const box = (label: string) => screen.getByLabelText(label) as HTMLInputElement;

const type = (value: string) => {
  fireEvent.focus(box('100€'));
  fireEvent.change(box('100€'), { target: { value } });
  fireEvent.blur(box('100€'));
};
const FIELD = { key: 'd:10000', value: { text: '300', mode: 'amount' }, version: 1, updatedByName: 'ΜΑΡΙΑ', updatedAt: '2026-11-07T20:00:00Z', revision: 1, businessDate: '2026-11-07', closingNo: 1 };

describe('TodayScreen', () => {
  it('shows an empty closing with the not-submitted line and no submit button', async () => {
    setup();
    expect((await loaded() as HTMLInputElement).value).toBe('');
    expect(screen.getByText('Δεν έχει υποβληθεί ακόμα')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Υποβολή' })).toBeNull();
  });

  it('shows who submitted and when', async () => {
    setup({ todayClosing: vi.fn(() => ok(snap({ lastSubmit: { closingId: 'x', staffName: 'ΜΑΡΙΑ', at: '2026-11-07T20:30:00Z' } }))) });
    expect(await screen.findByText(/^Υποβλήθηκε \d\d:\d\d · ΜΑΡΙΑ$/)).toBeTruthy();
  });

  it('an owner edit on a live channel calls setTodayField with a null base version', async () => {
    const { api, channels } = setup();
    await loaded();
    act(() => channels[0]!.emitStatus('live'));
    // The live status triggers a resync; wait for it to be asked and answered.
    await waitFor(() => expect(api.todayClosing).toHaveBeenCalledTimes(2));
    await act(async () => {
      await Promise.resolve();
    });
    type('500');
    await waitFor(() => expect(api.setTodayField).toHaveBeenCalledWith(SHOP, '2026-11-07', 1, 'd:10000', { text: '500', mode: 'amount' }, null));
  });

  it('an edit while connecting is held back, then sent with base version 0 once live', async () => {
    const { api, channels } = setup();
    await loaded();
    type('500');
    expect(api.setTodayField).not.toHaveBeenCalled();
    act(() => channels[0]!.emitStatus('live'));
    await waitFor(() => expect(api.setTodayField).toHaveBeenCalledWith(SHOP, '2026-11-07', 1, 'd:10000', { text: '500', mode: 'amount' }, 0));
  });

  it('a broadcast updates the view', async () => {
    const { channels } = setup();
    await loaded();
    act(() => channels[0]!.emitField(FIELD));
    await waitFor(() => expect(box('100€').value).toBe('300'));
  });

  it('joins as «Ιδιοκτήτης» and closes its channel on unmount', async () => {
    const { api, channels, unmount } = setup();
    await loaded();
    expect(api.live).toHaveBeenCalledWith(SHOP, { name: 'Ιδιοκτήτης' }, expect.anything());
    unmount();
    expect(channels[0]!.close).toHaveBeenCalled();
  });

  it('names the presence with me.name and sends only the queue of me.id', async () => {
    const store = memoryStore();
    const edit = (author: string) => ({ author, key: 'd:10000' as const, value: { text: '7', mode: 'amount' as const }, businessDate: '2026-11-07', closingNo: 1, baseVersion: null, queuedOffline: false, seq: 1 });
    savePending(store, SHOP, 'office:u2', [edit('office:u2')]);
    const channels: FakeLive[] = [];
    const api = fakeApi({
      todayClosing: vi.fn(() => ok(snap())),
      live: vi.fn((_s: string, _m: { name: string }, h: LiveHandlers) => { const l = fakeLive(h); channels.push(l); return l; }),
    });
    render(<TodayScreen api={api} shopId={SHOP} store={store} now={() => new Date(2026, 10, 7, 22, 0)} me={{ name: 'Νίκος', id: 'office:u1' }} />);
    await loaded();
    act(() => channels[0]!.emitStatus('live'));
    await waitFor(() => expect(api.todayClosing).toHaveBeenCalledTimes(2));
    await act(async () => { await Promise.resolve(); });
    expect(api.live).toHaveBeenCalledWith(SHOP, { name: 'Νίκος' }, expect.anything());
    expect(api.setTodayField).not.toHaveBeenCalled();
  });

  it('sends exactly the stored items of me.id (office:u1), never another office person\'s', async () => {
    const store = memoryStore();
    const item = (author: string, text: string, key: 'd:10000' | 'd:5000') => ({ author, key, value: { text, mode: 'amount' as const }, businessDate: '2026-11-07', closingNo: 1, baseVersion: null, queuedOffline: false, seq: 1 });
    savePending(store, SHOP, 'office:u1', [item('office:u1', '11', 'd:10000')]);
    savePending(store, SHOP, 'office:u2', [item('office:u2', '22', 'd:5000')]);
    const channels: FakeLive[] = [];
    const api = fakeApi({
      todayClosing: vi.fn(() => ok(snap())),
      live: vi.fn((_s: string, _m: { name: string }, h: LiveHandlers) => { const l = fakeLive(h); channels.push(l); return l; }),
    });
    render(<TodayScreen api={api} shopId={SHOP} store={store} now={() => new Date(2026, 10, 7, 22, 0)} me={{ name: 'Νίκος', id: 'office:u1' }} />);
    await loaded();
    act(() => channels[0]!.emitStatus('live'));
    await waitFor(() => expect(api.setTodayField).toHaveBeenCalledTimes(1));
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    expect(api.setTodayField).toHaveBeenCalledTimes(1);
    expect(vi.mocked(api.setTodayField).mock.calls[0]!.slice(0, 5)).toEqual([SHOP, '2026-11-07', 1, 'd:10000', { text: '11', mode: 'amount' }]);
  });

  it('remembers the entry mode per shop on this device', async () => {
    const { store } = setup();
    await loaded();
    fireEvent.click(screen.getByRole('button', { name: '# Κομμάτια' }));
    expect(loadEntryMode(store, SHOP)).toBe('count');
  });

  it('M1: an owner write refused as wrong_day is dropped with the day-change notice and resyncs', async () => {
    const { api, channels } = setup({ setTodayField: vi.fn(() => fail<{ version: number; revision: number }>({ code: 'wrong_day' })) });
    await loaded();
    act(() => channels[0]!.emitStatus('live'));
    await waitFor(() => expect(api.todayClosing).toHaveBeenCalledTimes(2));
    await act(async () => { await Promise.resolve(); });
    type('500');
    await waitFor(() => expect(api.setTodayField).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe(WRONG_DAY_NOTICE));
    await waitFor(() => expect(api.todayClosing).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(box('100€').value).toBe(''));
    expect(screen.queryByRole('alert')).toBeNull(); // not fatal
  });

  describe('L87: the screen is dated and never shows another day\'s cached closing', () => {
    const cachedOtherDay = () => {
      const store = memoryStore();
      const fields = { 'c:wolt': { key: 'c:wolt', value: { text: '55' }, version: 1, updatedByName: 'ΜΑΡΙΑ', updatedAt: '' } };
      saveSnapshot(store, SHOP, snap({ businessDate: '2026-11-06', fields }));
      return store;
    };

    it('shows the business date of the closing', async () => {
      setup();
      expect(await screen.findByText('Σαβ 07/11')).toBeTruthy();
    });

    it("another day's cached closing is not shown before today's load", async () => {
      let release: () => void = () => {};
      const pending = new Promise<Awaited<ReturnType<typeof ok<Snapshot>>>>((res) => { release = () => res({ ok: true, data: snap() }); });
      setup({ todayClosing: vi.fn(() => pending) }, cachedOtherDay());
      expect(await screen.findByText('Φόρτωση…')).toBeTruthy();
      expect(screen.queryByDisplayValue('55')).toBeNull();
      expect(screen.queryByText('Παρ 06/11')).toBeNull();
      await act(async () => { release(); });
      expect(await screen.findByText('Σαβ 07/11')).toBeTruthy();
      expect(screen.queryByDisplayValue('55')).toBeNull();
    });

    it('offline with only a cached closing shows the offline text, no boxes', async () => {
      setup({ todayClosing: vi.fn(() => fail<Snapshot>({ code: 'network' })) }, cachedOtherDay());
      expect(await screen.findByText('Το ταμείο θα φορτώσει μόλις υπάρξει σύνδεση.')).toBeTruthy();
      expect(screen.queryByDisplayValue('55')).toBeNull();
    });

    it('after wrong_day the reloaded day is shown with its date', async () => {
      const todayClosing = vi.fn()
        .mockImplementationOnce(() => ok(snap()))
        .mockImplementationOnce(() => ok(snap()))
        .mockImplementation(() => ok(snap({ id: 'oc-2', businessDate: '2026-11-08' })));
      const { api, channels } = setup({ todayClosing, setTodayField: vi.fn(() => fail<{ version: number; revision: number }>({ code: 'wrong_day' })) });
      await loaded();
      act(() => channels[0]!.emitStatus('live'));
      await waitFor(() => expect(api.todayClosing).toHaveBeenCalledTimes(2));
      await act(async () => { await Promise.resolve(); });
      type('500');
      expect(await screen.findByText('Κυρ 08/11')).toBeTruthy();
    });
  });

  it('M5: the owner can open the Φάκελος breakdown, computed by planEnvelope like the register', async () => {
    const fields = { 'd:10000': { key: 'd:10000', value: { text: '1500', mode: 'amount' }, version: 1, updatedByName: 'ΜΑΡΙΑ', updatedAt: '' } };
    const s = snap({ fields });
    setup({ todayClosing: vi.fn(() => ok(s)) });
    await loaded();
    const expected = deriveClosing(juiceBarPreset, draftFromFields(s, [])).envelope;
    expect(expected.targetCents).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Φάκελος' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain(formatEuro(expected.targetCents));
    expect(dialog.textContent).toContain(`× ${expected.put['10000']}`);
    expect(screen.queryByRole('button', { name: 'Υποβολή' })).toBeNull();
  });

  it('the owner fills ΚΕΡΜΑΤΑ from the calculator', async () => {
    setup();
    await loaded();
    fireEvent.click(screen.getByRole('button', { name: 'Άθροισμα για ΚΕΡΜΑΤΑ' }));
    fireEvent.change(box('Ποσό 1'), { target: { value: '100' } });
    fireEvent.change(box('Ποσό 2'), { target: { value: '50' } });
    fireEvent.click(screen.getByRole('button', { name: 'Καταχώρηση' }));
    expect(box('ΚΕΡΜΑΤΑ').value).toBe('150');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  describe('«Άλλαξε μετά την υποβολή»', () => {
    const submitted = (revision: number, submittedAt: number | undefined, over: Partial<Snapshot> = {}) =>
      snap({ ...over, revision, lastSubmit: { closingId: 'v2', staffName: 'ΜΑΡΙΑ', at: '2026-11-07T20:30:00Z', ...(submittedAt === undefined ? {} : { revision: submittedAt }) } });
    const goLive = async (channels: FakeLive[], api: ReturnType<typeof setup>['api']) => {
      act(() => channels[0]!.emitStatus('live'));
      await waitFor(() => expect(api.todayClosing).toHaveBeenCalledTimes(2));
      await act(async () => { await Promise.resolve(); });
    };

    it('is not shown when nothing changed since the submit, or for an old submit without a revision', async () => {
      setup({ todayClosing: vi.fn(() => ok(submitted(3, 3))) });
      await loaded();
      expect(screen.queryByText(CHANGED_SINCE_SUBMIT)).toBeNull();
      cleanup();
      setup({ todayClosing: vi.fn(() => ok(submitted(5, undefined))) });
      await loaded();
      expect(screen.queryByText(CHANGED_SINCE_SUBMIT)).toBeNull();
    });

    it('shows «2ο κλείσιμο από 3» for plan 3 closing 2, and nothing for a plan of 1', async () => {
      setup({ todayClosing: vi.fn(() => ok(submitted(4, 3, { closingNo: 2, closingsPlanned: 3 }))) });
      await loaded();
      expect(screen.getByText('2ο κλείσιμο από 3')).toBeTruthy();
      cleanup();
      setup({ todayClosing: vi.fn(() => ok(submitted(4, 3))) });
      await loaded();
      expect(screen.queryByText(/κλείσιμο από/)).toBeNull();
    });

    it('«Καταχώρηση αλλαγών» sends the live closing number', async () => {
      const saveClosing = vi.fn((_s: string, _a: unknown) => ok({ closingId: 'v3', repeat: false }));
      const { api, channels } = setup({ todayClosing: vi.fn(() => ok(submitted(4, 3, { closingNo: 2, closingsPlanned: 3 }))), saveClosing });
      await loaded();
      await goLive(channels, api);
      fireEvent.click(screen.getByRole('button', { name: 'Καταχώρηση αλλαγών' }));
      await waitFor(() => expect(saveClosing).toHaveBeenCalled());
      expect(saveClosing.mock.calls[0]![1]).toEqual(expect.objectContaining({ closingNo: 2 }));
    });

    it('a closing_started event loads and shows the next closing', async () => {
      let n = 2;
      const todayClosing = vi.fn(() => ok(snap({ closingNo: n, closingsPlanned: 3 })));
      const { channels } = setup({ todayClosing });
      await loaded();
      expect(screen.getByText('2ο κλείσιμο από 3')).toBeTruthy();
      n = 3;
      act(() => channels[0]!.emitClosingStarted({ businessDate: '2026-11-07', closingNo: 3 }));
      expect(await screen.findByText('3ο κλείσιμο από 3')).toBeTruthy();
    });

    it('«Καταχώρηση αλλαγών» saves the live numbers with the live revision, guarded on the last submit', async () => {
      const saveClosing = vi.fn(() => ok({ closingId: 'v3', repeat: false }));
      const { api, channels } = setup({ todayClosing: vi.fn(() => ok(submitted(4, 3))), saveClosing });
      await loaded();
      expect(screen.getByText(CHANGED_SINCE_SUBMIT)).toBeTruthy();
      const save = screen.getByRole('button', { name: 'Καταχώρηση αλλαγών' }) as HTMLButtonElement;
      expect(save.disabled).toBe(true); // still connecting
      await goLive(channels, api);
      fireEvent.click(save);
      await waitFor(() => expect(saveClosing).toHaveBeenCalledWith(SHOP, {
        businessDate: '2026-11-07', configId: 'c1', inputs: expect.objectContaining({ schema: 2 }), expectedCurrentId: 'v2', key: 'id-1', revision: 4, closingNo: 1,
      }));
      expect(await screen.findByText('Οι αλλαγές καταχωρήθηκαν')).toBeTruthy();
    });

    it('after closing_changed the next save is guarded on the remembered version (no newer submit)', async () => {
      const saveClosing = vi.fn((_shop: string, _save: unknown) => fail<{ closingId: string; repeat: boolean }>({ code: 'closing_changed', currentId: 'v2b' }));
      const { api, channels } = setup({ todayClosing: vi.fn(() => ok(submitted(4, 3))), saveClosing });
      await loaded();
      await goLive(channels, api);
      fireEvent.click(screen.getByRole('button', { name: 'Καταχώρηση αλλαγών' }));
      await waitFor(() => expect(saveClosing).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(api.todayClosing).toHaveBeenCalledTimes(3));
      await act(async () => { await Promise.resolve(); });
      fireEvent.click(screen.getByRole('button', { name: 'Καταχώρηση αλλαγών' }));
      await waitFor(() => expect(saveClosing).toHaveBeenCalledTimes(2));
      expect(saveClosing.mock.calls[1]![1]).toEqual(expect.objectContaining({ expectedCurrentId: 'v2b' }));
    });

    it('L89: after closing_changed, a newer submit replaces the remembered version', async () => {
      const saveClosing = vi.fn((_shop: string, _save: unknown) => fail<{ closingId: string; repeat: boolean }>({ code: 'closing_changed', currentId: 'v2b' }));
      const { api, channels } = setup({ todayClosing: vi.fn(() => ok(submitted(4, 3))), saveClosing });
      await loaded();
      await goLive(channels, api);
      fireEvent.click(screen.getByRole('button', { name: 'Καταχώρηση αλλαγών' }));
      await waitFor(() => expect(saveClosing).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(api.todayClosing).toHaveBeenCalledTimes(3));
      // A newer submit arrives on the channel (revision 1 < snapshot revision 4, so the card stays).
      act(() => channels[0]!.emitSubmitted({ closingId: 'v3', staffName: 'ΜΑΡΙΑ', at: '2026-11-07T20:40:00Z', revision: 1 } as Parameters<FakeLive['emitSubmitted']>[0]));
      await act(async () => { await Promise.resolve(); });
      fireEvent.click(screen.getByRole('button', { name: 'Καταχώρηση αλλαγών' }));
      await waitFor(() => expect(saveClosing).toHaveBeenCalledTimes(2));
      expect(saveClosing.mock.calls[1]![1]).toEqual(expect.objectContaining({ expectedCurrentId: 'v3' }));
    });

    it('F3: a failed save on closing 2, then closing 3 is live with identical inputs: the next save mints a new key for closing 3', async () => {
      let no = 2;
      let k = 0;
      const saveClosing = vi.fn((_shop: string, _save: unknown) => fail<{ closingId: string; repeat: boolean }>({ code: 'network' }));
      const todayClosing = vi.fn(() => ok(submitted(4, 3, { closingNo: no, closingsPlanned: 3 })));
      const { api, channels } = setup({ todayClosing, saveClosing }, memoryStore(), () => `key-${++k}`);
      await loaded();
      await goLive(channels, api);
      fireEvent.click(screen.getByRole('button', { name: 'Καταχώρηση αλλαγών' }));
      await waitFor(() => expect(saveClosing).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(api.todayClosing).toHaveBeenCalledTimes(3));
      no = 3;
      act(() => channels[0]!.emitClosingStarted({ businessDate: '2026-11-07', closingNo: 3 }));
      expect(await screen.findByText('3ο κλείσιμο από 3')).toBeTruthy();
      await act(async () => { await Promise.resolve(); });
      fireEvent.click(screen.getByRole('button', { name: 'Καταχώρηση αλλαγών' }));
      await waitFor(() => expect(saveClosing).toHaveBeenCalledTimes(2));
      const first = saveClosing.mock.calls[0]![1] as { key: string; closingNo: number };
      const second = saveClosing.mock.calls[1]![1] as { key: string; closingNo: number };
      expect(first.closingNo).toBe(2);
      expect(second.closingNo).toBe(3);
      expect(second.key).not.toBe(first.key);
    });

    it('F3: a remembered version learned on closing 2 is not used for closing 3', async () => {
      let no = 2;
      const saveClosing = vi.fn((_shop: string, _save: unknown) => fail<{ closingId: string; repeat: boolean }>({ code: 'closing_changed', currentId: 'v2b' }));
      const todayClosing = vi.fn(() => ok(submitted(4, 3, { closingNo: no, closingsPlanned: 3 })));
      const { api, channels } = setup({ todayClosing, saveClosing });
      await loaded();
      await goLive(channels, api);
      fireEvent.click(screen.getByRole('button', { name: 'Καταχώρηση αλλαγών' }));
      await waitFor(() => expect(saveClosing).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(api.todayClosing).toHaveBeenCalledTimes(3));
      no = 3;
      act(() => channels[0]!.emitClosingStarted({ businessDate: '2026-11-07', closingNo: 3 }));
      expect(await screen.findByText('3ο κλείσιμο από 3')).toBeTruthy();
      await act(async () => { await Promise.resolve(); });
      fireEvent.click(screen.getByRole('button', { name: 'Καταχώρηση αλλαγών' }));
      await waitFor(() => expect(saveClosing).toHaveBeenCalledTimes(2));
      expect(saveClosing.mock.calls[1]![1]).toEqual(expect.objectContaining({ closingNo: 3, expectedCurrentId: 'v2' }));
    });

    it('draft_changed shows its message and resyncs', async () => {
      const saveClosing = vi.fn(() => fail<{ closingId: string; repeat: boolean }>({ code: 'draft_changed' }));
      const { api, channels } = setup({ todayClosing: vi.fn(() => ok(submitted(4, 3))), saveClosing });
      await loaded();
      await goLive(channels, api);
      fireEvent.click(screen.getByRole('button', { name: 'Καταχώρηση αλλαγών' }));
      expect((await screen.findByRole('alert')).textContent).toBe(ownerErrorMessage({ code: 'draft_changed' }));
      await waitFor(() => expect(api.todayClosing).toHaveBeenCalledTimes(3));
    });

    it('a save error does not come back after a newer submit covered the changes', async () => {
      const saveClosing = vi.fn(() => fail<{ closingId: string; repeat: boolean }>({ code: 'network' }));
      let now = submitted(4, 3);
      const { api, channels } = setup({ todayClosing: vi.fn(() => ok(now)), saveClosing });
      await loaded();
      await goLive(channels, api);
      fireEvent.click(screen.getByRole('button', { name: 'Καταχώρηση αλλαγών' }));
      await screen.findByRole('alert');
      now = submitted(4, 4);
      act(() => channels[0]!.emitSubmitted({ closingId: 'v3', staffName: 'ΜΑΡΙΑ', at: '2026-11-07T20:40:00Z', revision: 4 } as Parameters<FakeLive['emitSubmitted']>[0]));
      await waitFor(() => expect(screen.queryByRole('button', { name: 'Καταχώρηση αλλαγών' })).toBeNull());
      act(() => channels[0]!.emitSubmitted({ closingId: 'v4', staffName: 'ΜΑΡΙΑ', at: '2026-11-07T20:41:00Z', revision: 3 } as Parameters<FakeLive['emitSubmitted']>[0]));
      await screen.findByRole('button', { name: 'Καταχώρηση αλλαγών' });
      expect(screen.queryByRole('alert')).toBeNull();
    });
  });

  it('not_owner shows its message with a retry', async () => {
    setup({ todayClosing: vi.fn(() => fail<Snapshot>({ code: 'not_owner' })) });
    expect((await screen.findByRole('alert')).textContent).toContain(ownerErrorMessage({ code: 'not_owner' }));
    expect(screen.getByRole('button', { name: 'Δοκίμασε ξανά' })).toBeTruthy();
  });
});

describe('ShopLayout today tab', () => {
  it('has «Σήμερα» as the first tab', async () => {
    render(<ShopLayout api={fakeApi({ listShops: vi.fn(() => ok([{ id: SHOP, name: 'JJ', role: 'owner' as const, myName: 'Ιδιοκτήτης' }])) })} shopId={SHOP} tab="today" navigate={vi.fn()} store={memoryStore()} now={() => new Date()} email="o@t.gr" userId="u1" onSignOut={vi.fn()} onExit={vi.fn()} />);
    const nav = await screen.findByRole('navigation', { name: 'Ενότητες καταστήματος' });
    const tabs = nav.querySelectorAll('button');
    expect(tabs[0]!.textContent).toBe('Σήμερα');
    expect(tabs[0]!.getAttribute('aria-current')).toBe('page');
  });
});
