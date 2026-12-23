import { formatDateEl, formatWeekdayEl, isIsoDate, monthEndIso, monthStartIso } from '../../../app/dates';
import type { Cents } from '../../../core/money';
import { breakdown, missingClosings, summarizeDay, type Breakdown } from './model';
import type { HistoryDay, HistoryList } from './types';

/**
 * The month report: the same day results as the week view, added up, plus the files an accountant opens in Excel.
 * Pure. Every number comes from summarizeDay / breakdown (evaluateTotals); nothing is computed another way here.
 */

/**
 * complete: every planned closing submitted. in_progress: today, some still to come. missing: a past day with closings
 * never submitted (its numbers are partial). unsubmitted: nothing submitted. unreadable: submitted but no day result.
 */
export type ReportStatus = 'complete' | 'in_progress' | 'missing' | 'unsubmitted' | 'unreadable';

export interface ReportDay {
  date: string;
  status: ReportStatus;
  done: number;
  planned: number;
  /** By total id / channel id; empty for a day without a result. */
  totals: Map<string, Cents>;
  channels: Map<string, Cents>;
  expensesCents: Cents | null;
}
export interface ReportColumn { id: string; label: string; cents: Cents }
export interface ReportExpense { date: string; closingNo: number; description: string; cents: Cents }

export interface MonthReport {
  /** First day of the month. */
  month: string;
  /** Oldest first; only days that have a closing. */
  days: ReportDay[];
  /** Month sums over the days with a result. A label changed during the month shows its newest name. */
  totals: ReportColumn[];
  channels: ReportColumn[];
  expensesCents: Cents;
  /** The column of `totals` that was the expenses total on every counted day; null: the expenses need their own. */
  expensesTotalId: string | null;
  expenses: ReportExpense[];
  /** Days with a result, and days whose numbers are missing or partial. */
  counted: number;
  problems: { missing: number; unsubmitted: number; unreadable: number };
}

/** The closings whose numbers make up the day: all of them, or in a running day only the last one (it holds the rest). */
function countedClosings(day: HistoryDay, configs: Record<string, unknown>): { closingNo: number; data: Breakdown }[] {
  const all = day.closings.flatMap((c) => {
    if (c.status !== 'submitted') return [];
    const id = c.current.configId;
    const data = breakdown(Object.hasOwn(configs, id) ? configs[id] : undefined, c.current.inputs, {});
    return data === null ? [] : [{ closingNo: c.closingNo, data }];
  });
  all.sort((a, b) => a.closingNo - b.closingNo);
  return day.cashMode === 'running' ? all.slice(-1) : all;
}

export function buildMonthReport(list: HistoryList, anyDay: string): MonthReport {
  const month = monthStartIso(anyDay);
  const end = monthEndIso(anyDay);
  const report: MonthReport = {
    month, days: [], totals: [], channels: [], expensesCents: 0, expensesTotalId: null, expenses: [], counted: 0,
    problems: { missing: 0, unsubmitted: 0, unreadable: 0 },
  };
  const totals = new Map<string, ReportColumn>();
  const channels = new Map<string, ReportColumn>();
  const add = (columns: Map<string, ReportColumn>, id: string, label: string, cents: Cents) => {
    const column = columns.get(id);
    if (column === undefined) columns.set(id, { id, label, cents });
    else column.cents += cents;
  };

  // Newest first, so a column takes its newest label and the newest settings decide the column order.
  const inMonth = list.days
    .filter((d) => isIsoDate(d.businessDate) && d.businessDate >= month && d.businessDate <= end)
    .sort((a, b) => (a.businessDate < b.businessDate ? 1 : -1));

  for (const day of inMonth) {
    const date = day.businessDate;
    const info = summarizeDay(day, list.configs);
    const row: ReportDay = { date, status: 'complete', done: info.done, planned: info.planned, totals: new Map(), channels: new Map(), expensesCents: null };
    report.days.push(row);

    if (info.done === 0) {
      row.status = 'unsubmitted';
      report.problems.unsubmitted += 1;
      continue;
    }
    if (info.result === null) {
      row.status = 'unreadable';
      report.problems.unreadable += 1;
      continue;
    }
    if (missingClosings(date, list.today, info) > 0) {
      row.status = 'missing';
      report.problems.missing += 1;
    } else if (info.done < info.planned) row.status = 'in_progress';

    // One day where the total was missing or meant something else, and the month needs the separate figure.
    if (report.counted === 0) report.expensesTotalId = info.result.expensesTotalId;
    else if (report.expensesTotalId !== info.result.expensesTotalId) report.expensesTotalId = null;
    report.counted += 1;
    row.expensesCents = info.result.expensesCents;
    report.expensesCents += info.result.expensesCents;
    for (const t of info.result.totals) {
      row.totals.set(t.id, t.cents);
      add(totals, t.id, t.label, t.cents);
    }
    const dayExpenses: ReportExpense[] = [];
    for (const { closingNo, data } of countedClosings(day, list.configs)) {
      for (const ch of data.config.channels) {
        const cents = data.channels.find((c) => c.id === ch.id)?.cents ?? 0;
        row.channels.set(ch.id, (row.channels.get(ch.id) ?? 0) + cents);
        add(channels, ch.id, ch.label, cents);
      }
      for (const e of data.expenses) dayExpenses.push({ date, closingNo, description: e.description, cents: e.cents });
    }
    report.expenses.unshift(...dayExpenses);
  }
  report.days.reverse();
  report.totals = [...totals.values()];
  report.channels = [...channels.values()];
  return report;
}

