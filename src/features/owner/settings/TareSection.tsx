import { useEffect, useState } from 'react';
import type { TareItem } from '../../../core/config';
import { Card } from '../../../ui/Card';
import type { SettingsAction } from '../model/settingsDraft';
import { SectionErrors, useReportInvalid, type TextSectionProps } from './GeneralSection';

const isGrams = (text: string): boolean => /^\d+$/.test(text.trim());

function TareRow({ item, index, dispatch, onInvalid }: { item: TareItem; index: number; dispatch: (action: SettingsAction) => void; onInvalid: TextSectionProps['onInvalid'] }) {
  const [gramsText, setGramsText] = useState(() => String(item.tareGrams));
  const gramsValid = isGrams(gramsText);
  useReportInvalid(onInvalid, `tare:${index}`, !gramsValid);

  // Rows are keyed by array index, so removing an earlier row shifts this instance onto a
  // different item — resync local text whenever the underlying weight no longer matches what's
  // typed (but not on every render: while gramsText already reads as item.tareGrams, e.g. mid-typing
  // a leading zero, leave it alone so a keystroke isn't undone).
  useEffect(() => {
    const parsed = Number(gramsText);
    if (gramsText.trim() === '' || !Number.isInteger(parsed) || parsed !== item.tareGrams) {
      setGramsText(String(item.tareGrams));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.tareGrams]);

  return (
    <div className="row name-row">
      <input
        className="field text"
        aria-label={`Προϊόν αποβάρας ${index + 1}`}
        value={item.name}
        onChange={(e) => dispatch({ type: 'updateTare', index, name: e.target.value })}
      />
      <input
        className="field"
        aria-label={`Γραμμάρια ${index + 1}`}
        aria-invalid={!gramsValid || undefined}
        inputMode="numeric"
        value={gramsText}
        onChange={(e) => {
          const text = e.target.value;
          setGramsText(text);
          if (isGrams(text)) dispatch({ type: 'updateTare', index, tareGrams: Number(text) });
        }}
      />
      <button type="button" className="icon-btn" aria-label={`Αφαίρεση προϊόντος ${index + 1}`} onClick={() => dispatch({ type: 'removeTare', index })}>
        ×
      </button>
    </div>
  );
}

export function TareSection({ config, dispatch, errors, onInvalid }: TextSectionProps) {
  return (
    <Card title="Αποβάρα">
      {config.tareItems.map((item, i) => (
        <TareRow key={i} item={item} index={i} dispatch={dispatch} onInvalid={onInvalid} />
      ))}
      <button type="button" className="btn btn-text" onClick={() => dispatch({ type: 'addTare', name: '', tareGrams: 0 })}>
        + Προϊόν
      </button>
      <SectionErrors errors={errors} />
    </Card>
  );
}
