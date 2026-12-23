import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { OwnerApi, StaffRow } from '../../data/remote/ownerApi';
import { Card } from '../../ui/Card';
import { Sheet } from '../../ui/Sheet';
import { can } from './model/roles';
import type { ShopRole } from './model/roles';
import { MembersCard } from './settings/MembersCard';
import { checkName, isPin, PIN_LENGTH, STAFF_NAME_MAX } from './model/limits';
import { nameProblemMessage, ownerErrorMessage } from './model/messages';
import { formatClock, isLocked } from './model/time';
import { ErrorText } from './OwnerUi';
import { useAction } from './useAction';

interface Props {
  api: OwnerApi;
  shopId: string;
  now: () => Date;
  role: ShopRole;
  /** Needed only by the «Συνεργάτες» card, which the owner sees below the staff list. */
  shopName?: string;
  redirectBase?: string;
}

type Load = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; staff: StaffRow[] };

const PIN_HINT = `Το PIN πρέπει να είναι ${PIN_LENGTH} ψηφία.`;

function StaffEditor({ api, person, now, role, onChanged }: { api: OwnerApi; person: StaffRow; now: () => Date; role: ShopRole; onChanged: () => void }) {
  const [mode, setMode] = useState<'view' | 'rename' | 'pin'>('view');
  const [text, setText] = useState('');
  const [confirmErase, setConfirmErase] = useState(false);
  const action = useAction();
  const erase = useAction();
  const locked = isLocked(person.lockedUntil, now().getTime());

  const doErase = async () => {
    if ((await erase.run(() => api.eraseStaff(person.id))).ok) {
      setConfirmErase(false);
      onChanged();
    }
  };

  /** Opens or closes a form: neither its text (a typed PIN) nor its error outlives it. */
  const show = (next: typeof mode, initial = '') => {
    action.clear();
    setText(initial);
    setMode(next);
  };
  const afterForm = async (p: Promise<{ ok: boolean }>) => {
    if ((await p).ok) {
      setMode('view');
      setText('');
      onChanged();
    }
  };
  /** «Ενεργός» and «Ξεκλείδωμα» save on their own: a form open next to them stays. */
  const after = async (p: Promise<{ ok: boolean }>) => {
    if ((await p).ok) onChanged();
  };
  const saveName = (e: FormEvent) => {
    e.preventDefault();
    const n = checkName(text, STAFF_NAME_MAX);
    if (!n.ok) return action.fail(nameProblemMessage(n.problem, STAFF_NAME_MAX));
    void afterForm(action.run(() => api.updateStaff(person.id, { name: n.value })));
  };
  const savePin = (e: FormEvent) => {
    e.preventDefault();
    if (!isPin(text)) return action.fail(PIN_HINT);
    void afterForm(action.run(() => api.setStaffPin(person.id, text)));
  };

  return (
    <fieldset className="card" aria-label={person.name}>
      <div className="row">
        <span className="row-label">
          <b>{person.name}</b>
          {!person.hasPin && <span className="row-hint err"> · Χωρίς PIN — όρισε νέο</span>}
          {locked && person.lockedUntil !== null && <span className="row-hint err"> · Κλειδωμένος έως {formatClock(person.lockedUntil)}</span>}
        </span>
        <label className="check">
          <input type="checkbox" checked={person.active} disabled={action.busy} onChange={(e) => void after(action.run(() => api.updateStaff(person.id, { active: e.target.checked })))} />
          Ενεργός
        </label>
      </div>
      {mode === 'view' && (
        <div className="choices">
          {locked && (
            <button type="button" className="choice" disabled={action.busy} onClick={() => void after(action.run(() => api.unlockStaff(person.id)))}>
              Ξεκλείδωμα
            </button>
          )}
          <button type="button" className="choice" onClick={() => show('pin')}>
            Αλλαγή PIN
          </button>
          <button type="button" className="choice" onClick={() => show('rename', person.name)}>
            Μετονομασία
          </button>
          {can(role, 'eraseStaff') && (
            <button type="button" className="choice" onClick={() => { erase.clear(); setConfirmErase(true); }}>
              Οριστική διαγραφή
            </button>
          )}
        </div>
      )}
      {confirmErase && (
        <Sheet title="Οριστική διαγραφή" onClose={() => setConfirmErase(false)}>
          <p>
            Οριστική διαγραφή του/της {person.name}; Το όνομα και το PIN σβήνονται και δεν επανέρχονται. Τα κλεισίματα
            που υπέβαλε μένουν στο ιστορικό ως «Διαγραμμένος υπάλληλος».
          </p>
          <div className="sheet-actions">
            <button type="button" className="btn btn-text" onClick={() => setConfirmErase(false)}>
              Άκυρο
            </button>
            <button type="button" className="btn btn-primary" disabled={erase.busy} onClick={() => void doErase()}>
              Διαγραφή
            </button>
          </div>
          <ErrorText state={erase.state} />
        </Sheet>
      )}
      {mode === 'rename' && (
        <form className="row" onSubmit={saveName} noValidate>
          <input className="field text" aria-label={`Νέο όνομα ${person.name}`} placeholder="Όνομα" value={text} onChange={(e) => setText(e.target.value)} />
          <button type="submit" className="btn btn-primary" aria-label="Αποθήκευση ονόματος" disabled={action.busy}>
            OK
          </button>
          <button type="button" className="btn btn-text" onClick={() => show('view')}>
            Άκυρο
          </button>
        </form>
      )}
      {mode === 'pin' && (
        <>
          <form className="row" onSubmit={savePin} noValidate>
            <input className="field" aria-label={`Νέο PIN ${person.name}`} placeholder="Νέο PIN" type="password" inputMode="numeric" autoComplete="off" maxLength={PIN_LENGTH} value={text} onChange={(e) => setText(e.target.value)} />
            <button type="submit" className="btn btn-primary" aria-label="Αποθήκευση PIN" disabled={action.busy}>
              OK
            </button>
            <button type="button" className="btn btn-text" onClick={() => show('view')}>
              Άκυρο
            </button>
          </form>
          <p className="row-hint">Θα αποσυνδεθεί από το ταμείο και θα ξαναμπεί με το νέο PIN.</p>
        </>
      )}
      <ErrorText state={action.state} />
    </fieldset>
  );
}

