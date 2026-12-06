import { useEffect, useState } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { api, SIGN_IN_ERRORS } from '../api.js';
import { useSession } from '../session.jsx';
import { Button, ErrorNote, Loading } from '../ui.jsx';
import { BrandMark, useBranding } from '../branding.jsx';

// Only same-site relative paths (as the server's safeNext), so a crafted ?next= cannot send people elsewhere.
const safeNext = (next) => /^\/(?![/\\])[^\s]*$/.test(next) && next.length < 500 && next !== '/login';

export default function Login() {
  const { user } = useSession();
  const { branding } = useBranding();
  const [params] = useSearchParams();
  const [options, setOptions] = useState(null);
  const [email, setEmail] = useState('');
  const [devError, setDevError] = useState(null);
  const next = params.get('next') || '';
  const error = params.get('error');

  useEffect(() => { api('/api/auth/options').then(setOptions).catch(() => setOptions({ providers: [] })); }, []);
  // Already signed in: go where the sign-in was asked from (the game lives outside this app, so a full navigation).
  useEffect(() => { if (user && safeNext(next)) window.location.replace(next); }, [user, next]);
  if (user && safeNext(next)) return <Loading />;
  if (user) return <Navigate to={user.role === 'admin' ? '/admin' : '/me'} replace />;
  if (!options || user === undefined) return <Loading />;
  if (options.setupComplete === false && !error) return <Navigate to="/" replace />;

  const devSignIn = async (e) => {
    e.preventDefault();
    try {
      const r = await api('/api/auth/dev', { method: 'POST', body: { email } });
      window.location.assign(next || r.redirect);
    } catch (err) {
      setDevError(err);
    }
  };

  return (
    <div className="center-page">
      <div className="auth-card">
        <BrandMark />
        <h1>Sign in{options.companyName ? ` to ${options.companyName}` : ''}</h1>
        <p className="muted">{branding.productName}: your team's work, played as a game.</p>
        {error && <div className="note note-error">{SIGN_IN_ERRORS[error] || 'Sign-in failed. Try again.'}</div>}
        <div className="stack">
          {options.providers.map((p) => (
            <a key={p.id} className="btn btn-secondary btn-lg" href={`/auth/login/${p.id}${next ? `?next=${encodeURIComponent(next)}` : ''}`}>
              Continue with {p.label}
            </a>
          ))}
          {!options.providers.length && !options.devLogin && <p className="muted">No sign-in method is configured. An admin can fix this with a setup link.</p>}
        </div>
        {options.devLogin && (
          <form className="dev-login" onSubmit={devSignIn}>
            <span className="badge badge-warn">Dev login</span>
            <input type="email" required placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
            <Button kind="secondary">Sign in</Button>
          </form>
        )}
        <ErrorNote error={devError} />
      </div>
    </div>
  );
}
