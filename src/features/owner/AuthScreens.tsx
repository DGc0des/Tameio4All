import { useState, type FormEvent } from 'react';
import { authRedirectUrl, type AuthLink } from '../../app/authRedirect';
import type { OwnerApi, SessionInfo } from '../../data/remote/ownerApi';
import { Card } from '../../ui/Card';
import { isEmail, PASSWORD_MIN } from './model/limits';
import { ErrorText, OwnerHeader, type OwnerNavigate } from './OwnerUi';
import { useAction } from './useAction';

/** A paired phone is an anonymous session; signing in here would silently unpair it. */
function AnonymousWarning({ confirmed, onChange }: { confirmed: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="notice" role="note">
      <p>Αυτή η συσκευή είναι συνδεδεμένη ως ταμείο — αν συνδεθείς με λογαριασμό θα αποσυνδεθεί από το κατάστημα.</p>
      <label className="check">
        <input type="checkbox" checked={confirmed} onChange={(e) => onChange(e.target.checked)} />
        Κατάλαβα, να αποσυνδεθεί το ταμείο
      </label>
    </div>
  );
}

interface AuthProps {
  api: OwnerApi;
  session: SessionInfo | null;
  navigate: OwnerNavigate;
}

/** The person came from an invite link: without this the form looks unrelated to it. */
function InviteNotice() {
  return (
    <p className="notice-soft" role="note">
      Έχεις μια πρόσκληση σε κατάστημα. Συνδέσου ή φτιάξε λογαριασμό με το email που την έλαβε για να τη δεις.
    </p>
  );
}

export function LoginScreen({ api, session, navigate, invited, onSignedIn, onExit }: AuthProps & { invited: boolean; onSignedIn: () => void; onExit: () => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const action = useAction();
  const phone = session?.anonymous === true;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!isEmail(email.trim())) return action.fail('Γράψε ένα έγκυρο email.');
    if (password === '') return action.fail('Γράψε τον κωδικό σου.');
    const r = await action.run(() => api.signIn(email.trim(), password));
    if (r.ok) onSignedIn();
  };

  return (
    <div className="app">
      <OwnerHeader title="Σύνδεση" onBack={onExit} backLabel="← Ταμείο" />
      <main className="page">
        {invited && <InviteNotice />}
        {phone && <AnonymousWarning confirmed={confirmed} onChange={setConfirmed} />}
        <Card>
          <form className="form" onSubmit={submit} noValidate>
            <label className="labeled">
              Email
              <input className="text-field" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <label className="labeled">
              Κωδικός
              <input className="text-field" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </label>
            <button type="submit" className="btn btn-primary" disabled={action.busy || (phone && !confirmed)}>
              Σύνδεση
            </button>
            <ErrorText state={action.state} />
          </form>
        </Card>
        <div className="links">
          <button type="button" className="link" onClick={() => navigate({ name: 'signup' })}>
            Νέος λογαριασμός
          </button>
          <button type="button" className="link" onClick={() => navigate({ name: 'forgot' })}>
            Ξέχασα τον κωδικό
          </button>
        </div>
      </main>
    </div>
  );
}

export function SignupScreen({ api, session, navigate, invited, redirectBase }: AuthProps & { invited: boolean; redirectBase: string }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const action = useAction();
  const phone = session?.anonymous === true;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const address = email.trim();
    if (!isEmail(address)) return action.fail('Γράψε ένα έγκυρο email.');
    if (password.length < PASSWORD_MIN) return action.fail(`Ο κωδικός θέλει τουλάχιστον ${PASSWORD_MIN} χαρακτήρες.`);
    if (password !== repeat) return action.fail('Οι δύο κωδικοί δεν ταιριάζουν.');
    const r = await action.run(() => api.signUp(address, password, authRedirectUrl(redirectBase, 'signup')));
    if (r.ok) setSentTo(address);
  };

  return (
    <div className="app">
      <OwnerHeader title="Νέος λογαριασμός" onBack={() => navigate({ name: 'login' })} />
      <main className="page">
        {sentTo !== null ? (
          <Card>
            <p className="form-ok">
              Σου στείλαμε email επιβεβαίωσης στο {sentTo}. Άνοιξε τον σύνδεσμο σε αυτή τη συσκευή και σε αυτόν τον browser.
              Αν έχεις ήδη λογαριασμό με αυτό το email, συνδέσου.
            </p>
          </Card>
        ) : (
          <>
            {invited && <InviteNotice />}
            {phone && <AnonymousWarning confirmed={confirmed} onChange={setConfirmed} />}
            <Card>
              <form className="form" onSubmit={submit} noValidate>
                <label className="labeled">
                  Email
                  <input className="text-field" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
                </label>
                <label className="labeled">
                  Κωδικός
                  <input className="text-field" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
                </label>
                <label className="labeled">
                  Επανάληψη κωδικού
                  <input className="text-field" type="password" autoComplete="new-password" value={repeat} onChange={(e) => setRepeat(e.target.value)} />
                </label>
                <button type="submit" className="btn btn-primary" disabled={action.busy || (phone && !confirmed)}>
                  Δημιουργία λογαριασμού
                </button>
                <ErrorText state={action.state} />
              </form>
            </Card>
          </>
        )}
      </main>
    </div>
  );
}

