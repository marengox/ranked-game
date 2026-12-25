import { useEffect, useMemo, useState } from 'react';
import { Badge, Button, ErrorNote, Loading, useResource } from '../../ui.jsx';

// Admin > Logs: every event that came into the server for each player, what became of it and why (server/src/admin/logs.js).
const RANGES = [[1, 'Last 24 hours'], [3, 'Last 3 days'], [7, 'Last 7 days'], [14, 'Last 14 days'], [31, 'Last 31 days']];
const FILTERS = [
  ['all', 'All'], ['scored', 'Scored'], ['rejected', 'Rejected'], ['duplicate', 'Already counted'], ['waiting', 'Waiting'], ['held', 'Held back'],
  ['ignored', 'No stage'], ['lp', 'LP lines'], ['other', 'Other'],
];
const TONE = { scored: 'accent', rejected: 'warn', retrying: 'warn', waiting: 'neutral', duplicate: 'neutral', teammate: 'neutral', unsent: 'neutral', excluded: 'neutral', held: 'warn', ignored: 'neutral', lp: 'neutral', correction: 'warn', none: 'neutral' };
const filterOf = (e) => (['scored', 'rejected', 'duplicate', 'held', 'ignored', 'lp'].includes(e.outcome) ? e.outcome : ['waiting', 'retrying'].includes(e.outcome) ? 'waiting' : 'other');

const dt = (d) => (d ? new Date(d).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '–');
const hm = (d) => new Date(d).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
const dayLabel = (d) => new Date(d).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
const signed = (n, digits = 2) => (n == null ? '–' : `${n > 0 ? '+' : n < 0 ? '−' : '±'}${Math.abs(n).toFixed(digits)}`);
const pct = (p) => (p == null ? '–' : `${Math.round(p * 100)}%`);
const gap = (a, b) => {
  if (!a || !b) return null;
  const s = Math.round((new Date(b) - new Date(a)) / 1000);
  if (s < 0) return null;
  return s < 90 ? `${s}s` : s < 5400 ? `${Math.round(s / 60)}m` : s < 172800 ? `${Math.round(s / 360) / 10}h` : `${Math.round(s / 8640) / 10}d`;
};

function Odds({ odds, threshold }) {
  if (!odds) return null;
  const rows = [
    ['Real (yes)', odds.real, true],
    odds.category && [`Category: ${odds.category}`, odds.categoryProbability, odds.category !== 'not_relevant'],
    odds.notRelevant != null && ['Not relevant', odds.notRelevant, false],
  ].filter(Boolean).filter(([, p]) => p != null);
  if (!rows.length) return odds.refused ? <p className="muted small">The gate refused to answer.</p> : null;
  return (
    <div className="log-odds">
      {rows.map(([label, p, good]) => (
        <div key={label} className="log-odd">
          <span className="small">{label}</span>
          <span className="log-bar" title={`threshold ${pct(threshold)}`}>
            <i className={good ? 'good' : 'bad'} style={{ width: `${Math.round(p * 100)}%` }} />
            {threshold != null && <b style={{ left: `${Math.round(threshold * 100)}%` }} />}
          </span>
          <span className="log-num">{pct(p)}</span>
        </div>
      ))}
    </div>
  );
}

function EntryCard({ e, onOpen, threshold }) {
  return (
    <button type="button" className={`log-entry out-${e.outcome}`} onClick={() => onOpen(e)}>
      <div className="log-entry-top">
        <span className="log-time">{hm(e.at)}</span>
        <span className="log-what">{e.what}</span>
        <span className="muted small">{e.sourceLabel}</span>
        <span className="log-fill" />
        <Badge tone={TONE[e.outcome] ?? 'neutral'}>{e.outcomeLabel}</Badge>
      </div>
      <div className="log-title">{e.title}</div>
      {e.why && <div className="log-why small muted">{e.why}</div>}
      <div className="log-entry-foot small">
        {e.points ? <span>{signed(e.points, 0)} pts</span> : null}
        {e.lp != null && <span className={e.lp > 0 ? 'up' : e.lp < 0 ? 'dn' : ''}>{signed(e.lp)} LP</span>}
        {e.odds?.real != null && <span className="muted">real {pct(e.odds.real)}{threshold != null ? ` / ${pct(threshold)}` : ''}</span>}
        {(e.flags ?? []).map((f) => <span key={f} className="muted">· {f}</span>)}
      </div>
    </button>
  );
}

