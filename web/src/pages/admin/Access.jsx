import { useEffect, useState } from 'react';
import { api } from '../../api.js';
import { Badge, Button, Card, Copy, ErrorNote, Field, Loading, useResource, useToast } from '../../ui.jsx';

const PROVIDERS = [
  { id: 'google', label: 'Google', console: 'https://console.cloud.google.com/apis/credentials' },
  { id: 'github', label: 'GitHub', console: 'https://github.com/settings/developers' },
];

export default function Access() {
  const { data, error, loading, set } = useResource('/api/admin/settings');
  const toast = useToast();
  const [form, setForm] = useState(null);
  const [secrets, setSecrets] = useState({});
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState(null);
  useEffect(() => {
    if (data) {
      const v = data.values;
      setForm({
        providers: v['auth.providers'],
        googleId: v['auth.google.clientId'],
        githubId: v['auth.github.clientId'],
        domains: v['access.allowedDomains'].join('\n'),
        defaultRole: v['access.defaultRole'],
      });
    }
  }, [data]);
  if (loading || !form) return error ? <ErrorNote error={error} /> : <Loading />;

  const secretState = (id) => data.secrets.find((s) => s.name === `auth.${id}.clientSecret`);
  const toggle = (id) => setForm({ ...form, providers: form.providers.includes(id) ? form.providers.filter((p) => p !== id) : [...form.providers, id] });

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setSaveError(null);
    try {
      let latest = data;
      for (const [id, value] of Object.entries(secrets)) {
        if (value.trim()) {
          const r = await api(`/api/admin/secrets/auth.${id}.clientSecret`, { method: 'PUT', body: { value } });
          latest = { ...latest, secrets: r.secrets };
        }
      }
      const domains = form.domains.split(/[\s,]+/).map((d) => d.trim().toLowerCase()).filter(Boolean);
      const r = await api('/api/admin/settings', {
        method: 'PATCH',
        body: { values: { 'auth.providers': form.providers, 'auth.google.clientId': form.googleId.trim(), 'auth.github.clientId': form.githubId.trim(), 'access.allowedDomains': domains, 'access.defaultRole': form.defaultRole } },
      });
      set({ ...latest, values: r.values });
      setSecrets({});
      toast('Saved');
    } catch (err) {
      setSaveError(err);
    } finally {
      setBusy(false);
    }
  };
  const f = saveError?.fields || {};

  return (
    <form className="stack-lg" onSubmit={save}>
      <div className="page-head">
        <h1>Sign-in & access</h1>
        <p className="muted">How people sign in, and who is allowed in without an invite.</p>
      </div>
      {f['auth.providers'] && <div className="note note-error">{f['auth.providers']}</div>}
      {PROVIDERS.map((p) => {
        const enabled = form.providers.includes(p.id);
        const s = secretState(p.id);
        const idKey = `${p.id}Id`;
        const ready = form[idKey] && (s?.set || secrets[p.id]);
        return (
          <Card key={p.id} title={p.label}
            description={<>OAuth client from the <a href={p.console} target="_blank" rel="noreferrer">{p.label} console</a>.</>}
            actions={
              <label className="switch">
                <input type="checkbox" checked={enabled} onChange={() => toggle(p.id)} />
                <span>{enabled ? (ready ? 'On' : 'On, incomplete') : 'Off'}</span>
              </label>
            }>
            <div className="stack">
              <div className="field"><span className="field-label">Callback URL</span><Copy value={data.callbackUrls[p.id]} /></div>
              <div className="grid-2">
                <Field label="Client ID" error={f[`auth.${p.id}.clientId`]}>
                  <input value={form[idKey]} onChange={(e) => setForm({ ...form, [idKey]: e.target.value })} autoComplete="off" />
                </Field>
                <Field label="Client secret" hint={s?.set ? `Saved ${new Date(s.updatedAt).toLocaleDateString()}. Type to replace.` : 'Not set'}>
                  <input type="password" placeholder={s?.set ? '••••••••' : ''} value={secrets[p.id] || ''} onChange={(e) => setSecrets({ ...secrets, [p.id]: e.target.value })} autoComplete="new-password" />
                </Field>
              </div>
              {enabled && !ready && <Badge tone="warn">Needs a client ID and secret before anyone can use it</Badge>}
            </div>
          </Card>
        );
      })}
      <Card title="Open sign-up" description="People with an email at these domains can sign in without an invite.">
        <div className="grid-2">
          <Field label="Allowed domains" hint="One per line, e.g. acme.com. Leave empty to require invites." error={f['access.allowedDomains']}>
            <textarea rows={3} value={form.domains} onChange={(e) => setForm({ ...form, domains: e.target.value })} />
          </Field>
          <Field label="They join as" error={f['access.defaultRole']}>
            <select value={form.defaultRole} onChange={(e) => setForm({ ...form, defaultRole: e.target.value })}>
              <option value="member">Member</option>
              <option value="admin">Admin</option>
            </select>
          </Field>
        </div>
      </Card>
      {saveError && !Object.keys(f).length && <ErrorNote error={saveError} />}
      <div className="row-end"><Button busy={busy}>Save changes</Button></div>
    </form>
  );
}