export function ForgotScreen({ api, navigate, redirectBase }: Omit<AuthProps, 'session'> & { redirectBase: string }) {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const action = useAction();

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!isEmail(email.trim())) return action.fail('Γράψε ένα έγκυρο email.');
    const r = await action.run(() => api.sendReset(email.trim(), authRedirectUrl(redirectBase, 'recovery')));
    if (r.ok) setSent(true);
  };

  return (
    <div className="app">
      <OwnerHeader title="Ξέχασα τον κωδικό" onBack={() => navigate({ name: 'login' })} />
      <main className="page">
        <Card>
          {sent ? (
            <p className="form-ok">Αν υπάρχει λογαριασμός με αυτό το email, στάλθηκε σύνδεσμος. Άνοιξέ τον σε αυτή τη συσκευή.</p>
          ) : (
            <form className="form" onSubmit={submit} noValidate>
              <label className="labeled">
                Email
                <input className="text-field" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
              </label>
              <button type="submit" className="btn btn-primary" disabled={action.busy}>
                Αποστολή συνδέσμου
              </button>
              <ErrorText state={action.state} />
            </form>
          )}
        </Card>
      </main>
    </div>
  );
}

export function ResetScreen({ api, onDone }: { api: OwnerApi; onDone: () => void }) {
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const action = useAction();

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (password.length < PASSWORD_MIN) return action.fail(`Ο κωδικός θέλει τουλάχιστον ${PASSWORD_MIN} χαρακτήρες.`);
    if (password !== repeat) return action.fail('Οι δύο κωδικοί δεν ταιριάζουν.');
    const r = await action.run(() => api.updatePassword(password));
    if (r.ok) onDone();
  };

  return (
    <div className="app">
      <OwnerHeader title="Νέος κωδικός" />
      <main className="page">
        <Card>
          <form className="form" onSubmit={submit} noValidate>
            <label className="labeled">
              Νέος κωδικός
              <input className="text-field" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </label>
            <label className="labeled">
              Επανάληψη κωδικού
              <input className="text-field" type="password" autoComplete="new-password" value={repeat} onChange={(e) => setRepeat(e.target.value)} />
            </label>
            <button type="submit" className="btn btn-primary" disabled={action.busy}>
              Αποθήκευση
            </button>
            <ErrorText state={action.state} />
          </form>
        </Card>
      </main>
    </div>
  );
}

export interface LinkProblem {
  link: AuthLink;
  /** refused: the link itself was refused (expired, used). code: accepted, but no session here. network: no connection. */
  reason: 'refused' | 'code' | 'network';
}

/** The one-time code cannot be tried again after any failure, so every case offers the way that works. */
const LINK_PROBLEM: Record<AuthLink, Record<LinkProblem['reason'], { title: string; hint: string }>> = {
  signup: {
    refused: {
      title: 'Ο σύνδεσμος δεν λειτούργησε.',
      hint: 'Μπορεί να έληξε ή να χρησιμοποιήθηκε ήδη. Δοκίμασε να συνδεθείς, ή ζήτησε νέο σύνδεσμο με «Ξέχασα τον κωδικό» — επιβεβαιώνει ξανά και το email σου.',
    },
    code: {
      title: 'Το email σου μάλλον επιβεβαιώθηκε ήδη — συνδέσου με τον κωδικό σου.',
      hint: 'Ο σύνδεσμος ανοίγει τον λογαριασμό μόνο μία φορά, στη συσκευή και τον browser όπου έκανες την εγγραφή.',
    },
    network: {
      title: 'Δεν υπήρχε σύνδεση στο internet όταν άνοιξε ο σύνδεσμος.',
      hint: 'Το email σου μάλλον επιβεβαιώθηκε. Μόλις έχεις σύνδεση, συνδέσου με τον κωδικό σου.',
    },
  },
  recovery: {
    refused: {
      title: 'Ο σύνδεσμος δεν λειτούργησε.',
      hint: 'Μπορεί να έληξε ή να χρησιμοποιήθηκε ήδη. Ζήτησε νέο και άνοιξέ τον στη συσκευή και τον browser όπου τον ζήτησες.',
    },
    code: {
      title: 'Ο σύνδεσμος δεν λειτούργησε.',
      hint: 'Μπορεί να έληξε ή να χρησιμοποιήθηκε ήδη. Ζήτησε νέο και άνοιξέ τον στη συσκευή και τον browser όπου τον ζήτησες.',
    },
    network: {
      title: 'Δεν υπήρχε σύνδεση στο internet όταν άνοιξε ο σύνδεσμος.',
      hint: 'Ο σύνδεσμος δεν ξαναχρησιμοποιείται. Μόλις έχεις σύνδεση, ζήτησε νέο.',
    },
  },
};

export function LinkErrorScreen({ problem, onLogin, onResend }: { problem: LinkProblem; onLogin: () => void; onResend: () => void }) {
  const { title, hint } = LINK_PROBLEM[problem.link][problem.reason];
  const login = { label: 'Σύνδεση', go: onLogin };
  const resend = { label: 'Νέος σύνδεσμος', go: onResend };
  const [secondary, primary] = problem.link === 'signup' ? [resend, login] : [login, resend];
  return (
    <div className="app">
      <OwnerHeader title="Σύνδεσμος email" />
      <main className="page">
        <Card>
          <p>{title}</p>
          <p className="notice-soft">{hint}</p>
          <div className="sheet-actions">
            <button type="button" className="btn btn-text" onClick={secondary.go}>
              {secondary.label}
            </button>
            <button type="button" className="btn btn-primary" onClick={primary.go}>
              {primary.label}
            </button>
          </div>
        </Card>
      </main>
    </div>
  );
}
