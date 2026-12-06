import { useState } from 'react';
import { api } from '../../api.js';
import { Badge, Button, Card, ErrorNote, Field, Loading, useResource, useToast } from '../../ui.jsx';

const EMPTY = { name: '', userId: '', lane: 'engineering', activeFrom: '' };
const label = (m) => (m.name ? `${m.name} (${m.email})` : m.email);

function Identities({ identities }) {
  const entries = Object.entries(identities ?? {}).filter(([, v]) => v !== null && v !== '' && !(Array.isArray(v) && !v.length));
  if (!entries.length) return <span className="muted small">none yet</span>;
  return <div className="small">{entries.map(([k, v]) => <div key={k}><span className="muted">{k}</span> {Array.isArray(v) ? v.join(', ') : typeof v === 'object' ? JSON.stringify(v) : String(v)}</div>)}</div>;
}

function EditRow({ player, members, lanes, fields = [], onSave, onCancel }) {
  const [form, setForm] = useState({ name: player.name, lane: player.lane, userId: player.userId ?? '', activeFrom: player.activeFrom ?? '', activeUntil: player.activeUntil ?? '' });
  const [handles, setHandles] = useState(Object.fromEntries(fields.map((d) => [d.field, player.identities?.[d.field] ?? ''])));
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true); setError(null);
    try {
      const changed = fields.filter((d) => (handles[d.field] ?? '').trim() !== (player.identities?.[d.field] ?? '')).map((d) => [d.field, (handles[d.field] ?? '').trim()]);
      await onSave({ name: form.name, lane: form.lane, userId: form.userId === '' ? null : Number(form.userId), activeFrom: form.activeFrom || null, activeUntil: form.activeUntil || null }, changed);
    } catch (err) { setError(err); } finally { setBusy(false); }
  };
  const f = error?.fields ?? {};
  return (
    <tr>
      <td colSpan={7}>
        <div className="stack">
          <div className="grid-3">
            <Field label="Display name" error={f.name}><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
            <Field label="Member" hint="Who signs in as this player" error={f.userId}>
              <select value={form.userId} onChange={(e) => setForm({ ...form, userId: e.target.value })}>
                <option value="">Nobody (scores, cannot sign in)</option>
                {members.filter((m) => !m.player || m.player === player.id).map((m) => <option key={m.id} value={m.id}>{label(m)}</option>)}
              </select>
            </Field>
            <Field label="Lane" hint="A label only; scoring ignores it" error={f.lane}>
              <input list="player-lanes" value={form.lane} onChange={(e) => setForm({ ...form, lane: e.target.value })} />
            </Field>
            <Field label="Active from" error={f.activeFrom}><input type="date" value={form.activeFrom} onChange={(e) => setForm({ ...form, activeFrom: e.target.value })} /></Field>
            <Field label="Active until" hint="Empty: no end" error={f.activeUntil}><input type="date" value={form.activeUntil} onChange={(e) => setForm({ ...form, activeUntil: e.target.value })} /></Field>
          </div>
          {fields.length > 0 && <div className="grid-3">
            {fields.map((d) => (
              <Field key={d.field} label={d.label} hint={d.hint ?? 'How the connector finds their work. Empty: none'} error={error?.handle === d.field ? (f.value || error.message) : null}>
                <input value={handles[d.field] ?? ''} placeholder={d.placeholder} onChange={(e) => setHandles({ ...handles, [d.field]: e.target.value })} />
              </Field>
            ))}
          </div>}
          {error && !Object.keys(f).length && !error.handle && <ErrorNote error={error} />}
          <div className="row-end">
            <Button kind="ghost" type="button" onClick={onCancel}>Cancel</Button>
            <Button type="button" busy={busy} onClick={save}>Save</Button>
          </div>
        </div>
        <datalist id="player-lanes">{lanes.map((l) => <option key={l} value={l} />)}</datalist>
      </td>
    </tr>
  );
}