const STATUS_EL: Record<ReportStatus, string> = {
  complete: 'Πλήρες', in_progress: 'Σε εξέλιξη', missing: 'Λείπουν κλεισίματα', unsubmitted: 'Δεν υποβλήθηκε', unreadable: 'Δεν διαβάζεται',
};

/** 185520 → "1855,20": the decimal comma Greek Excel reads as a number. */
export function csvCents(c: Cents): string {
  const a = Math.abs(c);
  return `${c < 0 ? '-' : ''}${Math.floor(a / 100)},${String(a % 100).padStart(2, '0')}`;
}

/** Text typed by a person: quoted when needed; a leading = + - @ must never run as a formula in Excel. */
export function csvText(s: string): string {
  const flat = s.replace(/[\r\n\t]+/g, ' ');
  const safe = /^\s*[=+\-@]/.test(flat) ? `'${flat}` : flat;
  return /[";]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** `;` columns, CRLF lines and a UTF-8 mark: what Excel with Greek settings opens correctly by double click. */
const toCsv = (rows: string[][]): string => `\uFEFF${rows.map((r) => `${r.join(';')}\r\n`).join('')}`;

const cell = (c: Cents | null | undefined): string => (c === null || c === undefined ? '' : csvCents(c));

export function daysCsv(r: MonthReport): string {
  const own = r.expensesTotalId === null; // otherwise the expenses are already a column of the totals
  return toCsv([
    ['Ημερομηνία', 'Ημέρα', ...r.totals.map((t) => csvText(t.label)), ...(own ? ['Έξοδα'] : []), ...r.channels.map((c) => csvText(c.label)), 'Κλεισίματα', 'Κατάσταση'],
    ...r.days.map((d) => [
      formatDateEl(d.date), formatWeekdayEl(d.date),
      ...r.totals.map((t) => cell(d.totals.get(t.id))), ...(own ? [cell(d.expensesCents)] : []), ...r.channels.map((c) => cell(d.channels.get(c.id))),
      `${d.done} από ${d.planned}`, STATUS_EL[d.status],
    ]),
    ['Σύνολο', '', ...r.totals.map((t) => cell(t.cents)), ...(own ? [cell(r.expensesCents)] : []), ...r.channels.map((c) => cell(c.cents)), '', ''],
  ]);
}

export function expensesCsv(r: MonthReport): string {
  return toCsv([
    ['Ημερομηνία', 'Κλείσιμο', 'Περιγραφή', 'Ποσό'],
    ...r.expenses.map((e) => [formatDateEl(e.date), String(e.closingNo), csvText(e.description), csvCents(e.cents)]),
    ['Σύνολο', '', '', csvCents(r.expensesCents)],
  ]);
}

/** «Το Μαγαζί 2026-11 ημέρες.csv», without characters a file name cannot hold. */
export function reportFileName(shopName: string, month: string, what: 'ημέρες' | 'έξοδα'): string {
  const shop = shopName.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim();
  return `${shop === '' ? 'Ταμείο' : shop} ${month.slice(0, 7)} ${what}.csv`;
}

/** The dates to ask the server for. */
export const monthRange = (anyDay: string): { from: string; to: string } => ({ from: monthStartIso(anyDay), to: monthEndIso(anyDay) });
