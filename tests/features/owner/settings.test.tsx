// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { newShopConfig, type ShopConfig } from '../../../src/core/config';
import { juiceBarPreset } from '../../../src/core/presets';
import { loadSnapshot, saveSnapshot } from '../../../src/data/local/openClosing';
import { loadOwnerDraft, saveOwnerDraft } from '../../../src/data/local/ownerDrafts';
import { memoryStore, type KeyValueStore } from '../../../src/data/local/storage';
import type { OwnerApi } from '../../../src/data/remote/ownerApi';
import { SettingsScreen } from '../../../src/features/owner/settings/SettingsScreen';
import { fail, fakeApi, ok } from './fakeApi';

afterEach(cleanup);
const SHOP = '11111111-1111-4111-8111-111111111111';
const NOW = () => new Date(2026, 8, 29, 12, 0);
const jj = (): ShopConfig => structuredClone(juiceBarPreset) as ShopConfig;
const serverAt = (version: number, config: unknown = jj()) => vi.fn(() => ok({ id: `c${version}`, version, config }));
const publishButton = () => screen.getByRole('button', { name: 'Δημοσίευση' }) as HTMLButtonElement;

function start(api: OwnerApi, store: KeyValueStore = memoryStore(), navigate = vi.fn()) {
  render(<SettingsScreen api={api} shopId={SHOP} shopName="Δοκιμαστικό" navigate={navigate} store={store} now={NOW} />);
  return store;
}

describe('DangerZoneCard (shop deletion)', () => {
  const deleteButton = () => screen.getByRole('button', { name: 'Διαγραφή καταστήματος' }) as HTMLButtonElement;
  const confirm = (v: string) => fireEvent.change(screen.getByLabelText('Όνομα καταστήματος για επιβεβαίωση'), { target: { value: v } });

  it('enables shop deletion only when the typed name matches', async () => {
    const navigate = vi.fn();
    const api = fakeApi({ latestConfig: serverAt(3) });
    const store = memoryStore();
    saveSnapshot(store, SHOP, { id: 'oc', businessDate: '2026-09-29', configId: 'c3', config: {}, revision: 0, closingNo: 1, closingsPlanned: 1, cashMode: 'separate' as const, lastSubmit: null, fields: {} });
    saveOwnerDraft(store, SHOP, { config: jj(), baseVersion: 3, savedAt: 0 });
    start(api, store, navigate);
    await screen.findByText(/Έκδοση 3/);
    expect(deleteButton().disabled).toBe(true);
    confirm('δοκιμαστικό');
    expect(deleteButton().disabled).toBe(true);
    confirm('  Δοκιμαστικό ');
    expect(deleteButton().disabled).toBe(false);
    fireEvent.click(deleteButton());
    await waitFor(() => expect(navigate).toHaveBeenCalledWith({ name: 'shops' }));
    expect(api.deleteShop).toHaveBeenCalledTimes(1);
    expect(api.deleteShop).toHaveBeenCalledWith(SHOP, 'Δοκιμαστικό');
    expect(loadSnapshot(store, SHOP)).toBeNull();
    expect(loadOwnerDraft(store, SHOP)).toBeNull();
  });

  it('shows the server message when the name no longer matches', async () => {
    const navigate = vi.fn();
    start(fakeApi({ latestConfig: serverAt(3), deleteShop: vi.fn(() => fail<void>({ code: 'confirm_mismatch' })) }), memoryStore(), navigate);
    await screen.findByText(/Έκδοση 3/);
    confirm('Δοκιμαστικό');
    fireEvent.click(deleteButton());
    expect(await screen.findByText('Το όνομα δεν ταιριάζει. Γράψε το ακριβώς όπως φαίνεται.')).toBeTruthy();
    expect(navigate).not.toHaveBeenCalled();
  });
});

