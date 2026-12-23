import { useEffect, useState } from 'react';
import type { AppUpdates } from './register';

/** «Υπάρχει νέα έκδοση»: shown once a newer build is on the phone; the person decides when to switch. */
export function UpdateNotice({ updates }: { updates: AppUpdates | null }) {
  const [ready, setReady] = useState(false);
  useEffect(() => updates?.subscribe(() => setReady(true)), [updates]);
  if (updates === null || !ready) return null;
  return (
    <div className="notice update-notice" role="status">
      <span>Υπάρχει νέα έκδοση της εφαρμογής.</span>
      <button type="button" className="btn btn-text" onClick={() => updates.apply()}>
        Ανανέωση
      </button>
    </div>
  );
}