function PlayerCard({ player, entries, onOpen, threshold }) {
  const count = (o) => entries.filter((e) => filterOf(e) === o).length;
  const lp = entries.reduce((s, e) => s + (e.lp ?? 0), 0);
  let day = null;
  return (
    <section className="card log-player">
      <header className="card-head">
        <div>
          <h2>{player.name}{!player.active && <Badge>inactive</Badge>}</h2>
          <p className="muted small">{entries.length} events · {count('scored')} scored · {count('rejected')} rejected · {count('duplicate')} already counted · {count('waiting')} waiting · LP {signed(lp)}</p>
        </div>
      </header>
      {entries.length === 0 ? <p className="muted">Nothing in this range.</p> : (
        <div className="log-list">
          {entries.map((e) => {
            const d = dayLabel(e.at);
            const head = d !== day ? (day = d) : null;
            return <div key={e.id}>{head && <div className="log-day">{head}</div>}<EntryCard e={e} onOpen={onOpen} threshold={threshold} /></div>;
          })}
        </div>
      )}
    </section>
  );
}

const Section = ({ title, children }) => <div className="log-section"><div className="field-label">{title}</div>{children}</div>;
const KV = ({ rows }) => (
  <dl className="log-kv">{rows.filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
);
const Raw = ({ label, value }) => (value == null ? null : (
  <details><summary className="small">{label}</summary><pre className="code-block prompt-text">{typeof value === 'string' ? value : JSON.stringify(value, null, 2)}</pre></details>
));

function Conversation({ conversation, owner }) {
  if (!conversation?.messages?.length) return null;
  const names = new Map((conversation.participants ?? []).map((p) => [p.identity, p.name ?? p.identity]));
  const ours = new Set((conversation.participants ?? []).filter((p) => p.role === 'player').map((p) => String(p.identity)));
  return (
    <div className="log-convo">
      {conversation.messages.map((m, i) => {
        const mine = ours.has(String(m.sender)) || String(m.sender) === String(conversation.owner ?? owner ?? '');
        return (
          <div key={i} className={`log-msg${mine ? ' mine' : ''}${m.automated ? ' auto' : ''}`}>
            <div className="small muted">{names.get(m.sender) ?? m.sender}{m.to?.length ? ` → ${m.to.map((t) => names.get(t) ?? t).join(', ')}` : ''} · {dt(m.at)}{m.automated ? ' · automated' : ''}</div>
            <div className="log-msg-text">{m.text || <span className="muted">(no text)</span>}</div>
          </div>
        );
      })}
    </div>
  );
}

function Verdict({ v, threshold }) {
  if (!v) return <p className="muted small">No verdict: the judge was not asked (or not yet).</p>;
  return (
    <div className="stack-tight">
      <div className="row">
        <Badge tone={v.relevant ? 'accent' : 'warn'}>{v.relevant ? 'relevant' : 'not relevant'}</Badge>
        {v.category && v.category !== 'not_relevant' && <Badge>{v.category}</Badge>}
        {v.tier && v.tier !== 'none' && <Badge>tier {v.tier}</Badge>}
        {v.scorePending && <Badge tone="warn">scorer pending</Badge>}
      </div>
      <p>{v.rationale ?? <span className="muted">No reasoning recorded.</span>}</p>
      <Odds odds={v.odds} threshold={threshold} />
      <KV rows={[['Gate model', v.gateModel], ['Gate version', v.gateVersion], ['Scorer model', v.scoreModel], ['Scorer prompt', v.scoreVersion], ['Rules version', v.rulesVersion], ['Decided', dt(v.decidedAt)], ['Gate threshold (current)', pct(threshold)]]} />
      {v.gateModel && <div><div className="small muted">What the judge looked up and read</div><JudgeContext jc={v.judgeContext} /></div>}
      <Raw label="Gate answers (raw)" value={v.gateAnswers} />
      <Raw label="Evidence the judge read" value={v.evidence} />
    </div>
  );
}

// What the judge said before a new message had the conversation judged again, newest first.
function EarlierVerdicts({ list, threshold }) {
  if (!list?.length) return null;
  return (
    <details>
      <summary className="small">Judged before, on what had been written by then ({list.length})</summary>
      <div className="stack-tight">
        {list.map((v, i) => (
          <div key={i}>
            <p className="small"><Badge tone={v.relevant ? 'accent' : 'warn'}>{v.relevant ? 'relevant' : 'not relevant'}</Badge> {v.rationale} <span className="muted">{dt(v.decidedAt)} · {v.gateModel}</span></p>
            <Odds odds={v.odds} threshold={threshold} />
          </div>
        ))}
      </div>
    </details>
  );
}

function JudgeContext({ jc }) {
  if (!jc) return <p className="muted small">Not recorded: judged before the context was saved.</p>;
  return (
    <div className="stack-tight">
      {jc.memoryTools?.length ? (
        jc.lookups?.length ? (
          <ol className="log-lookups">
            {jc.lookups.map((l, i) => (
              <li key={i}>
                <div><b>{l.tool}</b> <code>{Object.values(l.args ?? {}).filter((v) => typeof v === 'string').join(' · ') || JSON.stringify(l.args)}</code> <span className="muted small">{l.stage} · {l.ms} ms · {l.chars} chars</span></div>
                <pre className="code-block prompt-text">{l.result || '(nothing)'}</pre>
              </li>
            ))}
          </ol>
        ) : <p className="muted small">The judge could search {jc.memoryTools.join(', ')} but did not.</p>
      ) : <p className="muted small">No memory tools were offered (no MCP source with tools allowed).</p>}
      <Raw label={`Context text in the prompt (${(jc.text ?? '').length} chars)`} value={jc.text || '(empty)'} />
    </div>
  );
}

function LedgerTable({ rows }) {
  if (!rows?.length) return <p className="muted small">No ledger rows: nothing was awarded.</p>;
  return (
    <table className="table">
      <thead><tr><th>Player</th><th>Kind</th><th>Week</th><th>Points</th><th>LP moved</th><th>LP after</th><th>Counted at</th></tr></thead>
      <tbody>{rows.map((r) => (
        <tr key={r.id}><td>{r.player}</td><td>{r.kind}{r.history ? ' (history)' : ''}</td><td>{r.week}</td><td>{signed(r.points, 0)}</td>
          <td>{signed(r.lp?.gain)}</td><td>{r.lp ? r.lp.lp.toFixed(2) : '–'}</td><td className="small">{dt(r.lp?.countedAt ?? r.event_at)}</td></tr>
      ))}</tbody>
    </table>
  );
}

function Timeline({ steps }) {
  const shown = steps.filter(([, at]) => at);
  if (!shown.length) return null;
  return (
    <ol className="log-timeline">
      {shown.map(([label, at], i) => <li key={label}><b>{label}</b> <span>{dt(at)}</span>{i > 0 && gap(shown[i - 1][1], at) && <em className="muted small"> +{gap(shown[i - 1][1], at)}</em>}</li>)}
    </ol>
  );
}

function Detail({ e, threshold, historyStart, onClose }) {
  const needs = e.detail !== false;
  const { data, error, loading } = useResource(needs ? `/api/admin/logs/${e.id}` : null);
  useEffect(() => {
    const key = (ev) => { if (ev.key === 'Escape') onClose(); };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [onClose]);
  const d = data ?? {};
  const ledger = d.ledger ?? [];
  const t = d.timings ?? {};
  const firstLp = ledger.find((r) => r.lp)?.lp;
  return (
    <div className="log-overlay" onClick={(ev) => { if (ev.target === ev.currentTarget) onClose(); }}>
      <div className="card log-panel" role="dialog" aria-label={e.title}>
        <header className="card-head">
          <div>
            <h2>{e.title}</h2>
            <p className="muted">{e.player ?? 'No player'} · {e.what} · {e.sourceLabel} · {dt(e.at)}</p>
          </div>
          <div className="row"><Badge tone={TONE[e.outcome] ?? 'neutral'}>{e.outcomeLabel}</Badge><Button kind="ghost" className="btn btn-ghost btn-sm" type="button" onClick={onClose}>Close</Button></div>
        </header>
        {needs && loading && !data ? <Loading /> : error ? <ErrorNote error={error} /> : (
          <div className="stack">
            <div className="log-five">
              <Section title="What">
                <KV rows={[['Event', e.what], ['Stage', e.stage], ['With', e.party], ['Points', e.points ? signed(e.points, 0) : '0'], ['LP moved', signed(e.lp)], ['LP after', e.lpAfter != null ? e.lpAfter.toFixed(2) : firstLp ? firstLp.lp.toFixed(2) : null], ['Tier', e.tier]]} />
                {e.breakdown && <KV rows={[['From tasks', signed(e.breakdown.tasks)], ['Penalties', signed(e.breakdown.penalties)], ['Raid', signed(e.breakdown.raid)], ['Net', signed(e.breakdown.net)], ['LP at close', e.breakdown.lp?.toFixed(2)]]} />}
              </Section>
              <Section title="When">
                <Timeline steps={[['Happened', e.at], ['Read by the server', t.seen_at ?? e.seenAt], ['Judged', t.classified_at ?? d.verdict?.decidedAt], ['Awarded', t.awarded_at], ['On the board', t.applied_at], ['Counts for LP at', firstLp?.countedAt]]} />
                {historyStart && <p className="muted small">History start: {dt(historyStart)}</p>}
              </Section>
              <Section title="Where">
                <KV rows={[['Source', e.sourceLabel], ['Channel', d.channel], ['Ref', d.key?.ref], ['Counts once under', d.key ? `${d.key.entryKey} · ${d.key.stage}` : null], ['Prospect', d.key?.prospect], ['Link', e.url ? <a href={e.url} target="_blank" rel="noreferrer">open</a> : null]]} />
              </Section>
            </div>
            <Section title="Why">
              {(!d.verdict || e.why !== d.verdict.rationale) && <p>{e.why ?? d.reason ?? <span className="muted">No reason recorded.</span>}</p>}
              {(d.verdict || e.odds) && <Verdict v={d.verdict ?? { relevant: e.outcome !== 'rejected', rationale: e.why, odds: e.odds }} threshold={threshold} />}
              <EarlierVerdicts list={d.earlierVerdicts} threshold={threshold} />
              {d.signal && <KV rows={[['Classified as', d.signal.stage ?? 'not yet'], ['Counterparty', d.signal.counterparty], ['Reason', d.signal.reason], ['Model', d.signal.model], ['Error', d.signal.judge_error]]} />}
              {d.pr && <KV rows={[['Size', d.pr.size], ['Judge size', d.pr.judge_size], ['Judge reason', d.pr.reason], ['Summary', d.pr.summary], ['Judge error', d.pr.judge_error], ['Override', d.pr.override_by && `${d.pr.override_by}: ${d.pr.override_reason}`], ['Reverted', d.pr.reverted_at && dt(d.pr.reverted_at)]]} />}
            </Section>
            {needs && (
              <Section title="How">
                {d.state && <KV rows={[['Pipeline state', d.state.state], ['Settled', d.state.settled ? 'yes' : 'no'], ['Delayed (judge unreachable)', d.state.delayed ? 'yes' : null], ['Last update', dt(d.state.updatedAt)]]} />}
                <LedgerTable rows={ledger} />
                {d.teammates?.length > 0 && <p className="small">Teammates' progress settled with it: {d.teammates.map((x) => `${signed(x.gain)} LP${x.after ? ' (after it, at the 0 floor)' : ' (before it)'}`).join(', ')}</p>}
                {d.counted?.length > 0 && <KV rows={d.counted.map((o) => [`Counted ${o.stage}`, `${o.source}:${o.ref} at ${dt(o.occurred_at)} (${o.status})`])} />}
                {d.rivals?.length > 1 && (
                  <div>
                    <div className="small muted">Every sighting of this stage with this person:</div>
                    <ul className="list small">{d.rivals.map((r) => <li key={`${r.source}:${r.ref}`}>{dt(r.occurred_at)} · {r.player} · {r.source}:{r.ref} · {r.state}{r.settled ? ', settled' : ''}</li>)}</ul>
                  </div>
                )}
                {d.stages && <KV rows={d.stages.map((s) => [`${s.stage}${s.continued ? ' (follow-up)' : ''}`, `${dt(s.at)}${s.at < historyStart ? ' · before the history start' : ''}`])} />}
                {d.candidates && <KV rows={d.candidates.map((c) => [`Candidate ${c.stage}`, `${c.source}:${c.ref} · ${c.state}`])} />}
              </Section>
            )}
            {d.conversation && <Section title={`Context: the conversation (${d.conversation.messages?.length ?? 0} messages)`}><Conversation conversation={d.conversation} /></Section>}
            {needs && (
              <Section title="Raw">
                <Raw label="Candidate payload" value={d.payload} />
                <Raw label="Classification" value={d.classification} />
                <Raw label="Ledger note" value={d.note} />
                <Raw label="Record" value={d.pr ?? d.signal ?? null} />
                <Raw label="Log entry" value={e} />
              </Section>
            )}
            {!needs && <Raw label="Log entry" value={e} />}
          </div>
        )}
      </div>
    </div>
  );
}

export default function Logs() {
  const [days, setDays] = useState(3);
  const [player, setPlayer] = useState('');
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(null);
  const { data, error, loading, reload } = useResource(`/api/admin/logs?days=${days}`);
  const players = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.players ?? []).filter((p) => !player || p.id === player).map((p) => ({
      ...p,
      entries: p.entries.filter((e) => (filter === 'all' || filterOf(e) === filter)
        && (!q || [e.title, e.why, e.party, e.what, e.sourceLabel].some((s) => String(s ?? '').toLowerCase().includes(q)))),
    }));
  }, [data, player, filter, search]);

  return (
    <div className="stack-lg logs-page">
      <div className="page-head">
        <h1>Logs</h1>
        <p className="muted">Every event that came into the server, per player: what it was, when it happened and was read, where it came from, why it scored or not (the judge's reasoning and probabilities), and how it moved LP. Click an event for everything behind it.</p>
      </div>
      <section className="card">
        <div className="log-controls">
          <select value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Range">{RANGES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          <select value={player} onChange={(e) => setPlayer(e.target.value)} aria-label="Player">
            <option value="">Every player</option>
            {(data?.players ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <input type="search" placeholder="Search titles, reasons, people" value={search} onChange={(e) => setSearch(e.target.value)} />
          <Button kind="secondary" type="button" onClick={reload} busy={loading}>Refresh</Button>
        </div>
        <div className="row log-filters">
          {FILTERS.map(([v, l]) => <Button key={v} type="button" kind={filter === v ? 'secondary' : 'ghost'} className={`btn btn-${filter === v ? 'secondary' : 'ghost'} btn-sm`} onClick={() => setFilter(v)}>{l}</Button>)}
        </div>
        {data && <p className="muted small">From {dt(data.from)} to {dt(data.to)} · history starts {dt(data.historyStart)} · gate threshold {pct(data.threshold)}</p>}
      </section>
      {error ? <ErrorNote error={error} /> : loading && !data ? <Loading /> : (
        <div className="log-grid">
          {players.map((p) => <PlayerCard key={p.id} player={p} entries={p.entries} onOpen={setOpen} threshold={data.threshold} />)}
        </div>
      )}
      {open && <Detail key={open.id} e={open} threshold={data?.threshold} historyStart={data?.historyStart} onClose={() => setOpen(null)} />}
    </div>
  );
}
