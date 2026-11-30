import { useEffect, useState } from 'react';
import { api } from '../../api.js';
import { Badge, Button, Card, ErrorNote, Field, Loading, useResource, useToast } from '../../ui.jsx';

const when = (d) => (d ? new Date(d).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'never');
const KIND_LABEL = { brief: 'Brief', customers: 'Customers', document: 'Document', url: 'Web page', mcp: 'MCP server' };
const STATUS_TONE = { ok: 'accent', error: 'warn', pending: 'neutral', off: 'neutral' };
const SAMPLE_LABEL = { pr: 'Pull request', outreach: 'Outreach email', social: 'Social post' };
const fmt = (n) => Number(n).toLocaleString();

// Runs an async action with a busy flag and error state shared by a card.
function useAction() {
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const run = async (name, fn) => {
    setBusy(name);
    setError(null);
    try { return await fn(); } catch (err) { setError(err); return null; } finally { setBusy(null); }
  };
  return { busy, error, run, setError };
}

function BriefCard({ data, onState }) {
  const toast = useToast();
  const { busy, error, run } = useAction();
  const [form, setForm] = useState({ description: data.description, text: data.brief?.text ?? '', enabled: data.brief?.enabled ?? true });
  useEffect(() => setForm({ description: data.description, text: data.brief?.text ?? '', enabled: data.brief?.enabled ?? true }), [data.description, data.brief]);
  const f = error?.fields || {};
  const save = (e) => {
    e.preventDefault();
    run('save', async () => { onState(await api('/api/admin/context/brief', { method: 'PUT', body: form })); toast('Brief saved'); });
  };
  return (
    <form onSubmit={save}>
      <Card title="Company brief" description="Who you are and what counts as impact. The short description goes into every judge prompt; the longer brief is added as context, clipped to fit the budget."
        actions={<label className="switch nowrap"><input type="checkbox" checked={form.enabled} onChange={(e) => setForm({ ...form, enabled: e.target.checked })} /> Use the brief</label>}>
        <div className="stack">
          <Field label="What the company does" hint="Same field as Admin > Company." error={f['company.description']}>
            <textarea rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </Field>
          <Field label="Longer brief (optional)" hint={`Products, customers, what a win looks like. Up to ${fmt(data.limits.brief)} characters.`} error={f.text}>
            <textarea rows={8} value={form.text} onChange={(e) => setForm({ ...form, text: e.target.value })} />
          </Field>
          <ErrorNote error={error} />
          <div className="row-end"><Button busy={busy === 'save'}>Save brief</Button></div>
        </div>
      </Card>
    </form>
  );
}

