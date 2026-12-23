import { useRef, useState } from 'react';
import type { ShopConfig } from '../../core/config';
import { denomLabel, isBill } from '../../core/denominations';
import type { ClosingInputs } from '../../core/formula';
import { formatEuro } from '../../core/money';
import type { DResult } from '../../data/remote/deviceApi';
import { Sheet } from '../../ui/Sheet';
import { deviceErrorMessage } from '../phone/model/messages';
import type { Derived } from './derive';
import type { Draft } from './draft';
import { shareDateLine, type ShareFn } from './share';

/** The closing a submit is for: frozen with the sheet's snapshot, never taken from the live register. */
export interface SubmitTarget {
  configId: string;
  businessDate: string;
  closingNo: number;
}

interface Props {
  config: ShopConfig;
  /** The pinned config id of the closing that `draft` shows. */
  configId: string;
  draft: Draft;
  derived: Derived;
  /** Revision of the live closing that `draft` shows. */
  revision: number;
  /** Which closing of the day this is, and how many the shop plans (the share card names it when > 1). */
  closingNo: number;
  closingsPlanned: number;
  /** Why Υποβολή can't be sent right now (unsaved edits, offline, a wrong value), or null. */
  blocked: string | null;
  /** Sends these inputs as derived from closing `revision` of `target` (the caller picks the idempotency key). */
  onSubmit: (inputs: ClosingInputs, revision: number, target: SubmitTarget) => Promise<DResult<{ closingId: string; repeat: boolean }>>;
  onShare: ShareFn;
  onClose: () => void;
}

export const DRAFT_CHANGED_MESSAGE = 'Κάποιος άλλαξε κάτι — έλεγξε και πάτα ξανά Υποβολή';

export function SubmitSheet({ config, configId, draft, derived, revision, closingNo, closingsPlanned, blocked, onSubmit, onShare, onClose }: Props) {
  // A retry must send exactly what was first sent, and the card (and the shared image) must show that
  // same closing: both come from the snapshot taken on open. After `draft_changed` the sheet follows the
  // live closing again until the next tap takes a new snapshot.
  const [snapshot, setSnapshot] = useState(() => ({ draft, derived, revision, closingNo, configId }));
  const [following, setFollowing] = useState(false);
  // The closing itself ended meanwhile (the next one started, or the day changed): never follow onto the new one, a
  // tap would submit it, empty. The sheet keeps the old numbers and can only be closed.
  const moved = following && (closingNo !== snapshot.closingNo || draft.businessDate !== snapshot.draft.businessDate);
  const shown = following && !moved ? { draft, derived, revision, closingNo, configId } : snapshot;
  const cardRef = useRef<HTMLDivElement>(null);
  const [submitted, setSubmitted] = useState(false);
  const [photo, setPhoto] = useState<File | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);

  const submit = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    const sending = shown;
    if (following) {
      setSnapshot(sending);
      setFollowing(false);
    }
    setBusy(true);
    const r = await onSubmit(sending.derived.inputs, sending.revision, {
      configId: sending.configId, businessDate: sending.draft.businessDate, closingNo: sending.closingNo,
    });
    inFlight.current = false;
    setBusy(false);
    if (!r.ok) {
      if (r.error.code === 'draft_changed') {
        // The register resyncs; the sheet follows the live closing so the cashier reviews it.
        setFollowing(true);
        setMessage(DRAFT_CHANGED_MESSAGE);
      } else {
        // `wrong_closing` too, for a moment: the register closes this sheet.
        setMessage(deviceErrorMessage(r.error));
      }
      return;
    }
    setMessage(null);
    setSubmitted(true);
  };

  const share = async () => {
    if (!cardRef.current) return;
    setBusy(true);
    const outcome = await onShare(cardRef.current, photo);
    setBusy(false);
    setMessage(outcome === 'failed' ? 'Η κοινοποίηση απέτυχε.' : null);
  };

  return (
    <Sheet title={submitted ? 'Υποβλήθηκε ✓' : 'Υποβολή'} onClose={onClose}>
      <div ref={cardRef}>
        <ShareCard config={config} draft={shown.draft} derived={shown.derived} closingNo={shown.closingNo} closingsPlanned={closingsPlanned} />
      </div>
      {(moved || message !== null) && (
        <p className="status-warn" role="alert">
          {moved ? deviceErrorMessage({ code: closingNo !== snapshot.closingNo ? 'wrong_closing' : 'wrong_day' }) : message}
        </p>
      )}
      {following && !moved && blocked !== null && (
        <p className="status-warn" role="status">
          {blocked}
        </p>
      )}
      <div className="sheet-actions">
        <label className="btn btn-text">
          {photo ? '✓ Φωτογραφία Ζ' : 'Φωτογραφία Ζ'}
          <input type="file" accept="image/*" className="sr-only" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
        </label>
        {submitted ? (
          <>
            <button type="button" className="btn btn-text" disabled={busy} onClick={() => void share()}>
              Κοινοποίηση
            </button>
            <button type="button" className="btn btn-primary" onClick={onClose}>
              Τέλος
            </button>
          </>
        ) : (
          <button type="button" className="btn btn-primary" disabled={busy || moved || (following && blocked !== null)} onClick={() => void submit()}>
            Υποβολή
          </button>
        )}
      </div>
    </Sheet>
  );
}

function ShareCard({ config, draft, derived, closingNo, closingsPlanned }: { config: ShopConfig; draft: Draft; derived: Derived; closingNo: number; closingsPlanned: number }) {
  const sorted = [...config.denominations].sort((a, b) => b - a);
  const stays = (bills: boolean) =>
    sorted
      .filter((d) => isBill(d) === bills && (derived.envelope.remaining[String(d)] ?? 0) > 0)
      .map((d) => `${derived.envelope.remaining[String(d)]}×${denomLabel(d)}`)
      .join(' · ');
  const billsLeft = stays(true);
  const coinsLeft = stays(false);
  const channels = config.channels.filter((ch) => (derived.inputs.channelCents[ch.id] ?? 0) > 0);

  return (
    <div className="share-card">
      <div className="share-head">
        <span>{shareDateLine(draft.businessDate, closingNo, closingsPlanned)}</span>
      </div>
      {config.totals
        .filter((t) => t.showInShare)
        .map((t) => (
          <div className="tot" key={t.id}>
            <span>{t.label}</span>
            <b>{formatEuro(derived.totals[t.id] ?? 0)}</b>
          </div>
        ))}
      {derived.inputs.expenses.map((e, i) => (
        <div className="tot" key={`e${i}`}>
          <span>{e.description || `Έξοδο ${i + 1}`}</span>
          <span>{formatEuro(e.cents)}</span>
        </div>
      ))}
      {channels.map((ch) => (
        <div className="tot" key={ch.id}>
          <span>{ch.label}</span>
          <span>{formatEuro(derived.inputs.channelCents[ch.id] ?? 0)}</span>
        </div>
      ))}
      {billsLeft !== '' && (
        <p className="share-left">
          <span>Χαρτονομίσματα</span> {billsLeft}
        </p>
      )}
      {coinsLeft !== '' && (
        <p className="share-left">
          <span>Κέρματα</span> {coinsLeft}
        </p>
      )}
    </div>
  );
}
