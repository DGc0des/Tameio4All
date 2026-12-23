import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

interface Props {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
}

/** Open sheets. While there is one, the page behind (#root) is inert: Tab and screen readers stay in the sheet. */
let openSheets = 0;
function holdPage(delta: 1 | -1) {
  openSheets += delta;
  document.getElementById('root')?.toggleAttribute('inert', openSheets > 0);
}

/**
 * Bottom sheet over the page. Escape or a tap on the dimmed backdrop closes it.
 * Rendered into <body> through a portal: glass cards use backdrop-filter, which would otherwise
 * trap this position:fixed sheet inside whichever card rendered it.
 */
export function Sheet({ title, subtitle, onClose, children }: Props) {
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    const previouslyFocused = document.activeElement;
    dialogRef.current?.focus();
    holdPage(1);
    return () => {
      holdPage(-1); // before the focus goes back: nothing inside an inert page can take it
      if (previouslyFocused instanceof HTMLElement && document.body.contains(previouslyFocused)) {
        previouslyFocused.focus();
      }
    };
  }, []);

  return createPortal(
    <div
      className="sheet-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title} ref={dialogRef} tabIndex={-1}>
        <div className="sheet-grab" aria-hidden="true" />
        <div className="sheet-head">
          <h2>{title}</h2>
          <button type="button" className="icon-btn sheet-close" aria-label="Κλείσιμο" onClick={onClose}>
            ✕
          </button>
        </div>
        {subtitle !== undefined && <p className="sub">{subtitle}</p>}
        {children}
      </div>
    </div>,
    document.body,
  );
}