export default function Players() {
  const { data, error, loading, set } = useResource('/api/admin/players');
  const toast = useToast();
  const [form, setForm] = useState(EMPTY);
  const [addError, setAddError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(null);
  if (loading && !data) return <Loading />;
  if (error) return <ErrorNote error={error} />;

  const act = async (fn, message) => {
    try { set(await fn()); if (message) toast(message); } catch (err) { toast(err.message, 'error'); }
  };
  const add = async (e) => {
    e.preventDefault();
    setBusy(true); setAddError(null);
    try {
      const r = await api('/api/admin/players', { method: 'POST', body: { name: form.name, lane: form.lane || undefined, userId: form.userId === '' ? null : Number(form.userId), activeFrom: form.activeFrom || null } });
      set(r);
      toast(`${form.name} plays now (id ${r.id})`);
      setForm(EMPTY);
    } catch (err) { setAddError(err); } finally { setBusy(false); }
  };
  const move = (i, by) => {
    const ids = data.players.map((p) => p.id);
    const [id] = ids.splice(i, 1);
    ids.splice(i + by, 0, id);
    act(() => api('/api/admin/players/order', { method: 'PUT', body: { ids } }));
  };
  const remove = (p) => {
    // An inactive player can still be deleted for good, with everything they left behind (scores, game data).
    if (!p.active) {
      const text = `Delete ${p.name} entirely? This erases their ${p.events ? `${p.events} scored events, ` : ''}PRs, game items and home for good, and past weeks and the board can change. This cannot be undone.`;
      if (window.confirm(text)) act(async () => { const r = await api(`/api/admin/players/${p.id}?purge=1`, { method: 'DELETE' }); toast('Deleted entirely'); return r; });
      return;
    }
    const text = p.events > 0 ? `${p.name} has scored before, so they are made inactive (their history stays). Continue?` : `Remove ${p.name}?`;
    if (window.confirm(text)) act(async () => { const r = await api(`/api/admin/players/${p.id}`, { method: 'DELETE' }); toast(r.result === 'deleted' ? 'Removed' : 'Made inactive'); return r; });
  };
  const f = addError?.fields ?? {};
  const free = data.members.filter((m) => !m.player && m.status === 'active');

  return (
    <div className="stack-lg">
      <div className="page-head">
        <h1>Players</h1>
        <p className="muted">Who plays. A player can be linked to a member, who then signs in and plays as them. The connectors match work to players by their identities (GitHub login, email, handles), which each connector manages.</p>
      </div>
      <Card title="Add a player">
        <form className="stack" onSubmit={add}>
          <div className="grid-2">
            <Field label="Display name" error={f.name}><input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Ada" /></Field>
            <Field label="Member" hint="Invite them under Members first" error={f.userId}>
              <select value={form.userId} onChange={(e) => {
                const m = free.find((x) => String(x.id) === e.target.value);
                setForm({ ...form, userId: e.target.value, name: form.name || m?.name || '' });
              }}>
                <option value="">Nobody yet</option>
                {free.map((m) => <option key={m.id} value={m.id}>{label(m)}</option>)}
              </select>
            </Field>
            <Field label="Lane" hint="A label only; scoring ignores it" error={f.lane}><input list="lanes" value={form.lane} onChange={(e) => setForm({ ...form, lane: e.target.value })} /></Field>
            <Field label="Plays from" hint="Optional" error={f.activeFrom}><input type="date" value={form.activeFrom} onChange={(e) => setForm({ ...form, activeFrom: e.target.value })} /></Field>
          </div>
          <datalist id="lanes">{data.lanes.map((l) => <option key={l} value={l} />)}</datalist>
          {addError && !Object.keys(f).length && <ErrorNote error={addError} />}
          <div className="row-end"><Button busy={busy}>Add player</Button></div>
        </form>
      </Card>
      <Card title={`Players (${data.players.filter((p) => p.active).length} active)`} description="The order is the order the board and the game list them in.">
        {data.players.length === 0 ? <p className="muted">No players yet.</p> : (
          <table className="table">
            <thead><tr><th /><th>Player</th><th>Member</th><th>Lane</th><th>Dates</th><th>Identities</th><th /></tr></thead>
            <tbody>
              {data.players.map((p, i) => (editing === p.id ? (
                <EditRow key={p.id} player={p} members={data.members} lanes={data.lanes} fields={data.identityFields ?? []} onCancel={() => setEditing(null)}
                  onSave={async (body, handles = []) => {
                    let next = await api(`/api/admin/players/${p.id}`, { method: 'PATCH', body });
                    for (const [field, value] of handles) {
                      try { next = await api(`/api/admin/players/${p.id}/identities/${encodeURIComponent(field)}`, { method: 'PUT', body: { value } }); }
                      catch (err) { set(next); err.handle = field; throw err; }
                    }
                    set(next); setEditing(null); toast('Saved');
                  }} />
              ) : (
                <tr key={p.id} className={p.active ? '' : 'dim'}>
                  <td className="nowrap">
                    <Button kind="ghost" className="btn btn-ghost btn-sm" type="button" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up">↑</Button>
                    <Button kind="ghost" className="btn btn-ghost btn-sm" type="button" disabled={i === data.players.length - 1} onClick={() => move(i, 1)} aria-label="Move down">↓</Button>
                  </td>
                  <td><strong>{p.name}</strong> {!p.active && <Badge tone="warn">inactive</Badge>}<div className="muted small" title={`${p.events} ledger entries`}>{p.id}</div></td>
                  <td>{p.email ?? <span className="muted small">not linked</span>}</td>
                  <td>{p.lane}</td>
                  <td className="small">{p.activeFrom || p.activeUntil ? `${p.activeFrom ?? '…'} to ${p.activeUntil ?? '…'}` : <span className="muted">always</span>}</td>
                  <td><Identities identities={p.identities} /></td>
                  <td className="right nowrap">
                    <Button kind="ghost" className="btn btn-ghost btn-sm" type="button" onClick={() => setEditing(p.id)}>Edit</Button>
                    <Button kind="ghost" className="btn btn-ghost btn-sm" type="button" onClick={() => act(() => api(`/api/admin/players/${p.id}`, { method: 'PATCH', body: { active: !p.active } }), p.active ? 'Paused' : 'Playing again')}>{p.active ? 'Pause' : 'Resume'}</Button>
                    <Button kind="ghost" className="btn btn-ghost btn-sm" type="button" onClick={() => remove(p)}>{p.active ? 'Remove' : 'Delete'}</Button>
                  </td>
                </tr>
              )))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