export function OwnerStaffScreen({ api, shopId, now, role, shopName, redirectBase }: Props) {
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [name, setName] = useState('');
  const [pin, setPin] = useState('');
  const add = useAction();

  const reload = useCallback(async () => {
    const r = await api.listStaff(shopId);
    setLoad(r.ok ? { status: 'ready', staff: r.data } : { status: 'error', message: ownerErrorMessage(r.error) });
  }, [api, shopId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const n = checkName(name, STAFF_NAME_MAX);
    if (!n.ok) return add.fail(nameProblemMessage(n.problem, STAFF_NAME_MAX));
    if (!isPin(pin)) return add.fail(PIN_HINT);
    const r = await add.run(() => api.createStaff(shopId, n.value, pin));
    if (r.ok) {
      setName('');
      setPin('');
      await reload();
    }
  };

  return (
    <>
      {load.status === 'loading' && <p className="notice-soft">Φόρτωση…</p>}
      {load.status === 'error' && (
        <Card>
          <p className="form-error" role="alert">
            {load.message}
          </p>
          <button type="button" className="btn btn-text" onClick={() => void reload()}>
            Ξανά
          </button>
        </Card>
      )}
      {load.status === 'ready' && load.staff.length === 0 && <p className="notice-soft">Δεν υπάρχει ακόμα προσωπικό.</p>}
      {load.status === 'ready' && load.staff.map((p) => <StaffEditor key={p.id} api={api} person={p} now={now} role={role} onChanged={() => void reload()} />)}
      <Card title="Νέο άτομο">
        <form className="form" onSubmit={submit} noValidate>
          <input className="text-field" aria-label="Όνομα νέου ατόμου" placeholder="Όνομα" value={name} onChange={(e) => setName(e.target.value)} />
          <input className="text-field" aria-label="PIN νέου ατόμου" placeholder={`PIN (${PIN_LENGTH} ψηφία)`} type="password" inputMode="numeric" autoComplete="off" maxLength={PIN_LENGTH} value={pin} onChange={(e) => setPin(e.target.value)} />
          <p className="notice-soft">Πες το PIN στο άτομο — δεν εμφανίζεται ξανά.</p>
          <button type="submit" className="btn btn-primary" disabled={add.busy}>
            Προσθήκη
          </button>
          <ErrorText state={add.state} />
        </form>
      </Card>
      {can(role, 'manageMembers') && shopName !== undefined && redirectBase !== undefined && (
        <MembersCard api={api} shopId={shopId} shopName={shopName} redirectBase={redirectBase} />
      )}
    </>
  );
}
