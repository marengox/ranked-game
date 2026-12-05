import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../../api.js';
import { Button, Card, Copy, ErrorNote, Field, Loading, useResource, useToast } from '../../ui.jsx';

const when = (d) => (d ? new Date(d).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'never');
const REPO = 'https://github.com/marengox/ranked-game/blob/main/';

const listOf = (text) => text.split('\n').map((s) => s.trim()).filter(Boolean);

// One item per line. The textarea keeps its own text: rebuilding it from the parsed list on every keystroke would drop
// the empty line a new item starts on, so Enter could never add one. Outside changes (a save, a reset) still show.
function ListInput({ value, placeholder, onChange }) {
  const list = value ?? [];
  const [text, setText] = useState(() => list.join('\n'));
  useEffect(() => {
    setText((current) => (JSON.stringify(listOf(current)) === JSON.stringify(list) ? current : list.join('\n')));
  }, [JSON.stringify(list)]);
  return <textarea rows={3} value={text} placeholder={placeholder} onChange={(e) => { setText(e.target.value); onChange(listOf(e.target.value)); }} />;
}

function SettingInput({ def, value, onChange }) {
  if (def.input === 'boolean') {
    return <label className="check"><input type="checkbox" checked={Boolean(value)} onChange={(e) => onChange(e.target.checked)} /> {def.label}</label>;
  }
  if (def.input === 'select') {
    return <select value={value ?? ''} onChange={(e) => onChange(e.target.value)}>{def.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>;
  }
  if (def.input === 'list' && def.options) {
    const list = Array.isArray(value) ? value : [];
    return (
      <div className="stack-tight">
        {def.options.map((o) => (
          <label key={o.value} className="check">
            <input type="checkbox" checked={list.includes(o.value)} onChange={(e) => onChange(e.target.checked ? [...list, o.value] : list.filter((x) => x !== o.value))} /> {o.label}
          </label>
        ))}
      </div>
    );
  }
  if (def.input === 'list') return <ListInput value={value} placeholder={def.placeholder} onChange={onChange} />;
  if (def.input === 'number') {
    return <input type="number" value={value ?? ''} min={def.min ?? undefined} max={def.max ?? undefined} onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value))} />;
  }
  if (def.input === 'textarea') return <textarea rows={4} value={value ?? ''} placeholder={def.placeholder} onChange={(e) => onChange(e.target.value)} />;
  return <input value={value ?? ''} placeholder={def.placeholder} onChange={(e) => onChange(e.target.value)} />;
}

// Starts a guided setup flow: GitHub (or another provider) expects a form POST from the browser.
async function startFlow(id) {
  const flow = await api(`/api/admin/connectors/${id}/setup`);
  if (flow.method === 'GET') { window.location.href = flow.url; return; }
  const form = document.createElement('form');
  form.method = 'POST';
  form.action = flow.url;
  for (const [name, value] of Object.entries(flow.fields)) {
    const input = document.createElement('input');
    input.type = 'hidden';
    input.name = name;
    input.value = value;
    form.appendChild(input);
  }
  document.body.appendChild(form);
  form.submit();
}

