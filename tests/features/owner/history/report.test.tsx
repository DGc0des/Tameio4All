// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatMonthEl, monthEndIso, monthStartIso } from '../../../../src/app/dates';
import type { ShopConfig } from '../../../../src/core/config';
import type { ClosingInputs } from '../../../../src/core/formula';
import { juiceBarPreset } from '../../../../src/core/presets';
import type { Result } from '../../../../src/data/remote/ownerApi';
import { HistoryScreen } from '../../../../src/features/owner/history/HistoryScreen';
import { MonthSheet } from '../../../../src/features/owner/history/MonthSheet';
import { buildMonthReport, csvCents, csvText, daysCsv, expensesCsv, reportFileName } from '../../../../src/features/owner/history/report';
import type { HistoryClosing, HistoryDay, HistoryList } from '../../../../src/features/owner/history/types';
import { fail, fakeApi, ok } from '../fakeApi';

afterEach(cleanup);

const SHOP = '3f2c1a9e-5b7d-4c8e-9f10-112233445566';
const inputs = (hundreds: number, wolt: number, expenses: [string, number][] = []): ClosingInputs => ({
  schema: 2,
  counts: { '10000': hundreds },
  channelCents: { wolt },
  expenses: expenses.map(([description, cents], i) => ({ id: `x${i}`, description, cents, addedBy: { kind: 'owner' } })),
});
const closing = (closingNo: number, inp: unknown, configId = 'cfg1'): HistoryClosing => ({
  closingNo, status: 'submitted', versionCount: 1,
  current: { id: `v${closingNo}`, kind: 'staff', authorName: 'ΜΑΡΙΑ', createdAt: '2026-11-10T21:00:00Z', configId, inputs: inp, correctsId: null },
});
const day = (businessDate: string, closings: HistoryClosing[], over: Partial<HistoryDay> = {}): HistoryDay => ({
  businessDate, cashMode: 'separate', closingsPlanned: closings.length, closings, ...over,
});
const list = (days: HistoryDay[], configs: Record<string, unknown> = { cfg1: juiceBarPreset }): HistoryList => ({
  today: '2026-11-20', from: '2026-11-01', to: '2026-11-30', configs, days,
});
const total = (r: { totals: { id: string; cents: number }[] }, id: string) => r.totals.find((t) => t.id === id)?.cents;

describe('month dates', () => {
  it('finds the month edges across years and leap days', () => {
    expect(monthStartIso('2026-01-31', -1)).toBe('2025-12-01');
    expect(monthStartIso('2026-12-24', 1)).toBe('2027-01-01');
    expect(monthEndIso('2028-02-03')).toBe('2028-02-29');
    expect(monthEndIso('2026-12-24')).toBe('2026-12-31');
    expect(formatMonthEl('2026-05-01')).toBe('Μάιος 2026');
    expect(monthStartIso('nope')).toBe('nope');
  });
});

