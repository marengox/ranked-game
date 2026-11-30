import { useEffect, useState } from 'react';
import { api } from '../../api.js';
import { Badge, Button, Card, ErrorNote, Loading, useResource, useToast } from '../../ui.jsx';

const when = (d) => new Date(d).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

function Editor({ name, onSaved }) {
  const { data, error, loading, set } = useResource(`/api/admin/prompts/${name}`);
  const toast = useToast();
  const [draft, setDraft] = useState('');
  const [view, setView] = useState('edit');
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(null);
  const [saveError, setSaveError] = useState(null);
  useEffect(() => {
    if (data) setDraft(data.override?.body ?? data.default);
    setPreview(null);
    setSaveError(null);
    setView('edit');
  }, [data]);
  if (loading && !data) return <Loading />;
  if (error) return <ErrorNote error={error} />;
  if (!data) return null;

  const current = data.override?.body ?? data.default;
  const dirty = draft !== current;
  const act = async (kind, fn) => {
    setBusy(kind);
    setSaveError(null);
    try { await fn(); } catch (err) { setSaveError(err); } finally { setBusy(null); }
  };
  const save = () => act('save', async () => {
    set(await api(`/api/admin/prompts/${name}`, { method: 'PUT', body: { body: draft } }));
    onSaved();
    toast('Prompt saved');
  });
  const reset = () => act('reset', async () => {
    if (!window.confirm('Go back to the default prompt? The override stays in the history.')) return;
    set(await api(`/api/admin/prompts/${name}`, { method: 'DELETE' }));
    onSaved();
    toast('Back to the default');
  });
  const showPreview = () => act('preview', async () => {
    setPreview(await api(`/api/admin/prompts/${name}/preview`, { method: 'POST', body: { body: draft } }));
    setView('preview');
  });

  return (
    <Card title={name} description={data.description}
      actions={data.override ? <Badge tone="accent">Override v{data.override.version}</Badge> : <Badge>Default</Badge>}>
      <div className="stack">
        <div className="row">
          <Button type="button" kind={view === 'edit' ? 'secondary' : 'ghost'} onClick={() => setView('edit')}>Edit</Button>
          <Button type="button" kind={view === 'default' ? 'secondary' : 'ghost'} onClick={() => setView('default')}>Default</Button>
          <Button type="button" kind={view === 'preview' ? 'secondary' : 'ghost'} busy={busy === 'preview'} onClick={showPreview}>Preview</Button>
          <Button type="button" kind={view === 'history' ? 'secondary' : 'ghost'} onClick={() => setView('history')}>History ({data.history.length})</Button>
        </div>
        {view === 'edit' && (
          <>
            <textarea className="prompt-text" rows={22} value={draft} onChange={(e) => setDraft(e.target.value)} spellCheck={false} />
            <details>
              <summary className="small">Variables</summary>
              <ul className="small">
                {Object.entries(data.variables).map(([v, d]) => <li key={v}><code>{`{{${v}}}`}</code> {d}</li>)}
                <li><code>{'{{> name}}'}</code> includes another prompt, e.g. <code>{'{{> company-context}}'}</code></li>
              </ul>
            </details>
          </>
        )}
        {view === 'default' && <pre className="code-block prompt-text">{data.default}</pre>}
        {view === 'preview' && preview && (
          <>
            <p className="muted small">Rendered with the current company settings and sample players, tiers and metrics. Evidence is added after this text when an event is judged.</p>
            <pre className="code-block prompt-text">{preview.text}</pre>
          </>
        )}
        {view === 'history' && (data.history.length === 0 ? <p className="muted">Never changed.</p> : (
          <table className="table">
            <thead><tr><th>Version</th><th>When</th><th>Who</th><th /></tr></thead>
            <tbody>
              {data.history.map((h) => (
                <tr key={h.id}>
                  <td>v{h.version}{h.reset && <> <Badge>reset to default</Badge></>}</td>
                  <td>{when(h.changedAt)}</td>
                  <td>{h.changedBy || '-'}</td>
                  <td className="right">{!h.reset && <Button type="button" kind="ghost" className="btn btn-ghost btn-sm" onClick={() => { setDraft(h.body); setView('edit'); }}>Load into editor</Button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ))}
        <ErrorNote error={saveError} />
        <div className="row-end">
          {data.override && <Button type="button" kind="ghost" busy={busy === 'reset'} onClick={reset}>Reset to default</Button>}
          {dirty && <Button type="button" kind="ghost" onClick={() => setDraft(current)}>Discard changes</Button>}
          <Button type="button" busy={busy === 'save'} disabled={!dirty} onClick={save}>Save override</Button>
        </div>
      </div>
    </Card>
  );
}

export default function Prompts() {
  const { data, error, loading, reload } = useResource('/api/admin/prompts');
  const [selected, setSelected] = useState(null);
  if (loading && !data) return <Loading />;
  if (error) return <ErrorNote error={error} />;
  const name = selected ?? data.prompts[0]?.name;
  return (
    <div className="stack-lg">
      <div className="page-head">
        <h1>Prompts</h1>
        <p className="muted">The instructions the judges follow. Each ships with a default; an override replaces it until you reset it.</p>
      </div>
      <Card>
        <table className="table">
          <thead><tr><th>Prompt</th><th>What it does</th><th>Status</th></tr></thead>
          <tbody>
            {data.prompts.map((p) => (
              <tr key={p.name} className={p.name === name ? 'selected' : ''} onClick={() => setSelected(p.name)} style={{ cursor: 'pointer' }}>
                <td><strong>{p.name}</strong></td>
                <td className="muted small">{p.description}</td>
                <td className="nowrap">{p.overridden ? <Badge tone="accent">Override v{p.version}</Badge> : <Badge>Default</Badge>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      {name && <Editor key={name} name={name} onSaved={reload} />}
    </div>
  );
}