function ConnectorCard({ connector: c, players, onSaved }) {
  const toast = useToast();
  const [player, setPlayer] = useState('');
  const [handle, setHandle] = useState('');
  const [values, setValues] = useState(c.values);
  const [secrets, setSecrets] = useState({});
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null);
  useEffect(() => { setValues(c.values); }, [c]);
  const fields = error?.fields || {};
  const dirty = JSON.stringify(values) !== JSON.stringify(c.values) || Object.values(secrets).some((v) => v);

  const run = async (kind, fn) => {
    setBusy(kind);
    setError(null);
    try { await fn(); } catch (err) { setError(err); toast(err.message, 'error'); } finally { setBusy(null); }
  };
  const patch = (body, message) => run('save', async () => {
    const r = await api(`/api/admin/connectors/${c.id}`, { method: 'PATCH', body });
    setSecrets({});
    onSaved(r);
    toast(message);
  });
  const save = (e) => {
    e.preventDefault();
    const changed = Object.fromEntries(Object.entries(values).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(c.values[k])));
    const typed = Object.fromEntries(Object.entries(secrets).filter(([, v]) => v));
    patch({ settings: changed, secrets: typed }, 'Saved');
  };
  const removeSecret = (name) => {
    if (window.confirm('Remove this secret?')) patch({ secrets: { [name]: null } }, 'Secret removed');
  };
  const test = () => run('test', async () => { setResult(await api(`/api/admin/connectors/${c.id}/test`, { method: 'POST', body: {} })); });
  const action = (a) => run(a.name, async () => { setResult(await api(`/api/admin/connectors/${c.id}/actions/${a.name}`, { method: 'POST', body: {} })); });
  const s = c.status;
  const health = result ?? s.health;

  return (
    <Card title={c.label} description={c.description}
      actions={(
        <label className="switch">
          <input type="checkbox" checked={c.enabled} disabled={busy === 'save'} onChange={(e) => patch({ enabled: e.target.checked }, e.target.checked ? `${c.label} on` : `${c.label} off`)} />
          <span>{c.enabled ? (s.health && !s.health.ok ? 'On, not working' : 'On') : 'Off'}</span>
        </label>
      )}>
      <div className="stack">
        <div className="row small muted connector-meta">
          <span>Last sync: {when(s.lastSyncAt)}</span>
          {c.user && <span>Players connected: {c.user.connected}</span>}
          {c.emits.length > 0 && <span>Scores: {c.emits.join(', ')}</span>}
          <a href={REPO + c.docsUrl} target="_blank" rel="noreferrer">Setup guide</a>
        </div>
        {(c.setup.hookUrl || c.setup.callbackUrl) && (
          <div className="stack-tight small">
            {c.setup.hookUrl && <div>Webhook URL: <Copy value={c.setup.hookUrl} /></div>}
            {c.setup.callbackUrl && <div>OAuth callback URL: <Copy value={c.setup.callbackUrl} /></div>}
          </div>
        )}
        {c.setup.flow && (
          <div className="row">
            <Button type="button" kind="secondary" onClick={() => run('flow', () => startFlow(c.id))} busy={busy === 'flow'}>{c.setup.flow.label}</Button>
            <span className="muted small">Fills in the settings below for you.</span>
          </div>
        )}
        <form className="stack" onSubmit={save}>
          {c.fields.map((def) => (
            def.input === 'boolean'
              ? <div key={def.name}><SettingInput def={def} value={values[def.name]} onChange={(v) => setValues({ ...values, [def.name]: v })} />{def.help && <div className="field-hint">{def.help}</div>}</div>
              : (
                <Field key={def.name} label={def.label} hint={def.help} error={fields[def.key] || fields[def.name]}>
                  <SettingInput def={def} value={values[def.name]} onChange={(v) => setValues({ ...values, [def.name]: v })} />
                </Field>
              )
          ))}
          {c.secrets.map((sec) => (
            <Field key={sec.name} label={sec.label} hint={sec.set ? `Saved ${when(sec.updatedAt)}. Type to replace.` : sec.help || 'Not set'} error={fields[sec.name]}>
              <div className="row">
                {sec.multiline
                  ? <textarea rows={3} value={secrets[sec.name] ?? ''} placeholder={sec.set ? '••••••••' : ''} onChange={(e) => setSecrets({ ...secrets, [sec.name]: e.target.value })} />
                  : <input type="password" autoComplete="new-password" value={secrets[sec.name] ?? ''} placeholder={sec.set ? '••••••••' : ''} onChange={(e) => setSecrets({ ...secrets, [sec.name]: e.target.value })} />}
                {sec.set && <Button type="button" kind="ghost" onClick={() => removeSecret(sec.name)}>Remove</Button>}
              </div>
            </Field>
          ))}
          {error && !Object.keys(fields).length && <ErrorNote error={error} />}
          <div className="row">
            <Button type="submit" busy={busy === 'save'} disabled={!dirty}>Save</Button>
            <Button type="button" kind="secondary" busy={busy === 'test'} onClick={test}>Test</Button>
            {c.actions.map((a) => <Button key={a.name} type="button" kind="secondary" busy={busy === a.name} onClick={() => action(a)}>{a.label}</Button>)}
          </div>
        </form>
        {c.enabled && c.user?.kind === 'identity' && <form className="stack-tight" onSubmit={(e) => {
          e.preventDefault();
          run('link', async () => {
            onSaved(await api(`/api/admin/connectors/${c.id}/players/${player}`, { method: 'POST', body: { value: handle } }));
            setHandle(''); toast('Account linked');
          });
        }}>
          <Field label="Link an account for a player (admin)" hint="Members link their own on their Connections page. Use this only when you have confirmed who owns the account.">
            <select value={player} onChange={(e) => setPlayer(e.target.value)}>
              <option value="">Select a player</option>
              {players.filter((p) => p.userId).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
          <Field label={c.user.label} error={fields.value || fields.player}><input value={handle} onChange={(e) => setHandle(e.target.value)} /></Field>
          <div><Button type="submit" kind="secondary" disabled={!player || !handle.trim()} busy={busy === 'link'}>Link account</Button></div>
        </form>}
        {health && <div className={`note${health.ok ? '' : ' note-error'}`}>{health.ok ? 'Working' : 'Not working'}{health.detail ? `: ${health.detail}` : ''}{!result && s.healthAt ? ` (checked ${when(s.healthAt)})` : ''}</div>}
        {s.errors.length > 0 && (
          <details>
            <summary className="small">Recent errors ({s.errors.length})</summary>
            <ul className="list small">
              {s.errors.map((e, i) => <li key={i} className="list-row"><span className="muted nowrap">{when(e.at)}</span> <span>{e.source ? `${e.source}: ` : ''}{e.message}</span></li>)}
            </ul>
          </details>
        )}
      </div>
    </Card>
  );
}

export default function Connectors() {
  const { data, error, loading, set } = useResource('/api/admin/connectors');
  const players = useResource('/api/admin/players');
  const [params] = useSearchParams();
  if (loading && !data) return <Loading />;
  if (error) return <ErrorNote error={error} />;
  const setup = params.get('setup'), failed = params.get('error');
  return (
    <div className="stack">
      <header className="page-head">
        <h1>Connectors</h1>
        <p className="muted">Where work comes from, for the whole team. Turn a connector on, give it credentials, and test it. Connectors only read.</p>
      </header>
      <div className="note">
        <p>Each member links their own accounts (their GitHub login, their mailbox, their handles) on their Connections page. Share this link:</p>
        <Copy value={`${window.location.origin}/me/connections`} />
        <p className="small"><Link to="/me/connections">Link your own accounts</Link></p>
      </div>
      {setup && <div className="note">Guided setup finished for {setup}. Check the settings below, then Test.</div>}
      {failed && <div className="note note-error">Guided setup did not finish ({failed}). Try again or fill in the settings by hand.</div>}
      {data.connectors.length === 0 && <p className="muted">No connectors are installed.</p>}
      {players.error && <ErrorNote error={players.error} />}
      {data.connectors.map((c) => <ConnectorCard key={c.id} connector={c} players={players.data?.players ?? []} onSaved={(r) => set({ connectors: r.connectors })} />)}
    </div>
  );
}