describe('buildMonthReport', () => {
  // The preset's float is 1000€. ΤΑΜΕΙΟ = counted + channels + expenses.
  it('adds the days up, oldest first, and lists the expenses in the same order', () => {
    const r = buildMonthReport(list([
      day('2026-11-10', [closing(1, inputs(20, 1000, [['Γάλα', 850]]))]),
      day('2026-11-09', [closing(1, inputs(15, 500, [['Πάγος', 300], ['Ψωμί', 200]]))]),
      day('2026-10-31', [closing(1, inputs(99, 0))]),
    ]), '2026-11-15');
    expect(r.days.map((d) => d.date)).toEqual(['2026-11-09', '2026-11-10']);
    expect(total(r, 'tameio')).toBe(200000 + 1000 + 850 + 150000 + 500 + 500);
    expect(r.expensesCents).toBe(1350);
    expect(r.channels.find((c) => c.id === 'wolt')?.cents).toBe(1500);
    expect(r.expenses.map((e) => e.description)).toEqual(['Πάγος', 'Ψωμί', 'Γάλα']);
    expect(r.counted).toBe(2);
  });

  it('separate closings add up; a running day counts only its last closing', () => {
    const two = [closing(1, inputs(12, 100, [['Γάλα', 100]])), closing(2, inputs(13, 300, [['Γάλα', 100], ['Πάγος', 50]]))];
    const separate = buildMonthReport(list([day('2026-11-10', two)]), '2026-11-01');
    expect(separate.channels.find((c) => c.id === 'wolt')?.cents).toBe(400);
    expect(separate.expenses).toHaveLength(3);
    expect(separate.expensesCents).toBe(250);
    const running = buildMonthReport(list([day('2026-11-10', two, { cashMode: 'running' })]), '2026-11-01');
    expect(running.channels.find((c) => c.id === 'wolt')?.cents).toBe(300);
    expect(running.expenses).toHaveLength(2);
    expect(running.expensesCents).toBe(150);
  });

  it('names the days whose numbers are missing or partial instead of hiding them', () => {
    const r = buildMonthReport(list([
      day('2026-11-20', [closing(1, inputs(11, 0))], { closingsPlanned: 2 }),
      day('2026-11-12', [closing(1, inputs(11, 0))], { closingsPlanned: 2 }),
      day('2026-11-11', [closing(1, { nope: true })]),
      day('2026-11-10', [{ closingNo: 1, status: 'unsubmitted', open: {} as never }]),
    ]), '2026-11-01');
    expect(r.days.map((d) => d.status)).toEqual(['unsubmitted', 'unreadable', 'missing', 'in_progress']);
    expect(r.problems).toEqual({ missing: 1, unsubmitted: 1, unreadable: 1 });
    expect(r.counted).toBe(2);
    expect(total(r, 'tameio')).toBe(220000);
  });

  it('a total renamed or added during the month keeps one column with its newest name', () => {
    const newer: ShopConfig = structuredClone(juiceBarPreset);
    newer.totals[0]!.label = 'ΤΖΙΡΟΣ';
    newer.totals.push({ id: 'extra', label: 'ΝΕΟ', terms: [{ sign: 1, ref: { kind: 'counted' } }], showInSummary: true, showInShare: false });
    const r = buildMonthReport(list([
      day('2026-11-09', [closing(1, inputs(10, 0))]),
      day('2026-11-10', [closing(1, inputs(10, 0), 'cfg2')]),
    ], { cfg1: juiceBarPreset, cfg2: newer }), '2026-11-01');
    expect(r.totals.filter((t) => t.id === 'tameio')).toEqual([{ id: 'tameio', label: 'ΤΖΙΡΟΣ', cents: 200000 }]);
    const csv = daysCsv(r).split('\r\n');
    const column = csv[0]!.split(';').indexOf('ΝΕΟ');
    expect(csv[1]!.split(';')[column]).toBe('');
    expect(csv[2]!.split(';')[column]).toBe('1000,00');
  });
});

describe('the expenses column', () => {
  const noExpensesTotal = (): ShopConfig => {
    const c: ShopConfig = structuredClone(juiceBarPreset);
    for (const t of c.totals) if (t.label === 'ΣΥΝΟΛΟ ΕΞΟΔΩΝ') t.showInSummary = false;
    return c;
  };
  const header = (r: ReturnType<typeof buildMonthReport>) => daysCsv(r).slice(1).split('\r\n')[0]!.split(';');
  const days = [day('2026-11-09', [closing(1, inputs(10, 0, [['Γάλα', 100]]))]), day('2026-11-10', [closing(1, inputs(10, 0, [['Γάλα', 200]]), 'cfg2')])];

  it('is left out when a shown total is the same number every day', () => {
    const r = buildMonthReport(list(days, { cfg1: juiceBarPreset, cfg2: juiceBarPreset }), '2026-11-01');
    expect(header(r)).toContain('ΣΥΝΟΛΟ ΕΞΟΔΩΝ');
    expect(header(r)).not.toContain('Έξοδα');
  });

  it('stays when the total was not shown for a part of the month, or not at all', () => {
    for (const configs of [{ cfg1: noExpensesTotal(), cfg2: juiceBarPreset }, { cfg1: noExpensesTotal(), cfg2: noExpensesTotal() }]) {
      const r = buildMonthReport(list(days, configs), '2026-11-01');
      const column = header(r).indexOf('Έξοδα');
      expect(column).toBeGreaterThan(0);
      expect(daysCsv(r).split('\r\n')[3]!.split(';')[column]).toBe('3,00');
    }
  });
});

