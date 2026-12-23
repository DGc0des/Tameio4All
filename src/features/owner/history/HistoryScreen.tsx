import { useCallback, useEffect, useRef, useState } from 'react';
import { addDaysIso, formatDayMonthLongEl, formatStampEl, formatTimeEl, formatWeekRangeEl, formatWeekdayEl, weekStartIso } from '../../../app/dates';
import { closingsDoneLabel, missingClosingsLabel } from '../../../app/closingLabel';
import { formatEuro } from '../../../core/money';
import type { OwnerApi } from '../../../data/remote/ownerApi';
import { ownerErrorMessage } from '../model/messages';
import type { OwnerNavigate } from '../OwnerUi';
import { MonthSheet } from './MonthSheet';
import { missingClosings, summarizeDay, summarizeOpen, weekCells, type DaySummary, type Summary, type WeekCell } from './model';
import type { HistoryList } from './types';

type Shown = { list: HistoryList; monday: string };
type Load =
  /** `previous`: the week on screen while the next one loads (null on the first load or after an error). */
  | { status: 'loading'; previous: Shown | null }
  | { status: 'error'; message: string; retryable: boolean }
  | ({ status: 'ready' } & Shown);

/** The week shown, as the Monday and Sunday that were fetched. */
export interface HistoryRange {
  from: string;
  to: string;
}

export interface HistoryScreenProps {
  api: OwnerApi;
  shopId: string;
  /** Names the month's files. */
  shopName?: string;
  navigate: OwnerNavigate;
  /** The week to open (its Monday is `from`; read once, at mount); without it the server's default applies and the week of its `today` is shown. */
  initialRange?: HistoryRange | null;
  /** Called after a successful load with the shown week's Monday and Sunday. */
  onRangeLoaded?: (from: string, to: string) => void;
  /** Whether today's «Σε εξέλιξη» card opens «Σήμερα» (a role without that tab gets an inert card). */
  canOpenToday?: boolean;
}

export function HistoryScreen({ api, shopId, shopName = '', navigate, initialRange = null, onRangeLoaded, canOpenToday = true }: HistoryScreenProps) {
  /** Only the mount-time value counts: later changes of the prop must not refetch or move the week. */
  const initial = useRef(initialRange);
  const reportRange = useRef(onRangeLoaded);
  reportRange.current = onRangeLoaded;
  /** The Monday of the week on screen (or being fetched); null until the server has told us «today». */
  const [shown, setShown] = useState<string | null>(initial.current === null ? null : weekStartIso(initial.current.from));
  /** The shop's today from the last successful answer; every «this week» / «yesterday» comes from it. */
  const [today, setToday] = useState<string | null>(null);
  const [load, setLoad] = useState<Load>({ status: 'loading', previous: null });
  const [monthOpen, setMonthOpen] = useState(false);
  const closeMonth = useCallback(() => setMonthOpen(false), []);
  /** The newest request; an older response is dropped. */
  const latest = useRef(0);
  /** What «Ξανά» repeats: a Monday, or null for the server default. */
  const last = useRef<string | null>(null);

  const fetchWeek = useCallback(
    (monday: string | null) => {
      const request = ++latest.current;
      last.current = monday;
      if (monday !== null) setShown(monday);
      setLoad((l) => ({ status: 'loading', previous: l.status === 'ready' ? { list: l.list, monday: l.monday } : l.status === 'loading' ? l.previous : null }));
      void api.listClosings(shopId, monday, monday === null ? null : addDaysIso(monday, 6)).then((r) => {
        if (request !== latest.current) return; // superseded: the newer request settles the state
        if (!r.ok) {
          return setLoad({ status: 'error', message: ownerErrorMessage(r.error), retryable: r.error.code !== 'bad_range' });
        }
        const shownMonday = monday ?? weekStartIso(r.data.today);
        setShown(shownMonday);
        setToday(r.data.today);
        setLoad({ status: 'ready', list: r.data, monday: shownMonday });
        reportRange.current?.(shownMonday, addDaysIso(shownMonday, 6));
      });
    },
    [api, shopId],
  );

  useEffect(() => {
    fetchWeek(initial.current === null ? null : weekStartIso(initial.current.from));
    return () => {
      latest.current += 1; // unmounted or shop changed: nothing may land
    };
  }, [fetchWeek]);

  const thisMonday = today === null ? null : weekStartIso(today);
  const onCurrentWeek = shown !== null && shown === thisMonday;

  return (
    <div className="history-week">
      {shown !== null && (
        <div className="week-nav">
          <span className="week-range">{formatWeekRangeEl(shown)}</span>
          <span className="week-buttons">
            <button type="button" className="pill" aria-label="Προηγούμενη εβδομάδα" onClick={() => fetchWeek(addDaysIso(shown, -7))}>
              ←
            </button>
            <button type="button" className="pill" disabled={today === null} onClick={() => today !== null && navigate({ name: 'shop', shopId, tab: 'history', date: addDaysIso(today, -1) })}>
              Χθες
            </button>
            <button type="button" className="pill pill-primary" disabled={thisMonday === null || onCurrentWeek} onClick={() => thisMonday !== null && fetchWeek(thisMonday)}>
              Αυτή η εβδομάδα
            </button>
            <button type="button" className="pill" aria-label="Επόμενη εβδομάδα" disabled={thisMonday === null || shown >= thisMonday} onClick={() => fetchWeek(addDaysIso(shown, 7))}>
              →
            </button>
            <button type="button" className="pill" disabled={today === null} onClick={() => setMonthOpen(true)}>
              Μήνας
            </button>
          </span>
        </div>
      )}
      {monthOpen && shown !== null && today !== null && (
        /* The current week opens today's month; an older one the month of its Monday. */
        <MonthSheet api={api} shopId={shopId} shopName={shopName} initialDay={onCurrentWeek ? today : shown} today={today} onClose={closeMonth} />
      )}
      {load.status === 'loading' && <p className="notice-soft">Φόρτωση…</p>}
      {load.status === 'error' && (
        <>
          <p className="form-error" role="alert">
            {load.message}
          </p>
          {load.retryable && (
            <button type="button" className="btn btn-text" onClick={() => fetchWeek(last.current)}>
              Ξανά
            </button>
          )}
        </>
      )}
      {(load.status === 'ready' || (load.status === 'loading' && load.previous !== null)) && (
        <WeekGrid shown={load.status === 'ready' ? load : load.previous!} dimmed={load.status === 'loading'} navigate={navigate} shopId={shopId} canOpenToday={canOpenToday} />
      )}
    </div>
  );
}

