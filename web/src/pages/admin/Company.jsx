import { useEffect, useState } from 'react';
import { api } from '../../api.js';
import { Button, Card, ErrorNote, Field, Loading, TIMEZONES, useResource, useToast } from '../../ui.jsx';
import Regions from './Regions.jsx';

const FIELDS = ['name', 'description', 'otherDomains', 'timezone', 'weekClose', 'office', 'regions'];
const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

export default function Company() {
  const { data, error, loading, set } = useResource('/api/admin/settings');
  const toast = useToast();
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState(null);
  useEffect(() => {
    if (data) setForm(Object.fromEntries(FIELDS.map((field) => [field, data.values[`company.${field}`]])));
  }, [data]);
  if (loading || !form) return error ? <ErrorNote error={error} /> : <Loading />;

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setSaveError(null);
    try {
      // A weather-only edit must not overwrite a newer company calendar (or vice versa).
      const values = {};
      const edited = { ...form, otherDomains: [...new Set(form.otherDomains.map((d) => d.trim().toLowerCase()).filter(Boolean))] };
      for (const field of FIELDS) {
        const key = `company.${field}`;
        if (JSON.stringify(edited[field]) !== JSON.stringify(data.values[key])) values[key] = edited[field];
      }
      const r = await api('/api/admin/settings', { method: 'PATCH', body: { values } });
      set({ ...data, values: r.values });
      toast(r.changed.length ? 'Saved' : 'No changes');
    } catch (err) {
      setSaveError(err);
    } finally {
      setBusy(false);
    }
  };
  const f = saveError?.fields || {};
  return (
    <form className="stack-lg" onSubmit={save} inert={busy}>
      <div className="page-head"><h1>Company</h1></div>
      <Card title="Profile">
        <div className="stack">
          <Field label="Company name" error={f['company.name']}>
            <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </Field>
          <Field label="What the company does" hint="Given to the AI judges as context: what you sell, to whom, and what counts as real impact." error={f['company.description']}>
            <textarea rows={6} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </Field>
          <Field label="Other email domains that are yours" hint="One per line: old domains, notetakers. People there count as team, so nobody is credited for writing to them. This does not let them sign in." error={f['company.otherDomains']}>
            <textarea rows={2} value={form.otherDomains.join('\n')} onChange={(e) => setForm({ ...form, otherDomains: e.target.value.split('\n') })} />
          </Field>
        </div>
      </Card>
      <Card title="Time" description="When the scoring week closes. Daily and weekly results are computed in this time zone.">
        <div className="grid-3">
          <Field label="Time zone" error={f['company.timezone']}>
            <select value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })}>
              {TIMEZONES.map((tz) => <option key={tz}>{tz}</option>)}
            </select>
          </Field>
          <Field label="Week closes on" error={f['company.weekClose']}>
            <select value={form.weekClose.day} onChange={(e) => setForm({ ...form, weekClose: { ...form.weekClose, day: e.target.value } })}>
              {DAYS.map((d) => <option key={d} value={d}>{d[0].toUpperCase() + d.slice(1)}</option>)}
            </select>
          </Field>
          <Field label="At">
            <input type="time" value={form.weekClose.time === '24:00' ? '' : form.weekClose.time} disabled={form.weekClose.time === '24:00'} onChange={(e) => setForm({ ...form, weekClose: { ...form.weekClose, time: e.target.value } })} />
            <label className="check small"><input type="checkbox" checked={form.weekClose.time === '24:00'} onChange={(e) => setForm({ ...form, weekClose: { ...form.weekClose, time: e.target.checked ? '24:00' : '17:00' } })} /> At midnight, as the day ends (game days run midnight to midnight)</label>
          </Field>
        </div>
      </Card>
      <Regions office={form.office} regions={form.regions} onChange={(patch) => setForm({ ...form, ...patch })} errors={f} />
      {saveError && !Object.keys(f).length && <ErrorNote error={saveError} />}
      <div className="row-end"><Button busy={busy}>Save changes</Button></div>
    </form>
  );
}
