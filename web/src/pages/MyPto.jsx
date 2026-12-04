import { useState } from 'react';
import { api } from '../api.js';
import { Badge, Button, Card, ErrorNote, Field, Loading, useResource, useToast } from '../ui.jsx';

const DESCRIPTION = 'A PTO day has no match: your LP does not move and the team\'s median leaves you out. Mark today or a later day.';
const label = (day) => new Date(`${day}T12:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

// The user dashboard's "PTO days": the player's PTO from today on, with a way to mark and unmark a day.
export default function MyPto() {
  const toast = useToast();
  const { data, error, loading, set } = useResource('/api/me/pto');
  const [day, setDay] = useState('');
  const [busy, setBusy] = useState(null);
  const [failure, setFailure] = useState(null);
  if (loading && !data) return <Card title="PTO days"><Loading /></Card>;
  if (error) return <Card title="PTO days"><ErrorNote error={error} /></Card>;
  if (!data.player) return null;
  const change = async (target, mark) => {
    setBusy(target); setFailure(null);
    try {
      set(await api(`/api/me/pto/${target}`, { method: mark ? 'PUT' : 'DELETE' }));
      toast(mark ? `${label(target)} is PTO` : `${label(target)} is a game day again`);
      if (mark) setDay('');
    } catch (err) { setFailure(err); } finally { setBusy(null); }
  };
  const todayOff = data.days.some((d) => d.day === data.today);
  return (
    <Card title="PTO days" description={DESCRIPTION}
      actions={!todayOff && <Button kind="secondary" className="btn btn-secondary btn-sm" type="button" busy={busy === data.today} onClick={() => change(data.today, true)}>Take today off</Button>}>
      {data.days.length === 0 ? <p className="muted">No PTO coming up.</p> : (
        <ul className="list">
          {data.days.map((d) => (
            <li className="list-row" key={d.day}>
              <div style={{ flex: 1 }}>
                <strong>{label(d.day)}</strong>{d.day === data.today && <> <Badge tone="accent">today</Badge></>}
                {d.source === 'calendar' && <> <Badge>from your calendar</Badge></>}
              </div>
              <Button kind="ghost" className="btn btn-ghost btn-sm" type="button" busy={busy === d.day} onClick={() => change(d.day, false)}>Remove</Button>
            </li>
          ))}
        </ul>
      )}
      <form className="row" onSubmit={(e) => { e.preventDefault(); if (day) change(day, true); }}>
        <Field label="Another day"><input type="date" required min={data.today} value={day} onChange={(e) => setDay(e.target.value)} /></Field>
        <Button busy={busy === day && Boolean(day)}>Mark PTO</Button>
      </form>
      {failure && <ErrorNote error={failure} />}
    </Card>
  );
}