function CustomersCard({ data, onState }) {
  const toast = useToast();
  const { busy, error, run } = useAction();
  const blank = { name: '', domain: '', relation: 'customer', notes: '' };
  const [draft, setDraft] = useState(blank);
  const [paste, setPaste] = useState('');
  const source = data.sources.find((s) => s.kind === 'customers');
  const f = error?.fields || {};
  const add = (e) => {
    e.preventDefault();
    run('add', async () => { onState(await api('/api/admin/context/customers', { method: 'POST', body: draft })); setDraft(blank); });
  };
  const remove = (c) => run(`del-${c.id}`, async () => onState(await api(`/api/admin/context/customers/${c.id}`, { method: 'DELETE' })));
  const change = (c, patch) => run(`edit-${c.id}`, async () => onState(await api(`/api/admin/context/customers/${c.id}`, { method: 'PATCH', body: patch })));
  const importLines = () => run('import', async () => {
    const r = await api('/api/admin/context/customers/import', { method: 'POST', body: { text: paste } });
    onState(r);
    setPaste('');
    toast(`${r.result.added} added, ${r.result.updated} updated`);
  });
  const toggle = (enabled) => run('toggle', async () => onState(await api(`/api/admin/context/sources/${source.id}`, { method: 'PATCH', body: { enabled } })));
  return (
    <Card title="Customers and prospects" description="Tells the judge who matters. An event that involves one of them (by email domain or name) says so in the context."
      actions={source && <label className="switch nowrap"><input type="checkbox" checked={source.enabled} onChange={(e) => toggle(e.target.checked)} /> Use the list</label>}>
      <div className="stack">
        {data.customers.length === 0 ? <p className="muted">No entries yet.</p> : (
          <table className="table">
            <thead><tr><th>Name</th><th>Domain</th><th>Relation</th><th>Notes</th><th /></tr></thead>
            <tbody>
              {data.customers.map((c) => (
                <tr key={c.id}>
                  <td><strong>{c.name}</strong></td>
                  <td className="small">{c.domain || '-'}</td>
                  <td>
                    <select value={c.relation} onChange={(e) => change(c, { relation: e.target.value })}>
                      {data.relations.map((r) => <option key={r}>{r}</option>)}
                    </select>
                  </td>
                  <td className="small muted">{c.notes}</td>
                  <td className="right"><Button type="button" kind="ghost" className="btn btn-ghost btn-sm" busy={busy === `del-${c.id}`} onClick={() => remove(c)}>Remove</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <form className="customer-row" onSubmit={add}>
          <Field label="Name" error={f.name}><input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="Globex" /></Field>
          <Field label="Domain" error={f.domain}><input value={draft.domain} onChange={(e) => setDraft({ ...draft, domain: e.target.value })} placeholder="globex.example" /></Field>
          <Field label="Relation" error={f.relation}>
            <select value={draft.relation} onChange={(e) => setDraft({ ...draft, relation: e.target.value })}>{data.relations.map((r) => <option key={r}>{r}</option>)}</select>
          </Field>
          <Field label="Notes" error={f.notes}><input value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} placeholder="Pilot on 40 sites" /></Field>
          <Button busy={busy === 'add'} disabled={!draft.name.trim()}>Add</Button>
        </form>
        <details>
          <summary className="small">Paste a list</summary>
          <div className="stack" style={{ marginTop: 10 }}>
            <Field label="One per line: name, domain, relation, notes" hint="Domain, relation and notes are optional. Entries with the same domain are updated." error={f.text}>
              <textarea rows={5} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder={'Globex, globex.example, customer, pilot on 40 sites\nInitech, initech.example, prospect'} />
            </Field>
            <div className="row-end"><Button type="button" kind="secondary" busy={busy === 'import'} disabled={!paste.trim()} onClick={importLines}>Import</Button></div>
          </div>
        </details>
        <ErrorNote error={error} />
      </div>
    </Card>
  );
}

const readFile = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result));
  reader.onerror = () => reject(reader.error);
  reader.readAsText(file);
});

