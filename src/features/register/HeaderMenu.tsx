import { useEffect, useRef, useState } from 'react';
import { THEME_LABELS } from '../../app/theme';
import type { ThemePref } from '../../data/local/prefs';
import { Sheet } from '../../ui/Sheet';

interface Props {
  themePref: ThemePref;
  onTheme: () => void;
  onOwner: () => void;
}

export function HeaderMenu({ themePref, onTheme, onOwner }: Props) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  return (
    <div className="menu-wrap" ref={wrapRef}>
      <button type="button" className="icon-btn" aria-label="Μενού" aria-expanded={open} onClick={() => setOpen(!open)}>
        ⋯
      </button>
      {open && (
        <div className="menu" role="menu">
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onOwner();
            }}
          >
            Διαχείριση καταστήματος
          </button>
          <button type="button" role="menuitem" onClick={onTheme}>
            Θέμα: {THEME_LABELS[themePref]}
          </button>
        </div>
      )}
    </div>
  );
}

interface CashierProps {
  name: string;
  /** A sign-out is running (kept by the register: closing and reopening this sheet must not start a second one). */
  busy: boolean;
  /** Boxes whose edits could not be sent when the person asked to switch; 0 = nothing to warn about. */
  unsent: number;
  onSignOut: () => void;
  /** Switch although edits stay behind on this phone. */
  onSwitchAnyway: () => void;
  onClose: () => void;
}

const unsentWarning = (n: number, name: string): string => {
  const until = `μόνο αν γίνει ξανά σύνδεση εδώ ως ${name}, πριν αλλάξει η ημέρα ή ξεκινήσει νέο κλείσιμο.`;
  return n === 1
    ? `1 αλλαγή δεν έχει σταλεί. Μένει σε αυτή τη συσκευή και στέλνεται ${until} Αλλιώς χάνεται.`
    : `${n} αλλαγές δεν έχουν σταλεί. Μένουν σε αυτή τη συσκευή και στέλνονται ${until} Αλλιώς χάνονται.`;
};

/** Opened from the header's date · cashier button: hands the phone to another person. */
export function CashierSheet({ name, busy, unsent, onSignOut, onSwitchAnyway, onClose }: CashierProps) {
  return (
    <Sheet title={name} onClose={onClose}>
      {unsent > 0 && (
        <p className="status-warn" role="alert">
          {unsentWarning(unsent, name)}
        </p>
      )}
      <div className="sheet-actions">
        <button type="button" className="btn btn-primary" disabled={busy} onClick={onSignOut}>
          {unsent > 0 ? 'Δοκίμασε ξανά' : 'Αλλαγή ατόμου'}
        </button>
        {unsent > 0 && (
          <button type="button" className="btn btn-text" disabled={busy} onClick={onSwitchAnyway}>
            Αλλαγή ούτως ή άλλως
          </button>
        )}
      </div>
    </Sheet>
  );
}
