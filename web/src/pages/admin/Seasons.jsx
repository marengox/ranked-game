import { useState } from 'react';
import { api } from '../../api.js';
import { Badge, Button, Card, ErrorNote, Field, Loading, useResource, useToast } from '../../ui.jsx';

const THEME_NAMES = { haunted: 'Haunted tower', glacier: 'Frozen peak', meadow: 'Meadow route', volcano: 'Volcanic cavern' };
const STATE_TONE = { current: 'accent', upcoming: 'neutral', past: 'neutral' };
const monthName = (m) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' });
const num = (v) => (v === '' || v === null || v === undefined ? null : Number(v));
const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// Every month any season touches, plus this month.
function monthsOf(seasons, current) {
  const set = new Set([current]);
  for (const s of seasons) {
    for (let d = new Date(`${s.start.slice(0, 7)}-01T00:00:00Z`); d.toISOString().slice(0, 10) <= s.end; d.setUTCMonth(d.getUTCMonth() + 1)) set.add(d.toISOString().slice(0, 7));
  }
  return [...set].sort();
}

function SeasonForm({ initial, themes, onSubmit, onCancel, submitLabel, startLocked = false }) {
  const [form, setForm] = useState(initial);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try { await onSubmit({ name: form.name, start: form.start, end: form.end, theme: form.theme || null }); } catch (err) { setError(err); } finally { setBusy(false); }
  };
  const f = error?.fields ?? {};
  return (
    <form className="stack" onSubmit={submit}>
      <div className="grid-2">
        <Field label="Name" error={f.name}><input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Season 1" /></Field>
        <Field label="World" hint="The game's art for this season; empty follows the calendar" error={f.theme}>
          <select value={form.theme ?? ''} onChange={(e) => setForm({ ...form, theme: e.target.value })}>
            <option value="">Follow the calendar</option>
            {themes.map((t) => <option key={t} value={t}>{THEME_NAMES[t] ?? t}</option>)}
          </select>
        </Field>
        <Field label="First day" error={f.start} hint={startLocked ? 'A season that has started keeps its start' : null}><input type="date" required disabled={startLocked} value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} /></Field>
        <Field label="Last day" error={f.end}><input type="date" required value={form.end} onChange={(e) => setForm({ ...form, end: e.target.value })} /></Field>
      </div>
      {(error && !Object.keys(f).length) && <ErrorNote error={error} />}
      {f.season && <ErrorNote error={{ message: f.season }} />}
      <div className="row-end">
        {onCancel && <Button kind="ghost" type="button" onClick={onCancel}>Cancel</Button>}
        <Button busy={busy}>{submitLabel}</Button>
      </div>
    </form>
  );
}

function GoalForm({ month, metrics, onSubmit }) {
  const empty = { title: '', metric: '', target: '', direction: 'at_least', value: '' };
  const [form, setForm] = useState(empty);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      await onSubmit({ month, title: form.title, metric: form.metric || null, target: num(form.target), direction: form.metric ? form.direction : null, value: num(form.value) });
      setForm(empty);
    } catch (err) { setError(err); } finally { setBusy(false); }
  };
  const f = error?.fields ?? {};
  return (
    <form className="stack" onSubmit={submit}>
      <Field label="Goal" error={f.title || f.month}><input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Ship the scheduling beta to three clinics" /></Field>
      <div className="grid-3">
        <Field label="Metric" hint="Optional: the number that measures it" error={f.metric}>
          <input list="goal-metrics" value={form.metric} onChange={(e) => setForm({ ...form, metric: e.target.value.trim() })} placeholder="revenue" />
        </Field>
        <Field label="Target" error={f.target}><input type="number" step="any" value={form.target} disabled={!form.metric} onChange={(e) => setForm({ ...form, target: e.target.value })} /></Field>
        <Field label="Direction" error={f.direction}>
          <select value={form.direction} disabled={!form.metric} onChange={(e) => setForm({ ...form, direction: e.target.value })}>
            <option value="at_least">At least the target</option>
            <option value="at_most">At most the target (decided when the month ends)</option>
          </select>
        </Field>
      </div>
      <datalist id="goal-metrics">{Object.entries(metrics).map(([id, meaning]) => <option key={id} value={id}>{meaning}</option>)}</datalist>
      {error && !Object.keys(f).length && <ErrorNote error={error} />}
      <div className="row-end"><Button busy={busy}>Add goal</Button></div>
    </form>
  );
}