/** While the next week loads the previous cards stay (dimmed) so the page does not jump. */
function WeekGrid({ shown, dimmed, navigate, shopId, canOpenToday }: { shown: Shown; dimmed: boolean; navigate: OwnerNavigate; shopId: string; canOpenToday: boolean }) {
  return (
    <div className={dimmed ? 'week-grid is-loading' : 'week-grid'} aria-busy={dimmed}>
      {weekCells(shown.list, shown.monday).map((cell) => (
        <DayCard key={cell.date} cell={cell} list={shown.list} today={shown.list.today} navigate={navigate} shopId={shopId} canOpenToday={canOpenToday} />
      ))}
    </div>
  );
}

/** The card's numbers: the day's result from its submitted closings (`info`); a day with none shows its newest open closing. */
function summaryOf(cell: WeekCell, info: DaySummary | null): Summary | null {
  const day = cell.day;
  if (day === undefined) return null;
  if (info !== null) return info.result;
  const last = day.closings[day.closings.length - 1];
  return last?.status === 'unsubmitted' ? summarizeOpen(last.open) : null;
}

function DayCard({ cell, list, today, navigate, shopId, canOpenToday }: { cell: WeekCell; list: HistoryList; today: string; navigate: OwnerNavigate; shopId: string; canOpenToday: boolean }) {
  const head = (
    <span className="week-head">
      <span className="week-day">
        <b>{formatWeekdayEl(cell.date)}</b>
        {cell.date === today && cell.kind === 'submitted' && <span className="badge">Σήμερα</span>}
      </span>
      <span className="week-date">{formatDayMonthLongEl(cell.date)}</span>
    </span>
  );

  if (cell.kind === 'future') {
    return (
      <div className="week-card is-faded">
        {head}
        <span className="week-empty">—</span>
      </div>
    );
  }

  const open = () => navigate({ name: 'shop', shopId, tab: 'history', date: cell.date });
  if (cell.kind === 'in_progress') {
    if (!canOpenToday) {
      return (
        <div className="week-card">
          {head}
          <span className="week-note">Σε εξέλιξη</span>
        </div>
      );
    }
    return (
      <button type="button" className="week-card" onClick={() => navigate({ name: 'shop', shopId, tab: 'today' })}>
        {head}
        <span className="week-note">Σε εξέλιξη</span>
      </button>
    );
  }
  if (cell.kind === 'empty') {
    return (
      <button type="button" className="week-card is-faded" onClick={open}>
        {head}
        <span className="week-empty">—</span>
      </button>
    );
  }

  const day = cell.day;
  // One summarizeDay per card: the numbers, the «N από M» line and whether a closing is unsubmitted.
  const info = day !== undefined && cell.kind === 'submitted' ? summarizeDay(day, list.configs) : null;
  const summary = summaryOf(cell, info);
  const multi = day !== undefined && (day.closingsPlanned > 1 || day.closings.length > 1);
  const submittedEntries = day?.closings.flatMap((c) => (c.status === 'submitted' ? [c] : [])) ?? [];
  const latest = submittedEntries[submittedEntries.length - 1];
  const corrected = submittedEntries.some((c) => c.current.kind === 'owner_correction');
  // A finished multi-closing day with closings never submitted (opened or never started) gets a warning.
  const missing = info !== null && multi ? missingClosings(cell.date, today, info) : 0;
  return (
    <button type="button" className={cell.kind === 'unsubmitted' || missing > 0 ? 'week-card is-unsubmitted' : 'week-card'} onClick={open}>
      {head}
      {summary === null ? (
        <span className="week-note">{multi && cell.kind === 'submitted' ? '—' : 'Δεν διαβάζεται'}</span>
      ) : (
        <>
          {summary.totals.map((t) => (
            <span key={t.id} className="week-line">
              <span>{t.label}</span>
              <span>{formatEuro(t.cents)}</span>
            </span>
          ))}
          {summary.expensesTotalId === null && (
            <span className="week-line">
              <span>Έξοδα</span>
              <span>{formatEuro(summary.expensesCents)}</span>
            </span>
          )}
        </>
      )}
      {info !== null && multi && <span className="week-note">{closingsDoneLabel(info.done, info.planned)}</span>}
      <span className="week-foot">
        {latest !== undefined ? (
          <>
            {/* A correction may be made on a later day than the business day: it gets the full stamp. */}
            <span>{`${latest.current.authorName} · ${latest.current.kind === 'owner_correction' ? formatStampEl(latest.current.createdAt) : formatTimeEl(latest.current.createdAt)}`}</span>
            {corrected ? <span className="badge">διορθωμένο</span> : latest.versionCount > 1 ? <span className="badge">{latest.versionCount} υποβολές</span> : null}
            {missing > 0 && <span className="badge is-warn">{missingClosingsLabel(missing)}</span>}
          </>
        ) : (
          <span>Δεν υποβλήθηκε</span>
        )}
      </span>
    </button>
  );
}
