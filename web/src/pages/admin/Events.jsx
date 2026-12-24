import { useState } from 'react';
import { api } from '../../api.js';
import { Badge, Button, Card, ErrorNote, Field, Loading, useResource, useToast } from '../../ui.jsx';

const when = (d) => (d ? new Date(d).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '-');
const pts = (n) => (n > 0 ? `+${n}` : String(n));

const BASIS = { verified: 'seen by Google Meet', accepted: 'accepted the invitation' };

// Everyone paid for a meeting, and adding a teammate Google Meet could not see.
function Attendees({ id, title, meeting, onAdded }) {
  const toast = useToast();
  const [player, setPlayer] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const add = async (ev) => {
    ev.preventDefault();
    setBusy(true); setError(null);
    try {
      const r = await api(`/api/admin/events/${id}/attendees`, { method: 'POST', body: { player, reason } });
      setPlayer(''); setReason(''); onAdded(r);
      toast(`${title} — ${meeting.teammates.find((p) => p.id === player)?.name ?? player} added: ${pts(r.points)} points`);
    } catch (err) { setError(err); } finally { setBusy(false); }
  };
  const f = error?.fields ?? {};
  return (
    <div className="stack">
      <div>
        <div className="field-label">Who was in the meeting</div>
        <ul className="list">
          {meeting.attendees.map((a) => (
            <li key={a.id} className="list-row">
              <div><strong>{a.playerName}</strong> {pts(a.points)} points
                {a.addedBy ? <div className="muted small">added by {a.addedBy} · {a.reason}</div> : BASIS[a.basis] && <div className="muted small">{BASIS[a.basis]}</div>}</div>
            </li>
          ))}
        </ul>
      </div>
      {meeting.teammates.length > 0 && (
        <form className="stack" onSubmit={add}>
          <div className="grid-2">
            <Field label="Add a teammate who was there" hint="They get the same points. For someone Google Meet could not see, such as two people on one computer." error={f.player}>
              <select required value={player} onChange={(ev) => setPlayer(ev.target.value)}>
                <option value="" disabled>Pick a teammate</option>
                {meeting.teammates.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </Field>
            <Field label="Why" hint="Recorded in the audit log with your name" error={f.reason}><input required value={reason} onChange={(ev) => setReason(ev.target.value)} /></Field>
          </div>
          {error && !Object.keys(f).length && <ErrorNote error={error} />}
          <div className="row-end"><Button busy={busy}>Add teammate</Button></div>
        </form>
      )}
    </div>
  );
}

function Detail({ id, tiers, onChanged, onClose }) {
  const { data, error, loading, set, reload } = useResource(`/api/admin/events/${id}`);
  const toast = useToast();
  const [tier, setTier] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(null);
  const [actError, setActError] = useState(null);
  if (loading && !data) return <Loading />;
  if (error) return <ErrorNote error={error} />;
  const { event: e, verdict: v } = data;
  const run = async (kind, fn) => { setBusy(kind); setActError(null); try { await fn(); } catch (err) { setActError(err); } finally { setBusy(null); } };
  const override = (ev) => {
    ev.preventDefault();
    run('override', async () => {
      const r = await api(`/api/admin/events/${id}/override`, { method: 'POST', body: { tier, reason } });
      set(r); setTier(''); setReason(''); onChanged();
      toast(`${e.title} — tier set: ${r.delta === 0 ? 'no change in points' : `${pts(r.delta)} points`}`);
    });
  };
  const rescore = () => run('rescore', async () => {
    const r = await api(`/api/admin/events/${id}/rescore`, { method: 'POST', body: {} });
    set(r); onChanged();
    toast(`${e.title} — re-scored: ${r.result.from ?? 'none'} → ${r.result.to}`);
  });
  const f = actError?.fields ?? {};
  return (
    <Card title={e.title} description={`${e.playerName ?? 'Unknown player'} · ${e.kind}${e.stage ? ` (${e.stage})` : ''} · ${when(e.at)} · week ${e.week}`}
      actions={<div className="row"><Button kind="ghost" className="btn btn-ghost btn-sm" type="button" onClick={reload}>Refresh</Button><Button kind="ghost" className="btn btn-ghost btn-sm" type="button" onClick={onClose}>Close</Button></div>}>
      <div className="stack">
        <div className="row">
          <Badge tone="accent">{e.tierLabel ?? 'no tier'}</Badge> <strong>{pts(e.points)} {e.kind === 'attendance' ? 'LP' : 'points'}</strong>
          {e.overridden && <Badge tone="warn">changed by an admin</Badge>}
          {e.reverted && <Badge tone="warn">reverted</Badge>}
          {!e.scored && <Badge>not scored by the judge</Badge>}
          {e.url && <a href={e.url} target="_blank" rel="noreferrer">Open</a>}
        </div>
        <div>
          <div className="field-label">The judge's reasoning</div>
          <p>{e.rationale ?? <span className="muted">No reasoning recorded.</span>}</p>
          {e.summary && <p className="muted small">{e.summary}</p>}
        </div>
        {data.meeting && <Attendees id={id} title={e.title} meeting={data.meeting} onAdded={(r) => { set(r); onChanged(); }} />}
        {v && (
          <details>
            <summary className="small">Verdict: {v.relevant ? 'relevant' : 'not relevant'}{v.category ? ` (${v.category})` : ''} · gate {v.gateModel} · scorer {v.scoreModel ?? '-'} · {when(v.decidedAt)}</summary>
            <div className="stack">
              <div className="field-label">Gate answers</div>
              <pre className="code-block">{JSON.stringify(v.gateAnswers, null, 2)}</pre>
              <div className="field-label">Evidence the judge read</div>
              <pre className="code-block prompt-text">{JSON.stringify(v.evidence, null, 2)}</pre>
            </div>
          </details>
        )}
        {data.earlierVerdicts.length > 0 && (
          <details>
            <summary className="small">Judged before, on what had been written by then ({data.earlierVerdicts.length})</summary>
            <ul className="list">
              {data.earlierVerdicts.map((o, i) => <li key={i} className="list-row"><div>{o.relevant ? 'relevant' : 'not relevant'}: {o.rationale}<div className="muted small">gate {o.gateModel} · {when(o.decidedAt)}</div></div></li>)}
            </ul>
          </details>
        )}
        <div>
          <div className="field-label">Ledger</div>
          <table className="table">
            <thead><tr><th>Kind</th><th>Week</th><th>Points</th><th>Note</th></tr></thead>
            <tbody>{data.ledger.map((l) => <tr key={l.id}><td>{l.kind}</td><td>{l.week}</td><td>{pts(l.points)}</td><td className="small">{l.kind === 'social' || l.kind.startsWith('attendance') ? '' : l.note}</td></tr>)}</tbody>
          </table>
        </div>
        {data.overrides.length > 0 && (
          <div>
            <div className="field-label">Changes</div>
            <ul className="list">
              {data.overrides.map((o) => <li key={o.id} className="list-row"><div><strong>{o.source}</strong>: {o.from_tier ?? 'none'} → {o.to_tier} ({pts(o.to_points - o.from_points)})<div className="muted small">{o.reason} · {o.by_email ?? 'system'} · {when(o.created_at)}</div></div></li>)}
            </ul>
          </div>
        )}
        {data.disputes.length > 0 && (
          <div>
            <div className="field-label">Disputes</div>
            <ul className="list">
              {data.disputes.map((d) => <li key={d.id} className="list-row"><div><Badge tone={d.status === 'open' ? 'warn' : 'neutral'}>{d.status}</Badge> {d.note}<div className="muted small">{d.by_email} · {when(d.created_at)}{d.reply ? ` · reply: ${d.reply}` : ''}</div></div></li>)}
            </ul>
          </div>
        )}
        {e.kind !== 'attendance' && (
          <form className="stack" onSubmit={override}>
            <div className="field-label">Override the tier</div>
            <div className="grid-2">
              <Field label="New tier" error={f.tier}>
                <select required value={tier} onChange={(ev) => setTier(ev.target.value)}>
                  <option value="" disabled>Pick a tier</option>
                  {tiers.map((t) => <option key={t.id} value={t.id}>{t.label} ({t.points})</option>)}
                </select>
              </Field>
              <Field label="Why" hint="Recorded in the audit log and kept as feedback for the judge" error={f.reason}><input required value={reason} onChange={(ev) => setReason(ev.target.value)} /></Field>
            </div>
            {actError && !Object.keys(f).length && <ErrorNote error={actError} />}
            <div className="row-end">
              {e.rescorable && <Button kind="ghost" type="button" busy={busy === 'rescore'} onClick={rescore} title="Ask the judge again with the stored evidence and the current prompts and tiers">Re-score</Button>}
              <Button busy={busy === 'override'}>Set tier</Button>
            </div>
          </form>
        )}
      </div>
    </Card>
  );
}

function Disputes({ tiers, onOpen, onResolved }) {
  const [status, setStatus] = useState('open');
  const { data, error, loading, set, reload } = useResource(`/api/admin/disputes?status=${status}`);
  const toast = useToast();
  const [forms, setForms] = useState({});
  if (loading && !data) return <Loading />;
  if (error) return <ErrorNote error={error} />;
  const form = (id) => forms[id] ?? { tier: '', reply: '' };
  const resolve = async (d, action) => {
    try {
      const r = await api(`/api/admin/disputes/${d.id}/resolve`, { method: 'POST', body: { action, tier: form(d.id).tier || null, reply: form(d.id).reply } });
      if (status === 'open') set(r);
      else reload();
      onResolved();
      toast(action === 'accept' ? 'Accepted' : 'Rejected');
    } catch (err) { toast(err.message, 'error'); }
  };
  return (
    <Card title="Disputes" description="Players dispute their own events from their dashboard. Change the tier, waive an attendance penalty, or reject with a reply; the player sees the outcome."
      actions={(
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
          {['open', 'accepted', 'rejected', 'all'].map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      )}>
      {data.disputes.length === 0 ? <p className="muted">Nothing here.</p> : (
        <ul className="list">
          {data.disputes.map((d) => (
            <li key={d.id} className="list-row">
              <div className="stack" style={{ flex: 1 }}>
                <div><strong>{d.playerName}</strong> disputes <a href="#event" onClick={(e) => { e.preventDefault(); onOpen(d.eventId); }}>{d.kind} {d.ref}</a> (was {d.fromTier ?? 'no tier'}) <Badge tone={d.status === 'open' ? 'warn' : 'neutral'}>{d.status}</Badge></div>
                <div>“{d.note}”</div>
                <div className="muted small">{d.by} · {when(d.at)}{d.reply ? ` · reply: ${d.reply}` : ''}{d.toTier ? ` · new tier ${d.toTier}` : ''}</div>
                {d.status === 'open' && (
                  <div className="grid-3">
                    {d.kind === 'attendance' ? <span>Waive attendance penalty</span> : (
                      <select value={form(d.id).tier} onChange={(e) => setForms({ ...forms, [d.id]: { ...form(d.id), tier: e.target.value } })} aria-label="New tier">
                        <option value="">New tier (to accept)</option>
                        {tiers.map((t) => <option key={t.id} value={t.id}>{t.label} ({t.points})</option>)}
                      </select>
                    )}
                    <input placeholder="Reply to the player" value={form(d.id).reply} onChange={(e) => setForms({ ...forms, [d.id]: { ...form(d.id), reply: e.target.value } })} />
                    <div className="row">
                      <Button type="button" className="btn btn-primary btn-sm" disabled={d.kind !== 'attendance' && !form(d.id).tier} onClick={() => resolve(d, 'accept')}>Accept</Button>
                      <Button kind="ghost" type="button" className="btn btn-ghost btn-sm" disabled={!form(d.id).reply.trim()} onClick={() => resolve(d, 'reject')}>Reject</Button>
                    </div>
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export default function Events() {
  const [filters, setFilters] = useState({ player: '', kind: '', week: '', view: 'scored' });
  const [offset, setOffset] = useState(0);
  const [tab, setTab] = useState('events');
  const [selected, setSelected] = useState(null);
  const query = new URLSearchParams(Object.entries({ ...filters, offset: offset || '' }).filter(([, v]) => v)).toString();
  const { data, error, loading, reload } = useResource(`/api/admin/events?${query}`);
  const disputes = useResource('/api/admin/disputes?status=open');
  const open = (id) => { setSelected(id); setTab('events'); };
  const setFilter = (k, v) => { setOffset(0); setFilters({ ...filters, [k]: v }); };
  const tiers = data?.tiers ?? [];

  return (
    <div className="stack-lg">
      <div className="page-head">
        <h1>Events</h1>
        <p className="muted">Everything the judge scored, with its reasoning. Override a tier, ask the judge again, and settle players' disputes. Corrections never rewrite a closed week: they land in the open week.</p>
      </div>
      <div className="row">
        <Button type="button" kind={tab === 'events' ? 'secondary' : 'ghost'} onClick={() => setTab('events')}>Events</Button>
        <Button type="button" kind={tab === 'disputes' ? 'secondary' : 'ghost'} onClick={() => setTab('disputes')}>Disputes{disputes.data?.disputes.length ? ` (${disputes.data.disputes.length})` : ''}</Button>
      </div>
      {tab === 'disputes' ? <Disputes tiers={tiers} onOpen={open} onResolved={() => { reload(); disputes.reload(); setSelected(null); }} /> : (
        <>
          <Card>
            <div className="grid-3">
              <Field label="Player">
                <select value={filters.player} onChange={(e) => setFilter('player', e.target.value)}>
                  <option value="">Everyone</option>
                  {(data?.players ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </Field>
              <Field label="Kind">
                <select value={filters.kind} onChange={(e) => setFilter('kind', e.target.value)}>
                  <option value="">Any</option>
                  {(data?.kinds ?? []).map((k) => <option key={k} value={k}>{k}</option>)}
                </select>
              </Field>
              <Field label="Week (its closing date)"><input type="date" value={filters.week} onChange={(e) => setFilter('week', e.target.value)} /></Field>
              <Field label="Show">
                <select value={filters.view} onChange={(e) => setFilter('view', e.target.value)}>
                  <option value="scored">Scored events</option>
                  <option value="unscored">Verdicts that did not score</option>
                </select>
              </Field>
            </div>
          </Card>
          {selected && <Detail key={selected} id={selected} tiers={tiers} onChanged={() => { reload(); disputes.reload(); }} onClose={() => setSelected(null)} />}
          {error ? <ErrorNote error={error} /> : loading && !data ? <Loading /> : (
            <Card title={filters.view === 'scored' ? 'Scored events' : 'Not scored'}>
              {data.events.length === 0 ? <p className="muted">No events match.</p> : (
                <table className="table">
                  <thead><tr><th>When</th><th>Player</th><th>Kind</th><th>Event</th><th>Tier</th><th className="right">Points</th></tr></thead>
                  <tbody>
                    {data.events.map((e) => (
                      <tr key={e.id} onClick={() => { setSelected(e.id); window.scrollTo({ top: 0, behavior: 'smooth' }); }} style={{ cursor: 'pointer' }} className={selected === e.id ? 'selected' : ''}>
                        <td className="nowrap small">{when(e.at)}</td>
                        <td>{e.playerName ?? '-'}</td>
                        <td>{e.kind}{e.stage ? ` · ${e.stage}` : ''}</td>
                        <td>{e.title} {e.overridden && <Badge tone="warn">changed</Badge>} {e.dispute?.status === 'open' && <Badge tone="warn">disputed</Badge>}</td>
                        <td>{e.tierLabel ?? (e.size ? `size ${e.size}` : '-')}</td>
                        <td className="right">{pts(e.points)}{e.kind === 'attendance' && ' LP'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <div className="row-end">
                {offset > 0 && <Button kind="ghost" type="button" onClick={() => setOffset(Math.max(0, offset - 100))}>Newer</Button>}
                {data.nextOffset !== null && <Button kind="ghost" type="button" onClick={() => setOffset(data.nextOffset)}>Older</Button>}
              </div>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