function Goal({ goal, onAct, openWeek }) {
  const [value, setValue] = useState(goal.value ?? '');
  const beaten = Boolean(goal.hitWeek);
  const path = `/api/admin/goals/${goal.month}/${encodeURIComponent(goal.title)}`;
  return (
    <li className={`list-row${goal.present ? '' : ' dim'}`}>
      <div>
        <strong>{goal.title}</strong> {beaten ? <Badge tone="accent">beaten, paid week {goal.hitWeek}</Badge> : goal.status === 'hit' ? <Badge tone="accent">hit</Badge> : null}
        {!goal.present && <Badge>removed after paying</Badge>}
        <div className="muted small">
          {goal.metric ? `${goal.metric} ${goal.direction === 'at_most' ? '≤' : '≥'} ${goal.target}${goal.value !== null ? ` · now ${goal.value}` : ''}` : 'Not measured: falls when marked hit'}
          {goal.reason && goal.reason !== 'Set by an admin' ? ` · judge: ${goal.reason}` : ''}
        </div>
      </div>
      {goal.present && (
        <div className="row">
          {goal.metric && (
            <>
              <input className="small" style={{ width: '7rem' }} type="number" step="any" value={value} onChange={(e) => setValue(e.target.value)} aria-label="Current value" />
              <Button kind="ghost" className="btn btn-ghost btn-sm" type="button" onClick={() => onAct(() => api(path, { method: 'PATCH', body: { value: num(value) } }), 'Value saved')}>Set value</Button>
            </>
          )}
          {beaten
            ? <Button kind="ghost" className="btn btn-ghost btn-sm" type="button" disabled={goal.hitWeek < openWeek} title={goal.hitWeek < openWeek ? 'The week it paid in has closed' : ''} onClick={() => onAct(() => api(`${path}/hit`, { method: 'POST', body: { hit: false } }), 'Unmarked')}>Undo hit</Button>
            : <Button kind="secondary" className="btn btn-secondary btn-sm" type="button" onClick={() => window.confirm(`Mark "${goal.title}" as hit? Every player gets the raid reward this week.`) && onAct(() => api(`${path}/hit`, { method: 'POST', body: { hit: true } }), 'Marked hit')}>Mark hit</Button>}
          <Button kind="ghost" className="btn btn-ghost btn-sm" type="button" onClick={() => window.confirm(`Remove "${goal.title}"?`) && onAct(() => api(path, { method: 'DELETE' }), 'Removed')}>Remove</Button>
        </div>
      )}
    </li>
  );
}

