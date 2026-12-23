import { useEffect, useRef, useState } from 'react';
import type { ShopConfig } from '../../../core/config';
import { denomLabel, EUR_DENOMINATIONS } from '../../../core/denominations';
import { centsToPlain, parseAmount } from '../../../core/money';
import { Card } from '../../../ui/Card';
import type { SettingsAction } from '../model/settingsDraft';

export interface SectionProps {
  config: ShopConfig;
  dispatch: (action: SettingsAction) => void;
  /** Greek messages of the validation errors that belong to this section. */
  errors: string[];
}

/** A section with free text also reports text that is not a value: it never reaches the draft, so validation cannot see it. */
export interface TextSectionProps extends SectionProps {
  /** Must be a stable function. */
  onInvalid: (key: string, invalid: boolean) => void;
}

/** Reports one box; cleared when the box goes away. */
export function useReportInvalid(onInvalid: TextSectionProps['onInvalid'], key: string, invalid: boolean) {
  useEffect(() => {
    onInvalid(key, invalid);
    return () => onInvalid(key, false);
  }, [onInvalid, key, invalid]);
}

export function SectionErrors({ errors }: { errors: string[] }) {
  if (errors.length === 0) return null;
  return (
    <ul className="form-error">
      {errors.map((m) => (
        <li key={m}>{m}</li>
      ))}
    </ul>
  );
}

const parseFloatText = (text: string) => (text.trim() === '' ? { ok: true as const, value: 0 } : parseAmount(text));

export function GeneralSection({ config, dispatch, errors, onInvalid }: TextSectionProps) {
  const [floatText, setFloatText] = useState(() => centsToPlain(config.floatCents));
  const floatParsed = parseFloatText(floatText);
  useReportInvalid(onInvalid, 'float', !floatParsed.ok);
  /** The last amount the person left in the box. Typing «2.000» passes through «2»: that prefix must not stay in the draft. */
  const settled = useRef(config.floatCents);
  return (
    <Card title="Γενικά">
      <div className="row">
        <span className="row-label">Αρχικό ταμείο (€)</span>
        <input
          className="field"
          aria-label="Αρχικό ταμείο (€)"
          aria-invalid={!floatParsed.ok || undefined}
          inputMode="decimal"
          value={floatText}
          onChange={(e) => {
            setFloatText(e.target.value);
            const p = parseFloatText(e.target.value);
            dispatch({ type: 'setFloat', cents: p.ok ? p.value : settled.current });
          }}
          onBlur={() => {
            if (floatParsed.ok) settled.current = floatParsed.value;
          }}
        />
      </div>
      {!floatParsed.ok && <p className="row-hint err">Γράψε ποσό χωρίς τελεία στις χιλιάδες, π.χ. 1000 ή 150,50.</p>}

      <p className="row-label">Χαρτονομίσματα και κέρματα στο ταμείο</p>
      <div className="chips">
        {EUR_DENOMINATIONS.map((d) => (
          <button key={d} type="button" className="chip" aria-pressed={config.denominations.includes(d)} onClick={() => dispatch({ type: 'toggleDenomination', cents: d })}>
            {denomLabel(d)}
          </button>
        ))}
      </div>

      <div className="row">
        <span className="row-label">Ο Φάκελος γεμίζει το</span>
        <select className="select" aria-label="Σύνολο Φακέλου" value={config.envelopeTotalId} onChange={(e) => dispatch({ type: 'setEnvelopeTotal', id: e.target.value })}>
          {!config.totals.some((t) => t.id === config.envelopeTotalId) && <option value={config.envelopeTotalId}>—</option>}
          {config.totals.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </select>
      </div>
      <SectionErrors errors={errors} />
    </Card>
  );
}
