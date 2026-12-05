import { useEffect, useState } from 'react';
import { api } from '../../api.js';
import { Button, Card, ErrorNote, Field, Loading, TIMEZONES, useResource, useToast } from '../../ui.jsx';

const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

export default function Company() {
  const { data, error, loading, set } = useResource('/api/admin/settings');
  const toast = useToast();
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState(null);
  useEffect(() => {
    if (data) {
      const v = data.values;
      setForm({ name: v['company.name'], description: v['company.description'], timezone: v['company.timezone'], weekClose: v['company.weekClose'] });
    }
  }, [data]);
  if (loading || !form) return error ? <ErrorNote error={error} /> : <Loading />;

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setSaveError(null);
    try {
      const r = await api('/api/admin/settings', { method: 'PATCH', body: { values: { 'company.name': form.name, 'company.description': form.description, 'company.timezone': form.timezone, 'company.weekClose': form.weekClose } } });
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
    <form className="stack-lg" onSubmit={save}>
      <div className="page-head"><h1>Company</h1></div>
      <Card title="Profile">
        <div className="stack">
          <Field label="Company name" error={f['company.name']}>
            <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </Field>
          <Field label="What the company does" hint="Given to the AI judges as context: what you sell, to whom, and what counts as real impact." error={f['company.description']}>
            <textarea rows={6} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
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
      {saveError && !Object.keys(f).length && <ErrorNote error={saveError} />}
      <div className="row-end"><Button busy={busy}>Save changes</Button></div>
    </form>
  );
}
