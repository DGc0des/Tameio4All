import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { formatMonthEl, monthStartIso } from '../../../app/dates';
import { downloadBlob } from '../../../app/downloadBlob';
import { formatEuro } from '../../../core/money';
import type { OwnerApi } from '../../../data/remote/ownerApi';
import { Sheet } from '../../../ui/Sheet';
import { ownerErrorMessage } from '../model/messages';
import { buildMonthReport, daysCsv, expensesCsv, monthRange, reportFileName, type MonthReport } from './report';
import type { HistoryList } from './types';

type Load = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; list: HistoryList };

export interface MonthSheetProps {
  api: OwnerApi;
  shopId: string;
  shopName: string;
  /** Any day of the month to open. */
  initialDay: string;
  /** The shop's today (from the server); later months cannot be opened. */
  today: string;
  onClose: () => void;
  /** Tests capture the file instead of downloading it. */
  save?: (blob: Blob, filename: string) => void;
}

/** «Μήνας»: the month's sums and the two files for the accountant. */
export function MonthSheet({ api, shopId, shopName, initialDay, today, onClose, save = downloadBlob }: MonthSheetProps) {
  const [month, setMonth] = useState(() => monthStartIso(initialDay));
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const latest = useRef(0);

  useEffect(() => {
    const request = ++latest.current;
    const { from, to } = monthRange(month);
    setLoad({ status: 'loading' });
    void api.listClosings(shopId, from, to).then((r) => {
      if (request !== latest.current) return; // another month was chosen, or the sheet closed
      setLoad(r.ok ? { status: 'ready', list: r.data } : { status: 'error', message: ownerErrorMessage(r.error) });
    });
    return () => {
      latest.current += 1;
    };
  }, [api, shopId, month, attempt]);

  const report = useMemo(() => (load.status === 'ready' ? buildMonthReport(load.list, month) : null), [load, month]);
  const download = useCallback(
    (what: 'ημέρες' | 'έξοδα', csv: string) => save(new Blob([csv], { type: 'text/csv;charset=utf-8' }), reportFileName(shopName, month, what)),
    [save, shopName, month],
  );

  return (
    <Sheet title="Μήνας" subtitle="Σύνολα του μήνα και αρχεία για τον λογιστή." onClose={onClose}>
      <div className="week-nav">
        <button type="button" className="pill" aria-label="Προηγούμενος μήνας" onClick={() => setMonth(monthStartIso(month, -1))}>
          ←
        </button>
        <span className="week-range" aria-live="polite">{formatMonthEl(month)}</span>
        <button type="button" className="pill" aria-label="Επόμενος μήνας" disabled={month >= monthStartIso(today)} onClick={() => setMonth(monthStartIso(month, 1))}>
          →
        </button>
      </div>
      {load.status === 'loading' && <p className="notice-soft">Φόρτωση…</p>}
      {load.status === 'error' && (
        <>
          <p className="form-error" role="alert">{load.message}</p>
          <button type="button" className="btn btn-text" onClick={() => setAttempt((n) => n + 1)}>
            Ξανά
          </button>
        </>
      )}
      {report !== null && (report.days.length === 0 ? <p className="notice-soft">Δεν υπάρχουν κλεισίματα αυτόν τον μήνα.</p> : <ReportBody report={report} />)}
      {report !== null && report.days.length > 0 && (
        <div className="sheet-actions">
          <button type="button" className="btn btn-text" disabled={report.expenses.length === 0} onClick={() => download('έξοδα', expensesCsv(report))}>
            Έξοδα σε Excel
          </button>
          <button type="button" className="btn btn-primary" onClick={() => download('ημέρες', daysCsv(report))}>
            Ημέρες σε Excel
          </button>
        </div>
      )}
    </Sheet>
  );
}

const count = (n: number, one: string, many: string): string => (n === 1 ? `1 ${one}` : `${n} ${many}`);

function ReportBody({ report }: { report: MonthReport }) {
  const { missing, unsubmitted, unreadable } = report.problems;
  return (
    <>
      {report.totals.map((t) => (
        <div className="tot" key={t.id}>
          <span>{t.label}</span>
          <b>{formatEuro(t.cents)}</b>
        </div>
      ))}
      {report.expensesTotalId === null && (
        <div className="tot">
          <span>Έξοδα</span>
          <span>{formatEuro(report.expensesCents)}</span>
        </div>
      )}
      {report.channels.map((c) => (
        <div className="tot" key={c.id}>
          <span>{c.label}</span>
          <span>{formatEuro(c.cents)}</span>
        </div>
      ))}
      <p className="notice-soft">{`${report.counted === 1 ? 'Μετρήθηκε' : 'Μετρήθηκαν'} ${count(report.counted, 'ημέρα', 'ημέρες')}.`}</p>
      {missing > 0 && <p className="status-warn" role="note">{`${count(missing, 'ημέρα έχει', 'ημέρες έχουν')} κλεισίματα που λείπουν — μετρήθηκαν μόνο όσα υποβλήθηκαν.`}</p>}
      {unsubmitted > 0 && <p className="status-warn" role="note">{`${count(unsubmitted, 'ημέρα δεν υποβλήθηκε και δεν μετρήθηκε', 'ημέρες δεν υποβλήθηκαν και δεν μετρήθηκαν')}.`}</p>}
      {unreadable > 0 && <p className="status-warn" role="note">{`${count(unreadable, 'ημέρα δεν διαβάζεται και δεν μετρήθηκε', 'ημέρες δεν διαβάζονται και δεν μετρήθηκαν')}.`}</p>}
    </>
  );
}
