import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, ApiError, SIGN_IN_ERRORS } from '../api.js';
import { Button, Copy, ErrorNote, Field, Loading, TIMEZONES } from '../ui.jsx';
import { BrandMark, useBranding } from '../branding.jsx';

const STEPS = ['Company', 'Sign-in', 'Admin account'];

export default function Setup() {
  const { branding } = useBranding();
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  // A failed sign-in from the admin step comes back here (server/src/api/auth.js) with ?error=.
  const signInError = params.get('error');
  const [status, setStatus] = useState(null);
  const [current, setCurrent] = useState(null);
  const [error, setError] = useState(null);
  const [step, setStepRaw] = useState(0);
  const [reached, setReached] = useState(0);
  const setStep = (n) => { setStepRaw(n); setReached((r) => Math.max(r, n)); };

  useEffect(() => {
    (async () => {
      try {
        setStatus(await api('/api/setup/status'));
        if (!token) throw new ApiError(403, { message: SIGN_IN_ERRORS.setup_link_invalid });
        const check = await api('/api/setup/check', { method: 'POST', body: { token } });
        setCurrent(check);
        // A rejected client means the saved credentials are wrong: open the sign-in step to fix them.
        if (check.company.name) setStep(signInError === 'client_rejected' || !Object.values(check.login).some((l) => l.enabled && l.secretSet) ? 1 : 2);
      } catch (e) {
        setError(e);
      }
    })();
  }, [token]);

  if (error) {
    return (
      <div className="center-page">
        <div className="auth-card">
          <BrandMark />
          <h1>Setup link problem</h1>
          <ErrorNote error={error} />
          <pre className="code-block">docker compose exec app npm run setup-link</pre>
        </div>
      </div>
    );
  }
  if (!status || !current) return <Loading />;

  return (
    <div className="center-page">
      <div className="wizard">
        <div className="wizard-head">
          <BrandMark />
          <div>
            <h1>{current.complete ? 'Recover access' : `Set up ${branding.productName}`}</h1>
            <p className="muted">{current.complete ? 'Fix sign-in, then sign in through this link to become an admin.' : 'Three steps and your team can sign in.'}</p>
          </div>
        </div>
        <ol className="steps">
          {STEPS.map((s, i) => (
            <li key={s} className={i === step ? 'active' : i < reached || (i < step) ? 'done' : ''}>
              <button type="button" onClick={() => i <= reached && setStep(i)} disabled={i > reached}>
                <span className="step-num">{i !== step && i < reached ? '✓' : i + 1}</span>{s}
              </button>
            </li>
          ))}
        </ol>
        {signInError && <div className="note note-error">Sign-in did not finish. {SIGN_IN_ERRORS[signInError] || 'Try again.'}</div>}
        {step === 0 && <CompanyStep token={token} initial={current.company} onDone={(company) => { setCurrent({ ...current, company }); setStep(1); }} />}
        {step === 1 && <LoginStep token={token} status={status} initial={current.login} onDone={(provider, signInUrl) => { setCurrent({ ...current, provider, signInUrl }); setStep(2); }} />}
        {step === 2 && <AdminStep token={token} status={status} current={current} />}
      </div>
    </div>
  );
}

function CompanyStep({ token, initial, onDone }) {
  const [form, setForm] = useState({
    name: initial.name || '',
    timezone: initial.timezone !== 'UTC' ? initial.timezone : Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    description: initial.description || '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api('/api/setup/company', { method: 'POST', body: { token, ...form } });
      onDone(form);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };
  const f = error?.fields || {};
  return (
    <form className="stack" onSubmit={submit}>
      <Field label="Company name" error={f['company.name']}>
        <input autoFocus value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Acme Inc." />
      </Field>
      <Field label="Time zone" hint="Weeks and seasons close in this time zone." error={f['company.timezone']}>
        <select value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })}>
          {TIMEZONES.map((tz) => <option key={tz}>{tz}</option>)}
        </select>
      </Field>
      <Field label="What does the company do?" hint="Optional. The AI judges read this to decide what counts as impact. You can change it later." error={f['company.description']}>
        <textarea rows={4} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="We build ... for ..." />
      </Field>
      {error && !Object.keys(f).length && <ErrorNote error={error} />}
      <div className="row-end"><Button busy={busy}>Continue</Button></div>
    </form>
  );
}

