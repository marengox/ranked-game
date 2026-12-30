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
  wrong_account: 'You selected a different Google account. Try again with the email shown for the account you want to reconnect.',
  account_exists: 'That Google account is already linked. Choose a different account.',
  connection_changed: 'This Google connection changed while you were working. Check your accounts and try again.',
  no_verified_email: 'That account has no verified email address.',
  provider_error: 'The provider returned an error. Try again, or ask your admin to check the connector.',
  expired: 'The connection expired. Connect again.',
  hosted_failed: 'The sign-in did not finish. Try again.',
};
const CONNECTS = ['oauth', 'hosted'];
// A hosted login reports the account to the server on its own, just before or after the player is sent back here.
const HOSTED_POLL_MS = 2000;
const HOSTED_POLLS = 15;

// Both member pages keep a place for the primary even when only extra Gmail accounts remain.
export function connectionRows(connections) {
  return connections.flatMap((c) => {
    if (!c.accounts) return [{ c, conn: c.connection, label: c.label, target: c.id }];
    const primary = c.accounts.find((account) => account.primary);
    const extras = c.accounts.filter((account) => !account.primary);
    return [primary, ...extras].map((conn) => ({
      c, conn,
      label: conn && !conn.primary ? 'Gmail only (read-only)' : 'Google · Primary',
      email: conn?.email || conn?.label,
      target: conn ? `google?connection=${conn.id}` : 'google',
    }));
  });
}

export function ConnectionBadge({ conn }) {
  if (!conn) return <Badge>Not connected</Badge>;
  return conn.status === 'error' ? <Badge tone="warn">Needs attention</Badge> : <Badge tone="accent">Connected</Badge>;
}

function ConnectLink({ ready, target, label, children }) {
  return ready
    ? <a className="btn btn-secondary" href={`/connect/${target}`} aria-label={label}>{children}</a>
    : <Button kind="secondary" disabled aria-label={label} title="Your admin has not finished setting up this connector">{children}</Button>;
}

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
  const disconnect = async ({ c, conn, email, target }) => {
    const note = conn.primary && c.accounts?.length > 1 ? ' Your other Gmail accounts stay connected. None will become primary.' : '';
    if (!window.confirm(`Disconnect ${email || c.label}? ${productName} stops reading it.${note}`)) return;
    setBusy(target);
    try {
      set(await api(`/api/me/connections/${target}`, { method: 'DELETE' }));
      await refresh();
      toast(c.accounts ? (conn.primary ? 'Primary Google account disconnected' : 'Gmail account disconnected') : `${c.label} disconnected`);
    } catch (err) {
      toast(Object.hasOwn(CONNECT_ERRORS, err.code) ? CONNECT_ERRORS[err.code] : err.message, 'error');
      if (err.code === 'connection_changed') reload();
    } finally { setBusy(null); }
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
      {failed && <div className="note note-error" role="alert">{Object.hasOwn(CONNECT_ERRORS, failed) ? CONNECT_ERRORS[failed] : 'The connection failed.'}</div>}
      {loading && !data ? <Loading /> : error ? <ErrorNote error={error} /> : data.connections.length === 0 ? (
        <p className="muted small">Nothing to connect yet. Your admin turns connectors on in the admin dashboard.</p>
      ) : (
        <ul className="list">
          {connectionRows(data.connections).map((row) => {
            const { c, conn, label, email, target } = row;
            const primaryRow = c.accounts && (!conn || conn.primary);
            const gmailOff = c.accounts && conn && !conn.primary && !c.canAdd;
            const lastSync = when(conn?.lastSyncAt);
            return (
              <li key={target} className={c.accounts ? 'list-row google-account' : 'list-row'}>
                <div className="stack-tight">
                  <div className="row wrap">
                    <strong>{label}</strong>
                    <ConnectionBadge conn={conn} />
                  </div>
                  {c.privacy && (!c.accounts || primaryRow) && <div className="muted small">{c.privacy}</div>}
                  {primaryRow && <div className="muted small">Calendar, Meet and Drive use only the primary account when enabled.</div>}
                  {conn && (
                    <div className="muted small">
                      {(email || conn.label) && <>As <strong>{email || conn.label}</strong>. </>}
                      {!c.accounts && conn.scopes?.length > 0 && <>Access: {conn.scopes.join(', ')}. </>}
                      {lastSync ? <>Last sync {lastSync}.</> : <>Not synced yet.</>}
                    </div>
                  )}
                  {c.accounts && conn?.scopes?.length > 0 && (
                    <details className="muted small"><summary>Access</summary>{conn.scopes.join(', ')}</details>
                  )}
                  {gmailOff ? <div className="muted small">Gmail sync is turned off by your admin.</div>
                    : c.id === 'google' && conn?.status === 'error'
                    ? <div className="field-error" role="alert">Reconnect {email || 'Google'} so {productName} can sync your activity and award points.</div>
                    : conn?.lastError && <div className="field-error">{conn.lastError}</div>}
                  {!conn && c.kind === 'identity' && <IdentityForm c={c} onDone={set} />}
                  {!conn && c.kind === 'oauth' && c.scopes?.length > 0 && <div className="muted small">Asks for: {c.scopes.join(', ')}</div>}
                  {c.canAdd && conn?.primary && (
                    <div className="row wrap">
                      <ConnectLink ready={c.ready} target="google?add=1">Add Gmail account</ConnectLink>
                      <span className="muted small">Extra accounts provide read-only Gmail access.</span>
                    </div>
                  )}
                </div>
                <div className="row wrap">
                  {conn && (
                    <Button kind="ghost" busy={busy === target} disabled={busy !== null}
                      aria-label={email ? `Disconnect ${email}` : undefined} onClick={() => disconnect(row)}>Disconnect</Button>
                  )}
                  {!gmailOff && CONNECTS.includes(c.kind) && (c.accounts || !conn || conn.status === 'error') && (
                    <ConnectLink ready={c.ready} target={target} label={email ? `Reconnect ${email}` : primaryRow ? 'Connect primary Google account' : undefined}>
                      {conn ? 'Reconnect' : 'Connect'}
                    </ConnectLink>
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
