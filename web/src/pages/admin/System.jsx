import { useState } from 'react';
import { api } from '../../api.js';
import { Badge, Button, Card, Copy, ErrorNote, Field, Loading, useResource, useToast } from '../../ui.jsx';

const when = (d) => (d ? new Date(d).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'never');
const duration = (s) => (s < 3600 ? `${Math.round(s / 60)} min` : s < 86400 ? `${Math.round(s / 3600)} h` : `${Math.round(s / 86400)} days`);

function Tokens() {
  const { data, error, loading, set } = useResource('/api/admin/tokens');
  const toast = useToast();
  const [form, setForm] = useState({ name: '', scopes: ['standings'] });
  const [created, setCreated] = useState(null);
  const [formError, setFormError] = useState(null);
  const [busy, setBusy] = useState(false);
  if (loading && !data) return <Loading />;
  if (error) return <ErrorNote error={error} />;
  const create = async (e) => {
    e.preventDefault();
    setBusy(true); setFormError(null);
    try {
      const r = await api('/api/admin/tokens', { method: 'POST', body: form });
      setCreated({ name: form.name, token: r.created.token });
      set(r);
      setForm({ name: '', scopes: ['standings'] });
    } catch (err) { setFormError(err); } finally { setBusy(false); }
  };
  const toggle = (s) => setForm({ ...form, scopes: form.scopes.includes(s) ? form.scopes.filter((x) => x !== s) : [...form.scopes, s] });
  const revoke = async (t) => {
    if (!window.confirm(`Revoke "${t.name}"? Anything using it stops working at once.`)) return;
    try { set(await api(`/api/admin/tokens/${t.id}`, { method: 'DELETE' })); toast('Revoked'); } catch (err) { toast(err.message, 'error'); }
  };
  const f = formError?.fields ?? {};
  return (
    <Card title="API tokens" description="Read-only tokens for integrations (bots, dashboards, scripts). Send one as Authorization: Bearer <token> to the /api/v1 endpoints its scopes allow.">
      <div className="stack">
        {created && (
          <div className="note note-warn">
            <div><strong>{created.name}</strong>: copy this token now. It is not shown again.</div>
            <Copy value={created.token} />
          </div>
        )}
        <form className="stack" onSubmit={create}>
          <Field label="Name" hint="What uses it" error={f.name}><input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Team chat bot" /></Field>
          <div className="stack">
            <span className="field-label">Scopes</span>
            {Object.entries(data.scopes).map(([s, text]) => (
              <label key={s} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 'normal' }}>
                <input type="checkbox" style={{ width: 'auto' }} checked={form.scopes.includes(s)} onChange={() => toggle(s)} /> <code>{s}</code> <span className="muted small">{text}</span>
              </label>
            ))}
            {f.scopes && <span className="field-error">{f.scopes}</span>}
          </div>
          {formError && !Object.keys(f).length && <ErrorNote error={formError} />}
          <div className="row-end"><Button busy={busy}>Create token</Button></div>
        </form>
        {data.tokens.length > 0 && (
          <table className="table">
            <thead><tr><th>Name</th><th>Token</th><th>Scopes</th><th>Created</th><th>Last used</th><th /></tr></thead>
            <tbody>
              {data.tokens.map((t) => (
                <tr key={t.id} className={t.revokedAt ? 'dim' : ''}>
                  <td><strong>{t.name}</strong>{t.revokedAt && <> <Badge>revoked</Badge></>}</td>
                  <td><code>{t.prefix}…</code></td>
                  <td>{t.scopes.join(', ')}</td>
                  <td className="small">{when(t.createdAt)}{t.createdBy ? ` by ${t.createdBy}` : ''}</td>
                  <td className="small">{when(t.lastUsedAt)}</td>
                  <td className="right">{!t.revokedAt && <Button kind="ghost" className="btn btn-ghost btn-sm" type="button" onClick={() => revoke(t)}>Revoke</Button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <details>
          <summary className="small">Example</summary>
          <pre className="code-block">{`curl -H "Authorization: Bearer rk_..." ${window.location.origin}/api/v1/standings
curl -H "Authorization: Bearer rk_..." "${window.location.origin}/api/v1/prs?player=ada&week=2026-11-13"`}</pre>
        </details>
      </div>
    </Card>
  );
}

const STAGE_LABELS = { seen: 'Message to seen', classified: 'Seen to classified', awarded: 'Classified to awarded', applied: 'Awarded to LP' };
const secs = (s) => (s === null ? '-' : s < 120 ? `${s} s` : s < 7200 ? `${Math.round(s / 6) / 10} min` : `${Math.round(s / 360) / 10} h`);

// Outreach latency: p50 and p95 per stage and from message to LP, for a chosen window.
function Latency() {
  const [range, setRange] = useState('7d');
  const { data, error, loading, reload } = useResource(`/api/admin/latency?window=${range}`);
  if (loading && !data) return <Loading />;
  if (error) return <ErrorNote error={error} />;
  const e2e = data.endToEnd;
  const actions = (
    <div className="row">
      <select value={range} onChange={(e) => setRange(e.target.value)} aria-label="Window">
        {data.windows.map((w) => <option key={w} value={w}>Last {w}</option>)}
      </select>
      <Button kind="ghost" className="btn btn-ghost btn-sm" type="button" onClick={reload}>Refresh</Button>
    </div>
  );
  return (
    <Card title="Outreach latency" description={`How long outreach takes to show up as LP, from the message to the published board. Target: p50 under ${data.targetSeconds} s.`} actions={actions}>
      <div className="stack">
        <div className="grid-3">
          <div><div className="field-label">Message to LP, p50</div><strong>{secs(e2e.p50)}</strong> {e2e.withinTarget !== null && <Badge tone={e2e.withinTarget ? 'accent' : 'warn'}>{e2e.withinTarget ? 'on target' : 'over target'}</Badge>}</div>
          <div><div className="field-label">Message to LP, p95</div><strong>{secs(e2e.p95)}</strong></div>
          <div><div className="field-label">Applied to LP</div><strong>{e2e.count}</strong> <span className="muted small">of {data.events} seen</span></div>
        </div>
        <table className="table">
          <thead><tr><th>Stage</th><th>Events</th><th>p50</th><th>p95</th></tr></thead>
          <tbody>
            {data.stages.map((s) => <tr key={s.stage}><td>{STAGE_LABELS[s.stage] ?? s.stage}</td><td>{s.count}</td><td>{secs(s.p50)}</td><td>{secs(s.p95)}</td></tr>)}
            {data.channels.map((c) => <tr key={c.channel}><td>Message to LP: <code>{c.channel}</code></td><td>{c.count}</td><td>{secs(c.p50)}</td><td>{secs(c.p95)}</td></tr>)}
          </tbody>
        </table>
        {data.catchUp > 0 && <p className="muted small">{data.catchUp} read as history (seen more than a day after the message) are left out.</p>}
      </div>
    </Card>
  );
}

export default function System() {
  const { data, error, loading, reload } = useResource('/api/admin/system');
  if (loading && !data) return <Loading />;
  if (error) return <ErrorNote error={error} />;
  const q = data.queues;
  const judges = data.health.judges;
  return (
    <div className="stack-lg">
      <div className="page-head"><h1>System</h1></div>
      <Card title="Health" actions={<Button kind="ghost" className="btn btn-ghost btn-sm" type="button" onClick={reload}>Refresh</Button>}>
        <ul className="list">
          <li className="list-row"><span>Version</span><span><code>{data.version}</code> <span className="muted small">Node {data.node}, up {duration(data.uptimeSeconds)}</span></span></li>
          <li className="list-row"><span>Database</span><span><Badge tone={data.health.database.ok ? 'accent' : 'warn'}>{data.health.database.ok ? 'ok' : 'down'}</Badge> <span className="muted small">{data.health.database.kind} · {data.health.database.latencyMs} ms</span></span></li>
          <li className="list-row"><span>Migrations</span><span>{data.migrations.pending.length ? <Badge tone="warn">{data.migrations.pending.length} pending</Badge> : <Badge tone="accent">up to date</Badge>} <span className="muted small">{data.migrations.applied.length} applied</span></span></li>
          <li className="list-row"><span>AI judges</span><span>{['gate', 'score', 'judge'].map((r) => <Badge key={r} tone={judges[r] ? 'accent' : 'warn'}>{r}: {judges[r] ? 'ready' : 'no key'}</Badge>)}</span></li>
        </ul>
      </Card>
      <Card title="Processing" description="Source jobs (connectors, raids), the judge's queues and what the game has published.">
        <div className="stack">
          <div className="grid-3">
            <div><div className="field-label">Jobs waiting</div><strong>{q.pendingJobs}</strong>{q.failingJobs > 0 && <> <Badge tone="warn">{q.failingJobs} failing</Badge></>}</div>
            <div><div className="field-label">PRs waiting for the judge</div><strong>{q.unjudgedPrs}</strong></div>
            <div><div className="field-label">Waiting for a score</div><strong>{q.scorePending}</strong></div>
            <div><div className="field-label">Notices waiting</div><strong>{q.unjudgedSignals}</strong></div>
            <div><div className="field-label">Being judged now</div><strong>{q.activeClaims}</strong></div>
            <div><div className="field-label">Open disputes</div><strong>{q.openDisputes}</strong></div>
          </div>
          {data.processing && <p className="muted small">Board version {data.processing.boardVersion}, published {data.processing.publishedVersion}; last change {when(data.processing.updatedAt)}.</p>}
          {data.jobs.length > 0 && (
            <table className="table">
              <thead><tr><th>Job</th><th>State</th><th>Attempts</th><th>Next try</th><th>Last error</th></tr></thead>
              <tbody>
                {data.jobs.map((j) => (
                  <tr key={j.key}>
                    <td><code>{j.key}</code></td>
                    <td>{j.running ? <Badge tone="accent">running</Badge> : j.pending ? <Badge tone="warn">waiting</Badge> : <Badge>done</Badge>}</td>
                    <td>{j.attempts}</td>
                    <td className="small">{j.pending ? when(j.retryAt) : '-'}</td>
                    <td className="small">{j.lastError ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </Card>
      <Latency />
      <Tokens />
    </div>
  );
}