export default function Seasons() {
  const { data, error, loading, set } = useResource('/api/admin/seasons');
  const toast = useToast();
  const [editing, setEditing] = useState(null);
  const [month, setMonth] = useState(null);
  if (loading && !data) return <Loading />;
  if (error) return <ErrorNote error={error} />;
  const cal = data.calendar;
  const act = async (fn, message) => { try { set(await fn()); if (message) toast(message); } catch (err) { toast(err.message, 'error'); } };
  const months = monthsOf(data.seasons, cal.month);
  const shown = month ?? cal.month;
  const goals = data.goals.filter((g) => g.month === shown);
  const last = data.seasons.at(-1);
  const nextStart = last ? new Date(Date.parse(`${last.end}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10) : cal.today;

  return (
    <div className="stack-lg">
      <div className="page-head">
        <h1>Seasons & goals</h1>
        <p className="muted">
          A season is when LP runs from 0 to a winner. Weeks close every {capital(cal.weekClose.day)} at {cal.weekClose.time} ({cal.timezone}); this week closes on {cal.openWeek}.
          {' '}{cal.currentSeason ? <>Now: <strong>{cal.currentSeason.name}</strong>{cal.currentSeason.automatic ? ' (an automatic calendar quarter)' : ''}.</> : 'No season is running.'}
          {' '}After the last season, seasons continue as calendar quarters.
        </p>
      </div>
      <Card title="Seasons">
        {data.seasons.length === 0 ? <p className="muted">No seasons yet. Add the first one below.</p> : (
          <table className="table">
            <thead><tr><th>#</th><th>Season</th><th>Dates</th><th>Weeks</th><th>World</th><th /></tr></thead>
            <tbody>
              {data.seasons.map((s) => (editing === s.id ? (
                <tr key={s.id}><td colSpan={6}>
                  <SeasonForm initial={s} themes={data.themes} submitLabel="Save" startLocked={s.state !== 'upcoming'} onCancel={() => setEditing(null)}
                    onSubmit={async (body) => { set(await api(`/api/admin/seasons/${s.id}`, { method: 'PATCH', body })); setEditing(null); toast('Saved'); }} />
                </td></tr>
              ) : (
                <tr key={s.id}>
                  <td>{s.number}</td>
                  <td><strong>{s.name}</strong> <Badge tone={STATE_TONE[s.state]}>{s.state}</Badge></td>
                  <td className="small">{s.start} to {s.end}</td>
                  <td className="small">{s.weeks}{s.firstClose ? ` (first close ${s.firstClose})` : ''}</td>
                  <td>{s.theme ? THEME_NAMES[s.theme] : <span className="muted small">calendar</span>}</td>
                  <td className="right nowrap">
                    {s.state !== 'past' && <Button kind="ghost" className="btn btn-ghost btn-sm" type="button" onClick={() => setEditing(s.id)}>Edit</Button>}
                    {s.state === 'upcoming' && <Button kind="ghost" className="btn btn-ghost btn-sm" type="button" onClick={() => window.confirm(`Delete ${s.name}?`) && act(() => api(`/api/admin/seasons/${s.id}`, { method: 'DELETE' }), 'Deleted')}>Delete</Button>}
                  </td>
                </tr>
              )))}
            </tbody>
          </table>
        )}
      </Card>
      <Card title="Add a season" description="Seasons must not overlap and must include at least one weekly close.">
        <SeasonForm key={data.seasons.length} initial={{ name: `Season ${data.seasons.length + 1}`, start: nextStart, end: '', theme: '' }} themes={data.themes} submitLabel="Add season"
          onSubmit={async (body) => { set(await api('/api/admin/seasons', { method: 'POST', body })); toast(`${body.name} added`); }} />
      </Card>
      <Card title="Monthly goals (raid bosses)" description="Each month's goals are its raid boss. Every goal beaten pays every player the raid reward, once. A measured goal falls when its number reaches the target; any goal falls when you mark it hit. With the Goals feed connector on, goals and their numbers come from the feed, and goals typed here are replaced."
        actions={(
          <select value={shown} onChange={(e) => setMonth(e.target.value)} aria-label="Month">
            {months.map((m) => <option key={m} value={m}>{monthName(m)}{m === cal.month ? ' (now)' : ''}</option>)}
          </select>
        )}>
        <div className="stack">
          {goals.length === 0 ? <p className="muted">No goals for {monthName(shown)}: the boss rests.</p> : (
            <ul className="list">{goals.map((g) => <Goal key={`${g.month}|${g.title}`} goal={g} openWeek={cal.openWeek} onAct={act} />)}</ul>
          )}
          <GoalForm month={shown} metrics={data.metrics} onSubmit={async (body) => { set(await api('/api/admin/goals', { method: 'POST', body })); toast('Goal added'); }} />
        </div>
      </Card>
    </div>
  );
}
