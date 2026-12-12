import { useState } from 'react';
import { api } from '../api.js';
import { Badge, Button, Card, ErrorNote, Loading, useResource, useToast } from '../ui.jsx';

const when = (d) => new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const pts = (n) => (n > 0 ? `+${n}` : String(n));
const DISPUTE = { open: ['warn', 'Disputed, waiting for an admin'], accepted: ['accent', 'Dispute accepted'], rejected: ['neutral', 'Dispute rejected'] };

function Event({ event, onDisputed }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const d = event.dispute;
  const attendance = event.kind === 'attendance';
  const send = async (e) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      await api(`/api/me/events/${event.id}/dispute`, { method: 'POST', body: { note } });
      toast('Sent to the admins');
      setOpen(false); setNote('');
      onDisputed();
    } catch (err) { setError(err); } finally { setBusy(false); }
  };
  return (
    <li className="list-row">
      <div className="stack" style={{ flex: 1 }}>
        <div>
          <strong>{event.url ? <a href={event.url} target="_blank" rel="noreferrer">{event.title}</a> : event.title}</strong>
          {' '}<Badge tone="accent">{event.tierLabel ?? (event.size ? `size ${event.size}` : event.kind)}</Badge> <span className="muted small">{pts(event.points)} {attendance ? 'LP' : 'points'} · {event.kind} · {when(event.at)}</span>
          {event.overridden && <> <Badge>changed by an admin</Badge></>}
        </div>
        {event.rationale && <div className="small">{event.rationale}</div>}
        {d && <div className="small"><Badge tone={DISPUTE[d.status][0]}>{DISPUTE[d.status][1]}</Badge> {d.reply && <span className="muted">{d.reply}</span>}</div>}
        {open && (
          <form className="stack" onSubmit={send}>
            <textarea rows={3} required maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What happened? Links and facts help." />
            {error && <ErrorNote error={error} />}
            <div className="row-end">
              <Button kind="ghost" type="button" onClick={() => setOpen(false)}>Cancel</Button>
              <Button busy={busy}>Send dispute</Button>
            </div>
          </form>
        )}
      </div>
      {!open && d?.status !== 'open' && !(attendance && d?.status === 'accepted') && <Button kind="ghost" className="btn btn-ghost btn-sm" type="button" onClick={() => setOpen(true)}>Dispute</Button>}
    </li>
  );
}

// The user dashboard's "My events": the player's scored events with the judge's reasoning, and disputes.
export default function MyEvents() {
  const [offset, setOffset] = useState(0);
  const { data, error, loading, reload } = useResource(`/api/me/events${offset ? `?offset=${offset}` : ''}`);
  if (loading && !data) return <Card title="My events"><Loading /></Card>;
  if (error) return <Card title="My events"><ErrorNote error={error} /></Card>;
  if (!data.player) return <Card title="My events"><p className="muted">You are not a player yet. An admin adds players under Players.</p></Card>;
  return (
    <Card title="My events" description="Your scored work and attendance penalties. Dispute anything that looks wrong for an admin to review.">
      {data.events.length === 0 ? <p className="muted">Nothing scored yet.</p> : (
        <ul className="list">{data.events.map((e) => <Event key={e.id} event={e} onDisputed={reload} />)}</ul>
      )}
      <div className="row-end">
        {offset > 0 && <Button kind="ghost" type="button" onClick={() => setOffset(Math.max(0, offset - 50))}>Newer</Button>}
        {data.nextOffset !== null && <Button kind="ghost" type="button" onClick={() => setOffset(data.nextOffset)}>Older</Button>}
      </div>
    </Card>
  );
}