function AddSource({ data, onState }) {
  const toast = useToast();
  const { busy, error, run, setError } = useAction();
  const [kind, setKind] = useState('document');
  const [form, setForm] = useState({ name: '', text: '', filename: '', url: '', refreshHours: 24, token: '', allowPrivate: false });
  const [test, setTest] = useState(null);
  useEffect(() => { setTest(null); setError(null); }, [kind]);
  const f = error?.fields || {};
  const put = (patch) => setForm({ ...form, ...patch });
  const pick = async (file) => {
    if (!file) return;
    if (!/\.(txt|md|markdown|csv|json)$/i.test(file.name) && !file.type.startsWith('text/')) { setError(new Error('Text and Markdown files only (.txt, .md). Convert PDFs to text first.')); return; }
    if (file.size > data.limits.uploadBytes) { setError(new Error('That file is too large.')); return; }
    const text = await readFile(file);
    put({ text, filename: file.name, name: form.name || file.name.replace(/\.[a-z]+$/i, '') });
  };
  const body = () => (kind === 'document' ? { kind, name: form.name, text: form.text, ...(form.filename ? { filename: form.filename } : {}) }
    : kind === 'url' ? { kind, name: form.name, url: form.url, refreshHours: Number(form.refreshHours) }
      : { kind, name: form.name, url: form.url, ...(form.token ? { token: form.token } : {}), allowPrivate: form.allowPrivate });
  const add = (e) => {
    e.preventDefault();
    run('add', async () => {
      const r = await api('/api/admin/context/sources', { method: 'POST', body: body() });
      onState(r);
      setForm({ name: '', text: '', filename: '', url: '', refreshHours: 24, token: '', allowPrivate: false });
      setTest(null);
      toast(r.source.status === 'error' ? `Added, but: ${r.source.lastError}` : 'Source added', r.source.status === 'error' ? 'error' : 'ok');
    });
  };
  const runTest = () => run('test', async () => setTest(await api('/api/admin/context/test', { method: 'POST', body: kind === 'url' ? { kind, url: form.url } : { kind, url: form.url, token: form.token || null, allowPrivate: form.allowPrivate } })));
  return (
    <form onSubmit={add} className="stack">
      <div className="row">
        {['document', 'url', 'mcp'].map((k) => <Button key={k} type="button" kind={kind === k ? 'secondary' : 'ghost'} onClick={() => setKind(k)}>{KIND_LABEL[k]}</Button>)}
      </div>
      <Field label="Name" error={f.name}><input value={form.name} onChange={(e) => put({ name: e.target.value })} placeholder={kind === 'mcp' ? 'CRM' : kind === 'url' ? 'Pricing page' : 'Sales playbook'} /></Field>
      {kind === 'document' && (
        <>
          <Field label="File" hint="Text or Markdown. PDF is not supported yet: paste its text instead."><input type="file" accept=".txt,.md,.markdown,text/plain,text/markdown" onChange={(e) => pick(e.target.files[0])} /></Field>
          <Field label="Text" hint={`${fmt(form.text.length)} of ${fmt(data.limits.document)} characters. Split into passages; the ones that match an event are given to the judge.`} error={f.text}>
            <textarea rows={6} value={form.text} onChange={(e) => put({ text: e.target.value })} />
          </Field>
        </>
      )}
      {kind !== 'document' && (
        <div className="grid-3">
          <Field label={kind === 'mcp' ? 'Server URL (Streamable HTTP)' : 'Page URL'} error={f.url}><input value={form.url} onChange={(e) => put({ url: e.target.value.trim() })} placeholder={kind === 'mcp' ? 'https://mcp.northwind.example/mcp' : 'https://northwind.example/pricing'} /></Field>
          {kind === 'url' && <Field label="Refresh every (hours)" error={f.refreshHours}><input type="number" min="1" max="168" value={form.refreshHours} onChange={(e) => put({ refreshHours: e.target.value })} /></Field>}
          {kind === 'mcp' && <Field label="Bearer token" hint="Stored encrypted, never shown again." error={f.token}><input type="password" value={form.token} onChange={(e) => put({ token: e.target.value })} autoComplete="new-password" /></Field>}
        </div>
      )}
      {kind === 'mcp' && (
        <label className="switch small"><input type="checkbox" checked={form.allowPrivate} onChange={(e) => put({ allowPrivate: e.target.checked })} /> Allow a private network address (a server on your own network)</label>
      )}
      {kind === 'url' && <p className="muted small">Private, loopback and link-local addresses are refused. Pages are fetched with a 15 s limit and read up to 2 MB.</p>}
      {test && <TestResult result={test} />}
      <ErrorNote error={error} />
      <div className="row-end">
        {kind !== 'document' && <Button type="button" kind="ghost" busy={busy === 'test'} disabled={!form.url} onClick={runTest}>Test</Button>}
        <Button busy={busy === 'add'}>Add source</Button>
      </div>
    </form>
  );
}

function TestResult({ result }) {
  if (!result.ok) return <div className="note note-error">{result.error}</div>;
  if (result.tools) {
    return (
      <div className="note">
        <strong>Connected{result.server?.name ? ` to ${result.server.name}` : ''}: {result.tools.length} tools</strong>
        <ul className="small">{result.tools.map((t) => <li key={t.name}><code>{t.name}</code> {t.readOnly ? <Badge tone="accent">read-only</Badge> : t.destructive ? <Badge tone="warn">destructive</Badge> : null} {t.description}</li>)}</ul>
      </div>
    );
  }
  return (
    <div className="note">
      <strong>{result.title || result.url}: {fmt(result.chars)} characters{result.truncated ? ' (clipped)' : ''}</strong>
      <pre className="code-block small context-sample">{result.sample}</pre>
    </div>
  );
}

