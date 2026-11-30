import { useEffect, useState } from 'react';
import { api } from '../../api.js';
import { Badge, Button, Card, ErrorNote, Field, Loading, useResource, useToast } from '../../ui.jsx';

const num = (n) => new Intl.NumberFormat().format(n);
const when = (d) => new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

function KeyCard({ provider, secret, onChange }) {
  const toast = useToast();
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(null);
  const [result, setResult] = useState(null);
  const name = `ai.${provider.id}.apiKey`;
  const run = async (kind, fn) => {
    setBusy(kind);
    try { await fn(); } catch (err) { toast(err.message, 'error'); } finally { setBusy(null); }
  };
  const save = () => run('save', async () => {
    await api(`/api/admin/secrets/${name}`, { method: 'PUT', body: { value } });
    setValue('');
    setResult(null);
    await onChange();
    toast(`${provider.label} key saved`);
  });
  const remove = () => run('remove', async () => {
    if (!window.confirm(`Remove the ${provider.label} API key? Roles using ${provider.label} stop judging.`)) return;
    await api(`/api/admin/secrets/${name}`, { method: 'DELETE' });
    setResult(null);
    await onChange();
    toast(`${provider.label} key removed`);
  });
  const test = () => run('test', async () => {
    const r = await api(`/api/admin/ai/test/${provider.id}`, { method: 'POST', body: {} });
    setResult(r);
    await onChange();
  });
  return (
    <Card title={provider.label}
      description={<>API key from the <a href={provider.keyUrl} target="_blank" rel="noreferrer">{provider.label} console</a>. Stored encrypted; never shown again.</>}
      actions={<span className="nowrap">{secret?.set ? <Badge tone="accent">Key set</Badge> : <Badge tone="warn">No key</Badge>}</span>}>
      <div className="stack">
        <Field label="API key" hint={secret?.set ? `Saved ${when(secret.updatedAt)}. Type to replace.` : 'Not set'}>
          <input type="password" value={value} placeholder={secret?.set ? '••••••••' : ''} onChange={(e) => setValue(e.target.value)} autoComplete="new-password" />
        </Field>
        <div className="row">
          <Button type="button" busy={busy === 'save'} disabled={!value.trim()} onClick={save}>{secret?.set ? 'Replace key' : 'Save key'}</Button>
          <Button type="button" kind="secondary" busy={busy === 'test'} disabled={!secret?.set} onClick={test}>Test</Button>
          {secret?.set && <Button type="button" kind="ghost" busy={busy === 'remove'} onClick={remove}>Remove</Button>}
        </div>
        {result && (result.ok
          ? <div className="note">Working: {result.model} answered in {num(result.latencyMs)} ms.</div>
          : <div className="note note-error">Test with {result.model} failed: {result.error?.message || 'unexpected answer'}</div>)}
      </div>
    </Card>
  );
}