function LoginStep({ token, status, initial, onDone }) {
  const [provider, setProvider] = useState(Object.entries(initial).find(([, v]) => v.enabled)?.[0] || 'google');
  const [clientId, setClientId] = useState(initial[provider]?.clientId || '');
  const [clientSecret, setClientSecret] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const def = status.providers.find((p) => p.id === provider);
  const secretSet = initial[provider]?.secretSet;

  const pick = (id) => {
    setProvider(id);
    setClientId(initial[id]?.clientId || '');
    setClientSecret('');
    setError(null);
  };
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await api('/api/setup/login', { method: 'POST', body: { token, provider, clientId, clientSecret } });
      onDone(provider, r.signInUrl);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };
  const f = error?.fields || {};
  return (
    <form className="stack" onSubmit={submit}>
      <div className="choice-row">
        {status.providers.map((p) => (
          <button type="button" key={p.id} className={`choice${p.id === provider ? ' selected' : ''}`} onClick={() => pick(p.id)}>
            <strong>{p.label}</strong>
            <span className="muted small">{p.id === 'google' ? 'Google Workspace accounts' : 'GitHub accounts'}</span>
          </button>
        ))}
      </div>
      <div className="note">
        <p>Create an OAuth client in the <a href={def.consoleUrl} target="_blank" rel="noreferrer">{def.label} console</a>{provider === 'google' ? ' (type "Web application"; for Workspace, set the consent screen to Internal)' : ' (New OAuth App)'} and use this callback URL:</p>
        <Copy value={def.callbackUrl} />
      </div>
      <Field label="Client ID" error={f.clientId || f[`auth.${provider}.clientId`]}>
        <input value={clientId} onChange={(e) => setClientId(e.target.value)} autoComplete="off" />
      </Field>
      <Field label="Client secret" hint={secretSet ? 'Already saved. Leave empty to keep it.' : 'Stored encrypted. It is never shown again.'} error={f.clientSecret}>
        <input type="password" value={clientSecret} onChange={(e) => setClientSecret(e.target.value)} autoComplete="new-password" />
      </Field>
      {error && !Object.keys(f).length && <ErrorNote error={error} />}
      <div className="row-end"><Button busy={busy}>Continue</Button></div>
    </form>
  );
}

function AdminStep({ token, status, current }) {
  const provider = current.provider || Object.entries(current.login).find(([, v]) => v.enabled && v.secretSet)?.[0];
  const label = status.providers.find((p) => p.id === provider)?.label;
  const { branding } = useBranding();
  const [email, setEmail] = useState('');
  const [error, setError] = useState(null);
  const devSignIn = async (e) => {
    e.preventDefault();
    try {
      const r = await api('/api/auth/dev', { method: 'POST', body: { email, setup: token } });
      window.location.assign(r.redirect);
    } catch (err) {
      setError(err);
    }
  };
  return (
    <div className="stack">
      <p>Sign in with the account you will administer {branding.productName} with. It becomes the first admin, and this setup link stops working.</p>
      {provider && (
        <a className="btn btn-primary btn-lg" href={`/auth/login/${provider}?setup=${encodeURIComponent(token)}`}>Sign in with {label}</a>
      )}
      <p className="muted small">If {label} shows an error, go back and check the client ID, secret and callback URL.</p>
      {status.devLogin && (
        <form className="dev-login" onSubmit={devSignIn}>
          <span className="badge badge-warn">Dev login</span>
          <input type="email" required placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
          <Button kind="secondary">Sign in without OAuth</Button>
        </form>
      )}
      <ErrorNote error={error} />
    </div>
  );
}