// Which MCP tools the judge may call per event, and with which arguments.
function McpTools({ source, onState }) {
  const toast = useToast();
  const { busy, error, run } = useAction();
  const catalog = source.config.catalog ?? [];
  const initial = () => Object.fromEntries((source.config.tools ?? []).map((t) => [t.name, t.args ? JSON.stringify(t.args) : '']));
  const [allowed, setAllowed] = useState(initial);
  const [token, setToken] = useState('');
  useEffect(() => setAllowed(initial()), [source.updatedAt]);
  const save = () => run('tools', async () => {
    const tools = Object.entries(allowed).map(([name, args]) => {
      if (!args.trim()) return { name };
      try { return { name, args: JSON.parse(args) }; } catch { throw new Error(`${name}: arguments are not valid JSON`); }
    });
    onState(await api(`/api/admin/context/sources/${source.id}`, { method: 'PATCH', body: { tools } }));
    toast('Tools saved');
  });
  const saveToken = (value) => run('token', async () => {
    onState(await api(`/api/admin/context/sources/${source.id}`, { method: 'PATCH', body: { token: value } }));
    setToken('');
    toast(value ? 'Token replaced' : 'Token removed');
  });
  return (
    <div className="stack">
      <p className="muted small">Read-only by policy: the judge calls only the tools you tick, once per event, with a time limit, and the answer is clipped to the budget.
        Arguments are JSON; <code>{'{{query}}'}</code>, <code>{'{{party}}'}</code>, <code>{'{{domain}}'}</code>, <code>{'{{title}}'}</code> and <code>{'{{kind}}'}</code> are filled from the event. Empty means the first text parameter gets <code>{'{{query}}'}</code>.</p>
      {catalog.length === 0 ? <p className="muted">No tools listed yet. Refresh once the server is reachable.</p> : (
        <table className="table">
          <thead><tr><th>Allow</th><th>Tool</th><th>Arguments</th></tr></thead>
          <tbody>
            {catalog.map((t) => (
              <tr key={t.name} className={t.destructive ? 'dim' : ''}>
                <td><input type="checkbox" disabled={t.destructive} checked={t.name in allowed} onChange={(e) => {
                  const next = { ...allowed };
                  if (e.target.checked) next[t.name] = ''; else delete next[t.name];
                  setAllowed(next);
                }} /></td>
                <td><code>{t.name}</code> {t.readOnly ? <Badge tone="accent">read-only</Badge> : t.destructive ? <Badge tone="warn">destructive</Badge> : <Badge>not marked read-only</Badge>}<div className="muted small">{t.description}</div></td>
                <td>{t.name in allowed && <input value={allowed[t.name]} onChange={(e) => setAllowed({ ...allowed, [t.name]: e.target.value })} placeholder={'{"query": "{{query}}"}'} />}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="row">
        <input type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder={source.hasToken ? 'Replace the token' : 'Set a bearer token'} autoComplete="new-password" />
        <Button type="button" kind="secondary" busy={busy === 'token'} disabled={!token} onClick={() => saveToken(token)}>Save token</Button>
        {source.hasToken && <Button type="button" kind="ghost" onClick={() => saveToken(null)}>Remove token</Button>}
      </div>
      <ErrorNote error={error} />
      <div className="row-end"><Button type="button" busy={busy === 'tools'} onClick={save}>Save tools</Button></div>
    </div>
  );
}

function SourceRow({ source, onState }) {
  const toast = useToast();
  const { busy, error, run } = useAction();
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState(null);
  const [test, setTest] = useState(null);
  const toggle = () => run('toggle', async () => onState(await api(`/api/admin/context/sources/${source.id}`, { method: 'PATCH', body: { enabled: !source.enabled } })));
  const refresh = () => run('refresh', async () => {
    const r = await api(`/api/admin/context/sources/${source.id}/refresh`, { method: 'POST', body: {} });
    onState(r);
    toast(r.result.ok ? 'Refreshed' : r.result.error, r.result.ok ? 'ok' : 'error');
  });
  const remove = () => run('remove', async () => {
    if (!window.confirm(`Remove ${source.name}?`)) return;
    onState(await api(`/api/admin/context/sources/${source.id}`, { method: 'DELETE' }));
  });
  const runTest = () => run('test', async () => setTest(await api('/api/admin/context/test', { method: 'POST', body: source.kind === 'mcp' ? { kind: 'mcp', sourceId: source.id } : { kind: 'url', url: source.config.url } })));
  const expand = () => run('open', async () => {
    if (!open && source.kind !== 'mcp') setDetail(await api(`/api/admin/context/sources/${source.id}`));
    setOpen(!open);
  });
  const what = source.kind === 'mcp'
    ? `${source.config.url} · ${(source.config.tools ?? []).length} of ${(source.config.catalog ?? []).length} tools allowed`
    : source.kind === 'url' ? `${source.config.url} · every ${source.config.refreshHours} h · ${fmt(source.chars)} chars`
      : `${source.config.filename ? `${source.config.filename} · ` : ''}${fmt(source.chars)} chars · ${source.chunks} ${source.chunks === 1 ? 'passage' : 'passages'}`;
  return (
    <>
      <tr className={source.enabled ? '' : 'dim'}>
        <td><strong>{source.name}</strong><div className="muted small context-what">{what}</div>{source.lastError && <div className="field-error">{source.lastError}</div>}</td>
        <td className="nowrap">{KIND_LABEL[source.kind]}</td>
        <td className="nowrap"><Badge tone={STATUS_TONE[source.status]}>{source.status}</Badge><div className="muted small">{when(source.lastRefreshedAt)}</div></td>
        <td className="right nowrap">
          <label className="switch small"><input type="checkbox" checked={source.enabled} onChange={toggle} /> On</label>
          <Button type="button" kind="ghost" className="btn btn-ghost btn-sm" busy={busy === 'open'} onClick={expand}>{open ? 'Close' : source.kind === 'mcp' ? 'Tools' : 'View'}</Button>
          {(source.kind === 'url' || source.kind === 'mcp') && <Button type="button" kind="ghost" className="btn btn-ghost btn-sm" busy={busy === 'test'} onClick={runTest}>Test</Button>}
          {(source.kind === 'url' || source.kind === 'mcp') && <Button type="button" kind="ghost" className="btn btn-ghost btn-sm" busy={busy === 'refresh'} onClick={refresh}>Refresh</Button>}
          <Button type="button" kind="ghost" className="btn btn-ghost btn-sm" busy={busy === 'remove'} onClick={remove}>Remove</Button>
        </td>
      </tr>
      {(open || test || error) && (
        <tr><td colSpan={4}>
          <div className="stack">
            {test && <TestResult result={test} />}
            <ErrorNote error={error} />
            {open && source.kind === 'mcp' && <McpTools source={source} onState={onState} />}
            {open && source.kind !== 'mcp' && detail && <pre className="code-block small context-sample">{detail.preview || '(empty)'}</pre>}
          </div>
        </td></tr>
      )}
    </>
  );
}

function SettingsCard({ data, onState }) {
  const toast = useToast();
  const { busy, error, run } = useAction();
  const [form, setForm] = useState(data.settings);
  useEffect(() => setForm(data.settings), [data.settings]);
  const f = error?.fields || {};
  const save = (e) => {
    e.preventDefault();
    run('save', async () => { onState(await api('/api/admin/context/settings', { method: 'PATCH', body: { values: form } })); toast('Saved'); });
  };
  return (
    <form onSubmit={save}>
      <Card title="Limits">
        <div className="grid-2">
          <Field label="Most characters of context per event" hint="Brief first (up to 35%), then the customers involved, then passages and MCP answers." error={f['context.budgetChars']}>
            <input type="number" min="500" max="40000" step="500" value={form['context.budgetChars']} onChange={(e) => setForm({ ...form, 'context.budgetChars': Number(e.target.value) })} />
          </Field>
          <Field label="Time limit per MCP call (ms)" hint="A slow server is skipped; the event is judged without it." error={f['context.mcpTimeoutMs']}>
            <input type="number" min="1000" max="30000" step="500" value={form['context.mcpTimeoutMs']} onChange={(e) => setForm({ ...form, 'context.mcpTimeoutMs': Number(e.target.value) })} />
          </Field>
        </div>
        <ErrorNote error={error} />
        <div className="row-end" style={{ marginTop: 14 }}><Button busy={busy === 'save'}>Save limits</Button></div>
      </Card>
    </form>
  );
}

function Preview({ data }) {
  const { busy, error, run } = useAction();
  const [mode, setMode] = useState('outreach');
  const [text, setText] = useState('');
  const [kind, setKind] = useState('outreach');
  const [result, setResult] = useState(null);
  const [tab, setTab] = useState('context');
  const go = () => run('preview', async () => {
    setResult(await api('/api/admin/context/preview', { method: 'POST', body: mode === 'paste' ? { text, kind } : { sample: mode } }));
  });
  const ctx = result?.context;
  return (
    <Card title="What the judge sees" description="Pick a sample event or paste one (JSON, or plain text), and see the exact context and the prompts the judges would receive with it.">
      <div className="stack">
        <div className="row">
          {data.samples.map((s) => <Button key={s} type="button" kind={mode === s ? 'secondary' : 'ghost'} onClick={() => setMode(s)}>{SAMPLE_LABEL[s] ?? s}</Button>)}
          <Button type="button" kind={mode === 'paste' ? 'secondary' : 'ghost'} onClick={() => setMode('paste')}>Paste an event</Button>
        </div>
        {mode === 'paste' && (
          <div className="grid-3">
            <Field label="Event" hint="A JSON event, or text: the first line is the title."><textarea rows={5} value={text} onChange={(e) => setText(e.target.value)} /></Field>
            <Field label="Kind">
              <select value={kind} onChange={(e) => setKind(e.target.value)}>{Object.entries(SAMPLE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            </Field>
          </div>
        )}
        <ErrorNote error={error} />
        <div className="row-end"><Button type="button" busy={busy === 'preview'} disabled={mode === 'paste' && !text.trim()} onClick={go}>Preview</Button></div>
        {result && (
          <>
            <div className="row">
              <Button type="button" kind={tab === 'context' ? 'secondary' : 'ghost'} onClick={() => setTab('context')}>Context ({fmt(ctx.companyContext.length)} chars)</Button>
              {result.prompts.map((p) => <Button key={p.role} type="button" kind={tab === p.role ? 'secondary' : 'ghost'} onClick={() => setTab(p.role)}>{p.role === 'gate' ? 'Gate prompt' : 'Scorer prompt'}</Button>)}
              <Button type="button" kind={tab === 'event' ? 'secondary' : 'ghost'} onClick={() => setTab('event')}>Event</Button>
            </div>
            {tab === 'context' && (
              <div className="stack">
                <div className="small">
                  Sources used: {ctx.sources.length ? ctx.sources.map((s) => <Badge key={s.id}>{s.name} · {fmt(s.chars)}</Badge>) : <span className="muted">none</span>}
                </div>
                <div className="small">
                  Customers involved: {ctx.parties.length ? ctx.parties.map((p) => <Badge key={p.name} tone="accent">{p.name}{p.domain ? ` (${p.domain})` : ''}</Badge>) : <span className="muted">none</span>}
                </div>
                <pre className="code-block prompt-text">{ctx.companyContext || '(no context: the event is judged on its own evidence)'}</pre>
              </div>
            )}
            {result.prompts.filter((p) => p.role === tab).map((p) => (
              <div key={p.role} className="stack">
                <p className="muted small"><code>{p.name}</code> ({p.source}, version {p.version}), with the context in <code>{'{{context}}'}</code> and the evidence appended as the engine sends it.</p>
                <pre className="code-block prompt-text">{p.text}</pre>
              </div>
            ))}
            {tab === 'event' && <pre className="code-block prompt-text">{JSON.stringify(result.event, null, 2)}</pre>}
          </>
        )}
      </div>
    </Card>
  );
}

export default function Context() {
  const { data, error, loading, set } = useResource('/api/admin/context');
  if (loading && !data) return <Loading />;
  if (error) return <ErrorNote error={error} />;
  const onState = (next) => set({ ...data, ...next });
  const added = data.sources.filter((s) => !['brief', 'customers'].includes(s.kind));
  return (
    <div className="stack-lg">
      <div className="page-head">
        <h1>Judge context</h1>
        <p className="muted">What the AI judges know about your company when they read an event. Everything here is optional: with every source off, events are judged on their own evidence.</p>
      </div>
      <BriefCard data={data} onState={onState} />
      <CustomersCard data={data} onState={onState} />
      <Card title="Documents, pages and MCP servers" description="Documents and pages are split into passages; the ones that match an event are included. MCP servers are asked per event with the tools you allow.">
        <div className="stack">
          {added.length > 0 && (
            <table className="table">
              <thead><tr><th>Source</th><th>Kind</th><th>Status</th><th /></tr></thead>
              <tbody>{added.map((s) => <SourceRow key={s.id} source={s} onState={onState} />)}</tbody>
            </table>
          )}
          <details open={added.length === 0}>
            <summary><strong>Add a source</strong></summary>
            <div style={{ marginTop: 12 }}><AddSource data={data} onState={onState} /></div>
          </details>
        </div>
      </Card>
      <SettingsCard data={data} onState={onState} />
      <Preview data={data} />
    </div>
  );
}