describe('SettingsScreen', () => {
  it('loads the latest version; nothing to publish until something changes', async () => {
    start(fakeApi({ latestConfig: serverAt(3) }));
    expect(await screen.findByText(/Έκδοση 3/)).toBeTruthy();
    expect(publishButton().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Αρχικό ταμείο (€)'), { target: { value: '500' } });
    expect(publishButton().disabled).toBe(false);
  });

  it('publishes with the base version and clears the local draft', async () => {
    const api = fakeApi({ latestConfig: serverAt(3), publishConfig: vi.fn(() => ok(4)) });
    const store = start(api);
    await screen.findByText(/Έκδοση 3/);
    fireEvent.change(screen.getByLabelText('Αρχικό ταμείο (€)'), { target: { value: '500' } });
    expect(loadOwnerDraft(store, SHOP)?.config.floatCents).toBe(50000);
    fireEvent.click(publishButton());
    expect(await screen.findByText(/Δημοσιεύτηκε η έκδοση 4/)).toBeTruthy();
    const [, version, config] = (api.publishConfig as ReturnType<typeof vi.fn>).mock.calls[0] as [string, number, ShopConfig];
    expect(version).toBe(3);
    expect(config.floatCents).toBe(50000);
    expect(loadOwnerDraft(store, SHOP)).toBeNull();
  });

  it('blocks publishing while the config is invalid and says where', async () => {
    start(fakeApi({ latestConfig: serverAt(1) }));
    await screen.findByText(/Έκδοση 1/);
    fireEvent.change(screen.getByLabelText('Όνομα καναλιού WOLT'), { target: { value: '' } });
    expect(publishButton().disabled).toBe(true);
    expect(screen.getByRole('region', { name: 'Κανάλια' }).textContent).toContain('χρειάζεται όνομα');
  });

  it('refuses to delete a channel a total uses', async () => {
    const config = jj();
    config.totals.push({ id: 't_1', label: 'ΜΟΝΟ WOLT', terms: [{ sign: 1, ref: { kind: 'channel', id: 'wolt' } }], showInSummary: true, showInShare: true });
    start(fakeApi({ latestConfig: serverAt(1, config) }));
    await screen.findByText(/Έκδοση 1/);
    fireEvent.click(screen.getByRole('button', { name: 'Αφαίρεση WOLT' }));
    expect(screen.getByText(/χρησιμοποιείται στο ΜΟΝΟ WOLT/)).toBeTruthy();
    expect(screen.getByLabelText('Όνομα καναλιού WOLT')).toBeTruthy();
  });

  it('conflict → «Φόρτωση νέας» discards the draft and shows the new version', async () => {
    const latestConfig = vi.fn().mockReturnValueOnce(ok({ id: 'c3', version: 3, config: jj() })).mockReturnValue(ok({ id: 'c5', version: 5, config: jj() }));
    const api = fakeApi({ latestConfig, publishConfig: vi.fn(() => fail<number>({ code: 'version_conflict', currentVersion: 5 })) });
    const store = start(api);
    await screen.findByText(/Έκδοση 3/);
    fireEvent.change(screen.getByLabelText('Αρχικό ταμείο (€)'), { target: { value: '500' } });
    fireEvent.click(publishButton());
    expect(await screen.findByRole('dialog', { name: 'Οι ρυθμίσεις άλλαξαν' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Φόρτωση νέας' }));
    expect(await screen.findByText(/Έκδοση 5/)).toBeTruthy();
    expect(loadOwnerDraft(store, SHOP)).toBeNull();
    expect((screen.getByLabelText('Αρχικό ταμείο (€)') as HTMLInputElement).value).toBe('1000');
    expect((api.publishConfig as ReturnType<typeof vi.fn>).mock.calls.length).toBe(1);
  });

  it('conflict → «Δημοσίευση πάνω της» republishes on the current version', async () => {
    const publishConfig = vi.fn().mockReturnValueOnce(fail({ code: 'version_conflict', currentVersion: 5 })).mockReturnValue(ok(6));
    start(fakeApi({ latestConfig: serverAt(3), publishConfig }));
    await screen.findByText(/Έκδοση 3/);
    fireEvent.change(screen.getByLabelText('Αρχικό ταμείο (€)'), { target: { value: '500' } });
    fireEvent.click(publishButton());
    fireEvent.click(await screen.findByRole('button', { name: 'Δημοσίευση πάνω της' }));
    expect(await screen.findByText(/Δημοσιεύτηκε η έκδοση 6/)).toBeTruthy();
    expect(publishConfig.mock.calls[1]?.[1]).toBe(5);
  });

  it('session expired keeps draft: the error is shown and the edit is still stored', async () => {
    const api = fakeApi({ latestConfig: serverAt(3), publishConfig: vi.fn(() => fail<number>({ code: 'session_expired' })) });
    const store = start(api);
    await screen.findByText(/Έκδοση 3/);
    fireEvent.change(screen.getByLabelText('Αρχικό ταμείο (€)'), { target: { value: '500' } });
    fireEvent.click(publishButton());
    expect((await screen.findByRole('alert')).textContent).toContain('Η σύνδεση έληξε');
    expect(loadOwnerDraft(store, SHOP)?.config.floatCents).toBe(50000);
  });

  it('continues a same-version draft silently; offers an older-version draft', async () => {
    const store = memoryStore();
    saveOwnerDraft(store, SHOP, { config: { ...jj(), floatCents: 777 }, baseVersion: 3, savedAt: 1 });
    start(fakeApi({ latestConfig: serverAt(3) }), store);
    await screen.findByText(/Έκδοση 3/);
    expect((screen.getByLabelText('Αρχικό ταμείο (€)') as HTMLInputElement).value).toBe('7.77');
    cleanup();

    const older = memoryStore();
    saveOwnerDraft(older, SHOP, { config: { ...jj(), floatCents: 777 }, baseVersion: 2, savedAt: 1 });
    start(fakeApi({ latestConfig: serverAt(3) }), older);
    expect(await screen.findByText(/πρόχειρο από την έκδοση 2/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Απόρριψη' }));
    expect((screen.getByLabelText('Αρχικό ταμείο (€)') as HTMLInputElement).value).toBe('1000');
    expect(loadOwnerDraft(older, SHOP)).toBeNull();
  });

  it('hides the editable sections while an older-version draft is offered; continuing keeps the edits', async () => {
    const older = memoryStore();
    saveOwnerDraft(older, SHOP, { config: { ...jj(), floatCents: 777 }, baseVersion: 2, savedAt: 1 });
    start(fakeApi({ latestConfig: serverAt(3) }), older);
    expect(await screen.findByText(/πρόχειρο από την έκδοση 2/)).toBeTruthy();
    expect(screen.queryByLabelText('Αρχικό ταμείο (€)')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Δημοσίευση' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Συνέχεια πρόχειρου' }));
    const field = (await screen.findByLabelText('Αρχικό ταμείο (€)')) as HTMLInputElement;
    expect(field.value).toBe('7.77');
    expect(loadOwnerDraft(older, SHOP)?.config.floatCents).toBe(777);
  });

  it('opens a server config that fails validation, and starts blank from a broken one', async () => {
    start(fakeApi({ latestConfig: serverAt(2, { ...jj(), envelopeTotalId: 'gone' }) }));
    await screen.findByText(/Έκδοση 2/);
    expect(screen.getByText(/Διάλεξε ποιο σύνολο γεμίζει ο Φάκελος/)).toBeTruthy();
    cleanup();

    start(fakeApi({ latestConfig: serverAt(2, { schema: 1, junk: true }) }));
    expect(await screen.findByText(/δεν μπόρεσαν να διαβαστούν/)).toBeTruthy();
    expect((screen.getByLabelText('Αρχικό ταμείο (€)') as HTMLInputElement).value).toBe(String(newShopConfig().floatCents));
  });

  it('shows a load error with retry', async () => {
    const latestConfig = vi.fn().mockReturnValueOnce(fail({ code: 'network' })).mockReturnValue(ok({ id: 'c1', version: 1, config: jj() }));
    start(fakeApi({ latestConfig }));
    expect((await screen.findByRole('alert')).textContent).toContain('Δεν υπάρχει σύνδεση');
    fireEvent.click(screen.getByRole('button', { name: 'Ξανά' }));
    expect(await screen.findByText(/Έκδοση 1/)).toBeTruthy();
  });

  it('overwrite: when the conflict version is unknown and re-checking it also fails, the sheet closes so the error is visible', async () => {
    const latestConfig = vi.fn().mockReturnValueOnce(ok({ id: 'c3', version: 3, config: jj() })).mockReturnValue(fail({ code: 'network' }));
    const publishConfig = vi.fn(() => fail<number>({ code: 'version_conflict', currentVersion: null }));
    start(fakeApi({ latestConfig, publishConfig }));
    await screen.findByText(/Έκδοση 3/);
    fireEvent.change(screen.getByLabelText('Αρχικό ταμείο (€)'), { target: { value: '500' } });
    fireEvent.click(publishButton());
    fireEvent.click(await screen.findByRole('button', { name: 'Δημοσίευση πάνω της' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Δεν βρέθηκε η τρέχουσα έκδοση');
    expect(screen.queryByRole('dialog', { name: 'Οι ρυθμίσεις άλλαξαν' })).toBeNull();
  });

  it('clearing a tare weight field then typing a digit does not snap back and dispatches the new value', async () => {
    const store = start(fakeApi({ latestConfig: serverAt(3) }));
    await screen.findByText(/Έκδοση 3/);
    const field = screen.getByLabelText('Γραμμάρια 1') as HTMLInputElement;
    fireEvent.change(field, { target: { value: '' } });
    expect(field.value).toBe('');
    fireEvent.change(field, { target: { value: '5' } });
    expect(field.value).toBe('5');
    expect(loadOwnerDraft(store, SHOP)?.config.tareItems[0]?.tareGrams).toBe(5);
  });

  it('tare rows resync their weight after removing an earlier row (no stale text left behind)', async () => {
    const config = jj();
    config.tareItems = [
      { name: 'Α', tareGrams: 100 },
      { name: 'Β', tareGrams: 250 },
    ];
    const store = start(fakeApi({ latestConfig: serverAt(1, config) }));
    await screen.findByText(/Έκδοση 1/);
    expect((screen.getByLabelText('Γραμμάρια 1') as HTMLInputElement).value).toBe('100');
    expect((screen.getByLabelText('Γραμμάρια 2') as HTMLInputElement).value).toBe('250');

    fireEvent.click(screen.getByRole('button', { name: 'Αφαίρεση προϊόντος 1' }));

    // The remaining row is item Β (250g), not the removed item Α's stale text.
    expect((screen.getByLabelText('Προϊόν αποβάρας 1') as HTMLInputElement).value).toBe('Β');
    expect((screen.getByLabelText('Γραμμάρια 1') as HTMLInputElement).value).toBe('250');
    expect(screen.queryByLabelText('Γραμμάρια 2')).toBeNull();

    fireEvent.change(screen.getByLabelText('Γραμμάρια 1'), { target: { value: '99' } });
    expect(loadOwnerDraft(store, SHOP)?.config.tareItems).toEqual([{ name: 'Β', tareGrams: 99 }]);
  });

  describe('text that is not a value blocks publishing', () => {
    const float = () => screen.getByLabelText('Αρχικό ταμείο (€)') as HTMLInputElement;
    const typeFloat = (v: string) => fireEvent.change(float(), { target: { value: v } });

    it('a float typed with a thousands dot is never published nor kept as its typed prefix', async () => {
      const store = start(fakeApi({ latestConfig: serverAt(3) }));
      await screen.findByText(/Έκδοση 3/);
      for (const v of ['2', '2.', '2.0', '2.00', '2.000']) typeFloat(v);
      expect(float().value).toBe('2.000');
      expect(screen.getByText(/χωρίς τελεία στις χιλιάδες/)).toBeTruthy();
      expect(publishButton().disabled).toBe(true);
      expect(screen.getByText('Διόρθωσε τα λάθη για να δημοσιεύσεις.')).toBeTruthy();
      expect(loadOwnerDraft(store, SHOP)).toBeNull(); // back to the server's 1000 €: a reload shows no «2 €»
      typeFloat('2000');
      expect(publishButton().disabled).toBe(false);
      expect(loadOwnerDraft(store, SHOP)?.config.floatCents).toBe(200000);
    });

    it('an invalid float returns to the last value left with a blur, other edits kept', async () => {
      const store = start(fakeApi({ latestConfig: serverAt(3) }));
      await screen.findByText(/Έκδοση 3/);
      typeFloat('500');
      fireEvent.blur(float());
      fireEvent.change(screen.getByLabelText('Όνομα καναλιού WOLT'), { target: { value: 'WOLT 2' } });
      for (const v of ['1', '1.5', '1.500']) typeFloat(v);
      const config = loadOwnerDraft(store, SHOP)?.config;
      expect(config?.floatCents).toBe(50000);
      expect(config?.channels.some((c) => c.label === 'WOLT 2')).toBe(true);
      expect(publishButton().disabled).toBe(true);
    });

    it('tare grams that are not a whole number block publishing; removing the row frees it', async () => {
      const store = start(fakeApi({ latestConfig: serverAt(3) }));
      await screen.findByText(/Έκδοση 3/);
      typeFloat('500');
      const grams = screen.getByLabelText('Γραμμάρια 5') as HTMLInputElement;
      for (const v of ['1e3', '1.', '1.5']) {
        fireEvent.change(grams, { target: { value: v } });
        expect(publishButton().disabled).toBe(true);
        expect(loadOwnerDraft(store, SHOP)?.config.tareItems[4]?.tareGrams).toBe(500);
      }
      fireEvent.click(screen.getByRole('button', { name: 'Αφαίρεση προϊόντος 5' }));
      expect(publishButton().disabled).toBe(false);
    });
  });

  it('«Αποβάρα» shows only for a config that already has products', async () => {
    start(fakeApi({ latestConfig: serverAt(1) }));
    await screen.findByText(/Έκδοση 1/);
    expect(screen.getByRole('region', { name: 'Αποβάρα' })).toBeTruthy();
    cleanup();
    start(fakeApi({ latestConfig: serverAt(1, { ...jj(), tareItems: [] }) }));
    await screen.findByText(/Έκδοση 1/);
    expect(screen.queryByRole('region', { name: 'Αποβάρα' })).toBeNull();
  });

  it('while a publish is in flight nothing can be edited, so no edit is lost when it lands', async () => {
    let settle: (r: Awaited<ReturnType<OwnerApi['publishConfig']>>) => void = () => {};
    const store = start(fakeApi({ latestConfig: serverAt(3), publishConfig: vi.fn(() => new Promise<Awaited<ReturnType<OwnerApi['publishConfig']>>>((res) => { settle = res; })) }));
    await screen.findByText(/Έκδοση 3/);
    fireEvent.change(screen.getByLabelText('Αρχικό ταμείο (€)'), { target: { value: '500' } });
    fireEvent.click(publishButton());
    const name = screen.getByLabelText('Όνομα καναλιού WOLT') as HTMLInputElement;
    expect(name.closest('fieldset[disabled]')).not.toBeNull();
    fireEvent.change(name, { target: { value: 'ΑΛΛΟ' } });
    expect(name.value).toBe('WOLT');
    expect(loadOwnerDraft(store, SHOP)?.config.channels.some((c) => c.label === 'ΑΛΛΟ')).toBe(false);
    settle({ ok: true, data: 4 });
    expect(await screen.findByText(/Δημοσιεύτηκε η έκδοση 4/)).toBeTruthy();
    expect(screen.getByLabelText('Όνομα καναλιού WOLT').closest('fieldset[disabled]')).toBeNull();
  });

  describe('the expense limit has no control: publishing sets the maximum', () => {
    const published = (api: OwnerApi) => vi.mocked(api.publishConfig).mock.calls[0]![2];

    it('an untouched config with 10 is not dirty; publishing another change sends 30 and is then clean', async () => {
      const api = fakeApi({ latestConfig: serverAt(3), publishConfig: vi.fn(() => ok(4)) });
      start(api);
      await screen.findByText(/Έκδοση 3/);
      expect(publishButton().disabled).toBe(true);
      expect(screen.queryByText(/μη δημοσιευμένες αλλαγές/)).toBeNull();
      fireEvent.change(screen.getByLabelText('Αρχικό ταμείο (€)'), { target: { value: '500' } });
      fireEvent.click(publishButton());
      await screen.findByText(/Δημοσιεύτηκε η έκδοση 4/);
      expect(published(api)).toEqual({ ...jj(), floatCents: 50000, maxExpenses: 30 });
      expect(publishButton().disabled).toBe(true);
      expect(screen.queryByText(/μη δημοσιευμένες αλλαγές/)).toBeNull();
    });

    it('a stored config whose limit is out of range is not stuck on an error without a control', async () => {
      const api = fakeApi({ latestConfig: serverAt(3, { ...jj(), maxExpenses: 99 }), publishConfig: vi.fn(() => ok(4)) });
      start(api);
      await screen.findByText(/Έκδοση 3/);
      fireEvent.change(screen.getByLabelText('Αρχικό ταμείο (€)'), { target: { value: '500' } });
      expect(publishButton().disabled).toBe(false);
      fireEvent.click(publishButton());
      await screen.findByText(/Δημοσιεύτηκε η έκδοση 4/);
      expect(published(api).maxExpenses).toBe(30);
    });
  });
});