describe('CSV', () => {
  it('writes amounts with a decimal comma', () => {
    expect([csvCents(0), csvCents(5), csvCents(185520), csvCents(-1250)]).toEqual(['0,00', '0,05', '1855,20', '-12,50']);
  });

  it('typed text can neither break a column nor run as a formula', () => {
    expect(csvText('Γάλα; "φρέσκο"')).toBe('"Γάλα; ""φρέσκο"""');
    expect(csvText('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvText(' +1')).toBe("' +1");
    expect(csvText('α\nβ')).toBe('α β');
  });

  it('every row has as many columns as the header, and the file starts with the UTF-8 mark', () => {
    const r = buildMonthReport(list([
      day('2026-11-10', [closing(1, inputs(20, 1000, [['Γάλα', 850]]))]),
      day('2026-11-11', [closing(1, null)]),
    ]), '2026-11-01');
    for (const csv of [daysCsv(r), expensesCsv(r)]) {
      expect(csv.charCodeAt(0)).toBe(0xfeff);
      const rows = csv.slice(1).split('\r\n').filter((x) => x !== '').map((x) => x.split(';').length);
      expect(new Set(rows).size).toBe(1);
    }
    expect(expensesCsv(r)).toContain('10/11/2026;1;Γάλα;8,50\r\n');
  });

  it('names the file after the shop without forbidden characters', () => {
    expect(reportFileName('Καφέ / «Μπαρ»: 1', '2026-11-01', 'ημέρες')).toBe('Καφέ «Μπαρ» 1 2026-11 ημέρες.csv');
    expect(reportFileName('', '2026-11-01', 'έξοδα')).toBe('Ταμείο 2026-11 έξοδα.csv');
  });
});

describe('MonthSheet', () => {
  const show = (listClosings: (s: string, f: string | null, t: string | null) => Promise<Result<HistoryList>>, save = vi.fn()) => {
    render(<MonthSheet api={fakeApi({ listClosings })} shopId={SHOP} shopName="Μπαρ" initialDay="2026-11-15" today="2026-11-20" onClose={vi.fn()} save={save} />);
    return save;
  };

  it('asks for the whole month, moves back, and stops at the current month', async () => {
    const listClosings = vi.fn(async () => ok(list([])));
    show(listClosings);
    expect(listClosings).toHaveBeenLastCalledWith(SHOP, '2026-11-01', '2026-11-30');
    await screen.findByText('Δεν υπάρχουν κλεισίματα αυτόν τον μήνα.');
    expect((screen.getByRole('button', { name: 'Επόμενος μήνας' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Προηγούμενος μήνας' }));
    expect(listClosings).toHaveBeenLastCalledWith(SHOP, '2026-10-01', '2026-10-31');
    expect(screen.getByText('Οκτώβριος 2026')).toBeTruthy();
    await screen.findByText('Δεν υπάρχουν κλεισίματα αυτόν τον μήνα.');
  });

  it('says «Μετρήθηκε 1 ημέρα» and shows the expenses once', async () => {
    show(vi.fn(async () => ok(list([day('2026-11-10', [closing(1, inputs(20, 1000, [['Γάλα', 850]]))])]))));
    expect(await screen.findByText('Μετρήθηκε 1 ημέρα.')).toBeTruthy();
    expect(screen.getByText('ΣΥΝΟΛΟ ΕΞΟΔΩΝ')).toBeTruthy();
    expect(screen.queryByText('Έξοδα')).toBeNull();
  });

  it('downloads both files', async () => {
    const save = show(vi.fn(async () => ok(list([day('2026-11-10', [closing(1, inputs(20, 1000, [['Γάλα', 850]]))])]))));
    fireEvent.click(await screen.findByRole('button', { name: 'Ημέρες σε Excel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Έξοδα σε Excel' }));
    expect(save.mock.calls.map((c) => c[1])).toEqual(['Μπαρ 2026-11 ημέρες.csv', 'Μπαρ 2026-11 έξοδα.csv']);
  });

  it('a late answer for another month is ignored, and an error can be retried', async () => {
    const answers: ((r: Result<HistoryList>) => void)[] = [];
    show(vi.fn(() => new Promise<Result<HistoryList>>((res) => answers.push(res))));
    fireEvent.click(screen.getByRole('button', { name: 'Προηγούμενος μήνας' }));
    answers[0]!(await ok(list([day('2026-11-10', [closing(1, inputs(20, 0))])])));
    await waitFor(() => expect(screen.getByText('Φόρτωση…')).toBeTruthy());
    answers[1]!(await fail({ code: 'network' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Ξανά' }));
    await waitFor(() => expect(answers).toHaveLength(3));
  });

  it('opens from «Ιστορικό» on the month of today', async () => {
    const listClosings = vi.fn(async () => ok(list([])));
    render(<HistoryScreen api={fakeApi({ listClosings })} shopId={SHOP} shopName="Μπαρ" navigate={vi.fn()} />);
    await screen.findByText('16 – 22 Νοεμβρίου 2026');
    fireEvent.click(screen.getByRole('button', { name: 'Μήνας' }));
    expect(screen.getByRole('dialog', { name: 'Μήνας' })).toBeTruthy();
    expect(listClosings).toHaveBeenLastCalledWith(SHOP, '2026-11-01', '2026-11-30');
  });
});
