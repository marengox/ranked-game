import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useSession } from '../session.jsx';
import { api } from '../api.js';
import { Badge, Button, Card, ErrorNote, Loading, useResource, useToast } from '../ui.jsx';

const when = (d) => (d ? new Date(d).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : null);
const CONNECT_ERRORS = {
  state_mismatch: 'The connection took too long or was opened in another tab. Try again.',
  cancelled: 'The connection was cancelled.',
  connector_unavailable: 'That connector is not available.',
  connector_not_configured: 'Your admin has not finished setting up this connector yet.',
  already_connected: 'That account is already connected by someone else.',
  no_verified_email: 'That account has no verified email address.',
  provider_error: 'The provider returned an error. Try again, or ask your admin to check the connector.',
  expired: 'The connection expired. Connect again.',
  hosted_failed: 'The sign-in did not finish. Try again.',
};
const CONNECTS = ['oauth', 'hosted'];
// A hosted login reports the account to the server on its own, just before or after the player is sent back here.
const HOSTED_POLL_MS = 2000;
const HOSTED_POLLS = 15;

function IdentityForm({ c, onDone }) {
  const toast = useToast();
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const link = async (body, kind) => {
    setBusy(kind);
    setError(null);
    try { onDone(await api(`/api/me/connections/${c.id}`, { method: 'POST', body })); toast(`${c.label} linked`); } catch (err) { setError(err); } finally { setBusy(null); }
  };
  return (
    <form className="stack-tight" onSubmit={(e) => { e.preventDefault(); link({ value }, 'value'); }}>
      {c.manualLink && <div className="row">
        <input aria-label={c.fieldLabel} value={value} placeholder={c.placeholder || c.fieldLabel} onChange={(e) => setValue(e.target.value)} />
        <Button type="submit" kind="secondary" busy={busy === 'value'} disabled={!value.trim()}>Link</Button>
      </div>}
      {c.verify && <div className="stack-tight">
        <div><a className="btn btn-secondary" href={`/auth/login/${c.verify}?link=1`}>Verify with {c.label}</a></div>
        <span className="muted small">Sign in to {c.label} once to prove the account is yours; it is linked here straight after.</span>
      </div>}
      {c.fromSignIn && <div><Button type="button" kind="ghost" busy={busy === 'signin'} onClick={() => link({ fromSignIn: true }, 'signin')}>Use the {c.label} account I sign in with</Button></div>}
      {error && <span className="field-error">{error.fields?.value || error.fields?.fromSignIn || error.message}</span>}
    </form>
  );
}

export default function ConnectedAccounts({ productName }) {
  const { refresh } = useSession();
  const { data, error, loading, set, reload } = useResource('/api/me/connections');
  const [params] = useSearchParams();
  const toast = useToast();
  const [busy, setBusy] = useState(null);
  const disconnect = async (c) => {
    if (!window.confirm(`Disconnect ${c.label}? ${productName} stops reading it.`)) return;
    setBusy(c.id);
    try { set(await api(`/api/me/connections/${c.id}`, { method: 'DELETE' })); await refresh(); toast(`${c.label} disconnected`); } catch (err) { toast(err.message, 'error'); } finally { setBusy(null); }
  };
  const failed = params.get('error');
  const connected = params.get('connected');
  // Back from verifying an account (/auth/login/<provider>?link=1): link it to that provider's connector once.
  const verified = params.get('verified');
  const linkedOnce = useRef(false);
  useEffect(() => {
    if (!verified || !data || linkedOnce.current) return;
    const c = data.connections.find((x) => x.kind === 'identity' && x.fromSignIn === verified && !x.connection);
    if (!c) return;
    linkedOnce.current = true;
    api(`/api/me/connections/${c.id}`, { method: 'POST', body: { fromSignIn: true } })
      .then((next) => { set(next); toast(`${c.label} linked`); })
      .catch((err) => toast(err.message, 'error'));
  }, [verified, data, set, toast]);
  const pending = connected && data?.connections.find((c) => c.id === connected && c.kind === 'hosted' && !c.connection);
  const polls = useRef(0);
  useEffect(() => {
    if (!pending || polls.current >= HOSTED_POLLS) return undefined;
    const timer = setTimeout(() => { polls.current += 1; reload(); }, HOSTED_POLL_MS);
    return () => clearTimeout(timer);
  }, [pending, data, reload]);
  return (
    <Card title="Connected accounts" description={`Connect the accounts your work happens in. ${productName} only reads; you can disconnect at any time.`}>
      {connected && <div className="note">{pending ? (polls.current >= HOSTED_POLLS ? 'Still waiting for the connection to finish. Refresh in a minute, or connect again.' : 'Finishing the connection…') : 'Connected.'}</div>}
      {failed && <div className="note note-error">{CONNECT_ERRORS[failed] || 'The connection failed.'}</div>}
      {loading && !data ? <Loading /> : error ? <ErrorNote error={error} /> : data.connections.length === 0 ? (
        <p className="muted small">Nothing to connect yet. Your admin turns connectors on in the admin dashboard.</p>
      ) : (
        <ul className="list">
          {data.connections.map((c) => {
            const conn = c.connection;
            return (
              <li key={c.id} className="list-row">
                <div className="stack-tight">
                  <div className="row">
                    <strong>{c.label}</strong>
                    {conn ? (conn.status === 'error' ? <Badge tone="warn">Needs attention</Badge> : <Badge tone="accent">Connected</Badge>) : <Badge>Not connected</Badge>}
                  </div>
                  {c.privacy && <div className="muted small">{c.privacy}</div>}
                  {conn && (
                    <div className="muted small">
                      {conn.label && <>As <strong>{conn.label}</strong>. </>}
                      {conn.scopes?.length > 0 && <>Access: {conn.scopes.join(', ')}. </>}
                      {when(conn.lastSyncAt) ? <>Last sync {when(conn.lastSyncAt)}.</> : <>Not synced yet.</>}
                    </div>
                  )}
                  {c.id === 'google' && conn?.status === 'error'
                    ? <div className="field-error" role="alert">Reconnect Google so Ranked can sync your activity and award points.</div>
                    : conn?.lastError && <div className="field-error">{conn.lastError}</div>}
                  {!conn && c.kind === 'identity' && <IdentityForm c={c} onDone={set} />}
                  {!conn && c.kind === 'oauth' && c.scopes.length > 0 && <div className="muted small">Asks for: {c.scopes.join(', ')}</div>}
                </div>
                <div className="row">
                  {conn && <Button kind="ghost" busy={busy === c.id} onClick={() => disconnect(c)}>Disconnect</Button>}
                  {CONNECTS.includes(c.kind) && (!conn || conn.status === 'error') && (
                    c.ready
                      ? <a className="btn btn-secondary" href={`/connect/${c.id}`}>{conn ? 'Reconnect' : 'Connect'}</a>
                      : <Button kind="secondary" disabled title="Your admin has not finished setting up this connector">Connect</Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
