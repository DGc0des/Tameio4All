import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Sheet } from '../../ui/Sheet';

/** What a screen with unsaved edits gets from the guard. Both functions are stable. */
export interface LeaveGuard {
  /** The editor reports here; `false` when it is saved, clean again or unmounted. */
  setDirty: (dirty: boolean) => void;
  /** Runs `go` now, or after «Έξοδος χωρίς αποθήκευση» while something is unsaved. */
  leave: (go: () => void) => void;
}

/** For a screen rendered without a guard: nothing is ever held back. */
export const NO_GUARD: LeaveGuard = { setDirty: () => {}, leave: (go) => go() };

/**
 * Asks before unsaved edits are dropped: in-app exits go through `leave`, a hash change (browser back, a typed address)
 * is taken back and asked about, and closing the page shows the browser's own warning.
 */
export function useLeaveGuard(): LeaveGuard & { sheet: ReactNode } {
  const [dirty, setDirtyState] = useState(false);
  /** The same value, readable from event handlers before React renders. */
  const dirtyRef = useRef(false);
  const [pending, setPending] = useState<(() => void) | null>(null);

  const setDirty = useCallback((d: boolean) => {
    dirtyRef.current = d;
    setDirtyState(d);
  }, []);
  const leave = useCallback((go: () => void) => {
    if (dirtyRef.current) setPending(() => go);
    else go();
  }, []);

  useEffect(() => {
    if (!dirty) return;
    const own = window.location.hash;
    // Capture: runs before the router's own listener, which therefore never sees a change that is taken back.
    const onHash = (e: HashChangeEvent) => {
      if (!dirtyRef.current || window.location.hash === own) return;
      e.stopImmediatePropagation();
      // The refused address stays one step back in the history, so leaving is a single step back to it.
      window.history.pushState(null, '', own);
      setPending(() => () => window.history.back());
    };
    const onUnload = (e: BeforeUnloadEvent) => {
      if (dirtyRef.current) e.preventDefault();
    };
    window.addEventListener('hashchange', onHash, true);
    window.addEventListener('beforeunload', onUnload);
    return () => {
      window.removeEventListener('hashchange', onHash, true);
      window.removeEventListener('beforeunload', onUnload);
    };
  }, [dirty]);

  // A save that landed while the question was open answers it.
  useEffect(() => {
    if (dirty || pending === null) return;
    setPending(null);
    pending();
  }, [dirty, pending]);

  const stay = useCallback(() => setPending(null), []);
  const discard = () => setDirty(false);

  const sheet =
    dirty && pending !== null ? (
      <Sheet title="Οι αλλαγές δεν αποθηκεύτηκαν" onClose={stay}>
        <p>Αν φύγεις τώρα, οι αλλαγές που έκανες στο κλείσιμο χάνονται.</p>
        <div className="sheet-actions">
          <button type="button" className="btn btn-text" onClick={discard}>
            Έξοδος χωρίς αποθήκευση
          </button>
          <button type="button" className="btn btn-primary" onClick={stay}>
            Συνέχεια διόρθωσης
          </button>
        </div>
      </Sheet>
    ) : null;

  return useMemo(() => ({ setDirty, leave, sheet }), [setDirty, leave, sheet]);
}