export default function AI() {
  const { data, error, loading, set, reload } = useResource('/api/admin/ai');
  const toast = useToast();
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState(null);
  useEffect(() => { if (data) setForm({ ...data.values }); }, [data]);
  if (loading && !data) return <Loading />;
  if (error) return <ErrorNote error={error} />;
  if (!form) return <Loading />;

  const providerOf = (id) => data.providers.find((p) => p.id === id);
  const put = (key, value) => setForm({ ...form, [key]: value });
  const setProvider = (role, provider) => setForm({ ...form, [`ai.${role}.provider`]: provider, [`ai.${role}.model`]: providerOf(provider).models[role] });
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setSaveError(null);
    try {
      const changed = Object.fromEntries(Object.entries(form).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(data.values[k])));
      const r = await api('/api/admin/ai', { method: 'PATCH', body: { values: changed } });
      set(r);
      toast(r.changed.length ? 'Saved' : 'Nothing changed');
    } catch (err) {
      setSaveError(err);
    } finally {
      setBusy(false);
    }
  };
  const f = saveError?.fields || {};
  const keySet = (provider) => data.secrets.find((s) => s.name === `ai.${provider}.apiKey`)?.set;
  const usage = data.usage;

  return (
    <div className="stack-lg">
      <div className="page-head">
        <h1>AI providers</h1>
        <p className="muted">The judges screen and score events with OpenAI or Anthropic. Pick a provider and model for each role.</p>
      </div>
      <div className="grid-2">
        {data.providers.map((p) => <KeyCard key={p.id} provider={p} secret={data.secrets.find((s) => s.name === `ai.${p.id}.apiKey`)} onChange={reload} />)}
      </div>
      <form className="stack-lg" onSubmit={save}>
        {data.roles.map((role) => {
          const provider = form[`ai.${role.id}.provider`];
          return (
            <Card key={role.id} title={role.label} description={role.description}
              actions={keySet(provider) ? null : <span className="nowrap"><Badge tone="warn">No {providerOf(provider).label} key yet</Badge></span>}>
              <div className="grid-3">
                <Field label="Provider" error={f[`ai.${role.id}.provider`]}>
                  <select value={provider} onChange={(e) => setProvider(role.id, e.target.value)}>
                    {data.providers.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                  </select>
                </Field>
                <Field label="Model" hint={`Any ${providerOf(provider).label} model id, e.g. ${providerOf(provider).models[role.id]}`} error={f[`ai.${role.id}.model`]}>
                  <input value={form[`ai.${role.id}.model`]} onChange={(e) => put(`ai.${role.id}.model`, e.target.value.trim())} autoComplete="off" />
                </Field>
                <Field label="Reasoning effort" hint="Higher thinks longer and costs more." error={f[`ai.${role.id}.effort`]}>
                  <select value={form[`ai.${role.id}.effort`]} onChange={(e) => put(`ai.${role.id}.effort`, e.target.value)}>
                    {data.efforts.map((x) => <option key={x} value={x}>{x}</option>)}
                  </select>
                </Field>
                <Field label="Calls at once" error={f[`ai.${role.id}.concurrency`]}>
                  <input type="number" min="1" max="32" value={form[`ai.${role.id}.concurrency`]} onChange={(e) => put(`ai.${role.id}.concurrency`, Number(e.target.value))} />
                </Field>
                {role.id === 'gate' && (
                  <Field label="Pass threshold" hint="Minimum confidence (0 to 1) for an event to reach the scorer." error={f['ai.gate.threshold']}>
                    <input type="number" min="0" max="1" step="0.05" value={form['ai.gate.threshold']} onChange={(e) => put('ai.gate.threshold', Number(e.target.value))} />
                  </Field>
                )}
              </div>
            </Card>
          );
        })}
        <Card title="Advanced" description="Point a provider at a compatible gateway or proxy. Leave as is for the official APIs.">
          <div className="grid-2">
            {data.providers.map((p) => (
              <Field key={p.id} label={`${p.label} API base URL`} error={f[`ai.${p.id}.baseUrl`]}>
                <input value={form[`ai.${p.id}.baseUrl`]} onChange={(e) => put(`ai.${p.id}.baseUrl`, e.target.value.trim())} autoComplete="off" />
              </Field>
            ))}
          </div>
        </Card>
        {saveError && !Object.keys(f).length && <ErrorNote error={saveError} />}
        <div className="row-end"><Button busy={busy}>Save changes</Button></div>
      </form>
      <Card title={`Usage in ${usage.month}`} description="Every call to a provider, including tests (UTC month).">
        {usage.rows.length === 0 ? <p className="muted">No calls yet this month.</p> : (
          <table className="table">
            <thead><tr><th>Provider</th><th>Model</th><th>Role</th><th className="right">Calls</th><th className="right">Errors</th><th className="right">Input tokens</th><th className="right">Output tokens</th><th className="right">Avg latency</th></tr></thead>
            <tbody>
              {usage.rows.map((r) => (
                <tr key={`${r.provider}/${r.model}/${r.role}`}>
                  <td>{providerOf(r.provider)?.label ?? r.provider}</td><td><code>{r.model}</code></td><td>{r.role}</td>
                  <td className="right">{num(r.calls)}</td><td className="right">{num(r.errors)}</td>
                  <td className="right">{num(r.inputTokens)}</td><td className="right">{num(r.outputTokens)}</td><td className="right">{num(r.avgLatencyMs)} ms</td>
                </tr>
              ))}
              <tr>
                <td colSpan={3}><strong>Total</strong></td>
                <td className="right"><strong>{num(usage.totals.calls)}</strong></td><td className="right">{num(usage.totals.errors)}</td>
                <td className="right"><strong>{num(usage.totals.inputTokens)}</strong></td><td className="right"><strong>{num(usage.totals.outputTokens)}</strong></td><td />
              </tr>
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
