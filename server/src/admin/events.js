// Scored events, the judge's verdicts, admin overrides, re-scores and disputes.
//
// An event is a ledger row that awarded work (kind pr, outreach, social, attendance, ...; corrections such as 'override',
// 'revert', 'outreach-reversal' and 'ship' belong to the event they correct), joined with the judge's verdict when there
// is one. Events the judge rejected never reach the ledger: they are listed as verdicts that did not score.
//
// The ledger is append-only, so an override never edits an event: it adds a kind 'override' row whose ref starts with
// the event's key ('owner/repo#12@admin@<uuid>', 'social:<ref>@admin@<uuid>'), for the difference between the new tier's
// points and what the event has earned so far. Like every late correction it lands in the event's week while that week
// is open, otherwise in the open week (engine/weeks.js ledgerWeek). The verdict row takes the new tier so the game
// shows it, and event_overrides, judge_feedback and the audit log record who changed what and why.
//
// Each teammate's outreach or reply with a person is an event of its own, with the verdict on their own conversation:
// whatever is done to it leaves a colleague's alone. A meeting is one event per teammate who was paid for it, all with
// the one verdict on it. An override or a dispute is about one teammate's event and leaves that verdict alone; a re-score
// is about the meeting, so when it no longer counts everyone's event falls to none. An admin can add a teammate who was there but whom Google Meet could not see.
import { randomUUID } from 'node:crypto';
import { HttpError } from '../http/util.js';
import { ValidationError } from '../core/settings.js';
import { audit } from '../core/audit.js';
import { prRef, outreachRef, outreachLedgerRef, outreachVerdictRef, awardVerdictRef } from '../engine/event-index.js';
import { Store } from '../engine/store.js';
import { IMPACT_TIERS, PLAYERS } from '../engine/rules.js';
import { weekOf } from '../engine/weeks.js';

export const CORRECTION_KINDS = ['override', 'attendance-refund', 'revert', 'outreach-reversal', 'ship'];
const PAGE = 100;
const MAX_EVIDENCE = 20_000;

// Event ids are opaque to the browser: base64url of [type, kind, ref]; type 'l' is a ledger event, 'v' a verdict that
// did not score.
export const eventId = (type, kind, ref) => Buffer.from(JSON.stringify([type, kind, ref])).toString('base64url');
export function parseEventId(id) {
  try {
    const [type, kind, ref] = JSON.parse(Buffer.from(String(id), 'base64url').toString('utf8'));
    if ((type === 'l' || type === 'v') && typeof kind === 'string' && typeof ref === 'string' && kind && ref) return { type, kind, ref };
  } catch { /* fall through */ }
  throw new HttpError(404, 'not_found', 'No such event');
}
// The prefix every correction of an event carries in its ledger ref (before the first '@').
export const eventKey = (type, kind, ref) => (type === 'l' && kind === 'pr' ? ref : `${type === 'v' ? 'verdict:' : ''}${kind}:${ref.replaceAll('@', '%40')}`);

const ledgerSelect = (source) => `
  SELECT l.id, l.player, l.week::text AS week, l.points::float8 AS base_points, l.kind, l.ref, l.note, l.event_at, l.created_at,
         v.kind AS v_kind, v.ref AS v_ref, v.tier AS v_tier, v.points AS v_points, v.rationale, v.relevant, v.category, v.score_pending,
         v.gate_model, v.score_model, v.decided_at, v.evidence IS NOT NULL AS has_evidence,
         p.title AS pr_title, p.url AS pr_url, p.size AS pr_size, p.reason AS pr_reason, p.summary AS pr_summary, p.reverted_at,
         o.prospect, o.label AS o_label, COALESCE(a.title, o.title) AS o_title, o.reason AS o_reason, o.stage AS o_stage, o.status AS o_status, o.source AS o_source, o.ref AS o_ref
    FROM ${source} l
    LEFT JOIN prs p ON l.kind = 'pr' AND ${prRef} = l.ref
    LEFT JOIN LATERAL (SELECT * FROM outreach o WHERE l.kind = 'outreach' AND ${outreachRef} = ${outreachLedgerRef} LIMIT 1) o ON true
    LEFT JOIN LATERAL (SELECT c.payload->>'title' AS title FROM outreach_candidates c WHERE l.kind = 'outreach' AND c.award_ref = l.ref LIMIT 1) a ON true
    LEFT JOIN LATERAL (SELECT * FROM verdicts v WHERE
        v.ref = CASE WHEN l.kind = 'outreach' THEN ${awardVerdictRef} ELSE l.ref END
        AND v.kind = ANY(CASE WHEN l.kind = 'pr' THEN ARRAY['pr','direct'] ELSE ARRAY[l.kind] END)
      ORDER BY v.decided_at DESC LIMIT 1) v ON true`;
const LEDGER_EVENT = `l.kind <> ALL($1::text[]) AND l.ref NOT LIKE '%@restored@%'`;

// A bounded scalar lookup keeps PostgreSQL from hashing the entire scored history before reading a single page.
const VERDICT_SELECT = `
  SELECT v.kind, v.ref, v.tier, v.points, v.rationale, v.relevant, v.category, v.score_pending, v.gate_model, v.score_model, v.decided_at,
         v.evidence->>'player' AS player, COALESCE(v.evidence->>'title', v.evidence->>'summary', v.evidence->>'subject') AS title,
         v.evidence->>'url' AS url, COALESCE(v.evidence->>'at', v.evidence->>'occurredAt', v.evidence->>'mergedAt') AS at
    FROM verdicts v
   WHERE (CASE WHEN v.kind = 'outreach' THEN (
           SELECT 1 FROM outreach o JOIN ledger l ON l.kind = 'outreach' AND ${outreachLedgerRef} = ${outreachRef}
            WHERE ${outreachVerdictRef} = v.ref
           UNION ALL SELECT 1 FROM outreach_candidates c WHERE c.source = split_part(v.ref, ':', 1) AND c.ref = substr(v.ref, strpos(v.ref, ':') + 1) AND c.award_ref IS NOT NULL LIMIT 1)
         ELSE (
           SELECT 1 FROM ledger l WHERE l.ref = v.ref AND l.kind = CASE WHEN v.kind = 'direct' THEN 'pr' ELSE v.kind END LIMIT 1)
         END) IS NULL`;

// A meeting's ledger event: { base: its ledger ref without the player, ref: its calendar event }, or null.
function meetingOf(ev, row = {}) {
  const base = /^(.*:meeting)(@.*)?$/s.exec(ev.ref)?.[1];
  if (ev.type !== 'l' || ev.kind !== 'outreach' || !base || (row.o_stage && row.o_stage !== 'meeting')) return null;
  return { base, ref: (row.o_source === 'calendar' ? row.o_ref : null) ?? /#([^#]+):meeting$/.exec(base)?.[1] ?? null };
}

const evidenceNote = (note) => { try { const e = JSON.parse(note); return e && typeof e === 'object' ? e : {}; } catch { return {}; } };
const playerName = (id) => PLAYERS.find((p) => p.id === id)?.name ?? id;
const tierLabel = (id) => IMPACT_TIERS.find((t) => t.id === id)?.label ?? id;

function ledgerEvent(r, corrections, latest, disputes) {
  const key = eventKey('l', r.kind, r.ref);
  const dispute = disputes.get(`${r.kind}\u0001${r.ref}`);
  const waived = r.kind === 'attendance' && dispute?.status === 'accepted';
  const note = r.kind === 'social' || r.kind === 'attendance' ? evidenceNote(r.note) : {};
  const title = r.pr_title ?? (r.o_label || r.o_title || r.prospect || null) ?? note.title ?? (r.kind === 'attendance' ? 'Standup' : null) ?? r.ref;
  const tier = latest.get(key)?.to_tier ?? r.v_tier ?? null;
  return {
    id: eventId('l', r.kind, r.ref), scored: true, kind: r.kind, ref: r.ref, player: r.player, playerName: playerName(r.player),
    at: r.event_at, week: r.week, title, url: r.pr_url ?? note.url ?? null, stage: r.o_stage ?? null, size: r.pr_size ?? null,
    points: waived ? 0 : Math.round((r.base_points + (corrections.get(key) ?? 0)) * 100) / 100, basePoints: r.base_points,
    tier, tierLabel: tier ? tierLabel(tier) : null, judgeTier: r.v_tier ?? null,
    rationale: r.rationale ?? r.pr_reason ?? r.o_reason ?? note.reason ?? null, summary: r.pr_summary ?? null,
    relevant: r.relevant ?? null, category: r.category ?? null, judgedBy: r.score_model ?? r.gate_model ?? null, judgedAt: r.decided_at ?? null,
    verdict: r.v_kind ? { kind: r.v_kind, ref: r.v_ref } : null, rescorable: Boolean(r.has_evidence),
    overridden: latest.has(key), reverted: Boolean(r.reverted_at), dispute: dispute ?? null,
  };
}
function verdictEvent(r, latest, disputes) {
  const key = eventKey('v', r.kind, r.ref);
  const tier = latest.get(key)?.to_tier ?? r.tier;
  const at = r.at && !Number.isNaN(Date.parse(r.at)) ? r.at : r.decided_at;
  return {
    id: eventId('v', r.kind, r.ref), scored: false, kind: r.kind, ref: r.ref, player: r.player ?? null, playerName: r.player ? playerName(r.player) : null,
    at, week: weekOf(at), title: r.title ?? r.ref, url: r.url ?? null, stage: null, size: null,
    points: latest.has(key) ? Number(latest.get(key).to_points) : 0, basePoints: 0,
    tier, tierLabel: tierLabel(tier), judgeTier: r.tier, rationale: r.rationale, summary: null, relevant: r.relevant, category: r.category,
    judgedBy: r.score_model ?? r.gate_model, judgedAt: r.decided_at, verdict: { kind: r.kind, ref: r.ref }, rescorable: true,
    overridden: latest.has(key), reverted: false, dispute: disputes.get(`verdict:${r.kind}\u0001${r.ref}`) ?? null,
  };
}

async function annotations(db, keys, refs) {
  const corr = keys.length ? await db.query(`SELECT split_part(ref, '@', 1) AS key, sum(points)::float8 AS points FROM ledger WHERE kind = 'override' AND split_part(ref, '@', 1) = ANY($1) GROUP BY 1`, [keys]) : { rows: [] };
  const over = keys.length ? await db.query(`SELECT DISTINCT ON (event_kind, event_ref) event_kind, event_ref, to_tier, to_points::float8 AS to_points FROM event_overrides
      WHERE event_kind || chr(1) || event_ref = ANY($1) ORDER BY event_kind, event_ref, id DESC`, [refs.map(([k, r]) => `${k}\u0001${r}`)]) : { rows: [] };
  const disp = keys.length ? await db.query(`SELECT DISTINCT ON (event_kind, event_ref) id, event_kind, event_ref, status, note, reply, created_at, resolved_at FROM disputes
      WHERE event_kind || chr(1) || event_ref = ANY($1) ORDER BY event_kind, event_ref, id DESC`, [refs.map(([k, r]) => `${k}\u0001${r}`)]) : { rows: [] };
  const corrections = new Map(corr.rows.map((r) => [r.key, r.points]));
  // event_overrides and disputes store a verdict-only event's kind as 'verdict:<kind>'.
  const keyOf = (kind, ref) => (kind.startsWith('verdict:') ? eventKey('v', kind.slice(8), ref) : eventKey('l', kind, ref));
  const latest = new Map(over.rows.map((r) => [keyOf(r.event_kind, r.event_ref), r]));
  const disputes = new Map(disp.rows.map((r) => [`${r.event_kind}\u0001${r.event_ref}`, { id: r.id, status: r.status, note: r.note, reply: r.reply, at: r.created_at, resolvedAt: r.resolved_at }]));
  return { corrections, latest, disputes };
}
// Where an event's overrides and disputes are filed: ledger events by their ledger kind, verdict-only ones as 'verdict:<kind>'.
const fileKind = (ev) => (ev.type === 'v' ? `verdict:${ev.kind}` : ev.kind);

// Jump between distinct leading keys of the (kind, ref) indexes. A DISTINCT
// scan of the full ledger and verdict history would dominate a 100-row page.
const kindKeys = (table) => `
  (SELECT kind FROM ${table} ORDER BY kind LIMIT 1)
  UNION ALL
  SELECT next.kind FROM ${table}_kinds prev CROSS JOIN LATERAL
    (SELECT kind FROM ${table} WHERE kind > prev.kind ORDER BY kind LIMIT 1) next`;
const EVENT_KINDS = `WITH RECURSIVE ledger_kinds AS (${kindKeys('ledger')}), verdicts_kinds AS (${kindKeys('verdicts')})
  SELECT kind FROM ledger_kinds WHERE kind <> ALL($1::text[]) UNION SELECT kind FROM verdicts_kinds ORDER BY 1`;

// filters: { player, kind, week, view: 'scored' | 'unscored', offset }.
export async function listEvents(db, { player = null, kind = null, week = null, view = 'scored', offset = 0, limit = PAGE } = {}) {
  if (week !== null && !/^\d{4}-\d{2}-\d{2}$/.test(week)) throw new ValidationError({ week: 'must be a date (YYYY-MM-DD)' });
  if (!['scored', 'unscored'].includes(view)) throw new ValidationError({ view: 'must be scored or unscored' });
  const off = Math.max(0, Number(offset) || 0);
  const lim = Math.min(Math.max(Number(limit) || PAGE, 1), PAGE);
  let events;
  if (view === 'scored') {
    const { rows } = await db.query(`WITH page AS MATERIALIZED (SELECT * FROM ledger l
      WHERE ${LEDGER_EVENT} AND ($2::text IS NULL OR l.player = $2) AND ($3::text IS NULL OR l.kind = $3) AND ($4::date IS NULL OR l.week = $4::date)
      ORDER BY l.event_at DESC, l.id DESC LIMIT $5 OFFSET $6)
      ${ledgerSelect('page')} ORDER BY l.event_at DESC, l.id DESC`, [CORRECTION_KINDS, player, kind, week, lim + 1, off]);
    const page = rows.slice(0, lim);
    const { corrections, latest, disputes } = await annotations(db, page.map((r) => eventKey('l', r.kind, r.ref)), page.map((r) => [r.kind, r.ref]));
    events = { list: page.map((r) => ledgerEvent(r, corrections, latest, disputes)), more: rows.length > lim };
  } else {
    const { rows } = await db.query(`${VERDICT_SELECT} AND ($1::text IS NULL OR v.evidence->>'player' = $1) AND ($2::text IS NULL OR v.kind = $2)
      ORDER BY v.decided_at DESC LIMIT $3 OFFSET $4`, [player, kind, week ? 1000 : lim + 1, week ? 0 : off]);
    const { latest, disputes } = await annotations(db, rows.map((r) => eventKey('v', r.kind, r.ref)), rows.map((r) => [`verdict:${r.kind}`, r.ref]));
    let list = rows.map((r) => verdictEvent(r, latest, disputes));
    if (week) list = list.filter((e) => e.week === week).slice(off, off + lim + 1);
    events = { list: list.slice(0, lim), more: list.length > lim };
  }
  const kinds = (await db.query(EVENT_KINDS, [CORRECTION_KINDS])).rows.map((r) => r.kind);
  return { events: events.list, nextOffset: events.more ? off + lim : null, kinds, players: PLAYERS.map((p) => ({ id: p.id, name: p.name })), tiers: IMPACT_TIERS };
}

// One event in full, or a 404.
export async function getEvent(db, id) {
  const ev = parseEventId(id);
  let event, verdict = null, meeting = null;
  if (ev.type === 'l') {
    const { rows } = await db.query(`${ledgerSelect('ledger')} WHERE ${LEDGER_EVENT} AND l.kind = $2 AND l.ref = $3`, [CORRECTION_KINDS, ev.kind, ev.ref]);
    if (!rows.length) throw new HttpError(404, 'not_found', 'No such event');
    const { corrections, latest, disputes } = await annotations(db, [eventKey('l', ev.kind, ev.ref)], [[ev.kind, ev.ref]]);
    event = ledgerEvent(rows[0], corrections, latest, disputes);
    meeting = meetingOf(ev, rows[0]);
    if (meeting) event.stage ??= 'meeting';
    if (meeting) meeting.counts = !rows[0].o_status || rows[0].o_status === 'counted';
    if (rows[0].v_kind) verdict = (await db.query('SELECT * FROM verdicts WHERE kind = $1 AND ref = $2', [rows[0].v_kind, rows[0].v_ref])).rows[0];
  } else {
    const { rows } = await db.query(`${VERDICT_SELECT} AND v.kind = $1 AND v.ref = $2`, [ev.kind, ev.ref]);
    if (!rows.length) throw new HttpError(404, 'not_found', 'No such event');
    const { latest, disputes } = await annotations(db, [eventKey('v', ev.kind, ev.ref)], [[`verdict:${ev.kind}`, ev.ref]]);
    event = verdictEvent(rows[0], latest, disputes);
    verdict = (await db.query('SELECT * FROM verdicts WHERE kind = $1 AND ref = $2', [ev.kind, ev.ref])).rows[0];
  }
  return { ...event, _ev: ev, _verdict: verdict, _meeting: meeting };
}

const evidenceOf = (v) => {
  const text = JSON.stringify(v?.evidence ?? null);
  return text.length > MAX_EVIDENCE ? { truncated: true, text: text.slice(0, MAX_EVIDENCE) } : v?.evidence ?? null;
};
// The verdicts a new judgement replaced, newest first (a conversation judged again, Store.reopenCandidate).
export async function earlierVerdicts(db, kind, ref) {
  return (await db.query('SELECT verdict, replaced_at FROM earlier_verdicts WHERE kind = $1 AND ref = $2 ORDER BY id DESC', [kind, ref])).rows.map(({ verdict: v, replaced_at: replacedAt }) => ({
    relevant: v.relevant, category: v.category, rationale: v.rationale, gateModel: v.gate_model, gateVersion: v.gate_version, gateAnswers: v.gate_answers, decidedAt: v.decided_at, replacedAt }));
}

// Everyone paid for a meeting, first one first: [{ id, player, playerName, points, basis, addedBy, reason }]. id: their event.
async function attendeesOf(db, meeting) {
  const [awards, { rows }] = await Promise.all([new Store(db).meetingAwards(meeting),
    db.query('SELECT player, basis, added_by, reason FROM meeting_attendees WHERE ref = $1', [meeting.ref ?? meeting.base])]);
  const known = new Map(rows.map((r) => [r.player, r]));
  const { corrections } = await annotations(db, awards.map((a) => eventKey('l', 'outreach', a.ref)), awards.map((a) => ['outreach', a.ref]));
  return awards.map((a) => ({ id: eventId('l', 'outreach', a.ref), player: a.player, playerName: playerName(a.player),
    points: Math.round((a.points + (corrections.get(eventKey('l', 'outreach', a.ref)) ?? 0)) * 100) / 100,
    basis: known.get(a.player)?.basis ?? null, addedBy: known.get(a.player)?.added_by ?? null, reason: known.get(a.player)?.reason ?? null }));
}

// Adds a teammate who was in a counted meeting but whom the calendar and Google Meet do not show (two people on one
// computer): the points the others got, once per person, recorded with who added them and why. Returns { points }.
export async function addAttendee(db, id, { player, reason, actor, now = new Date() }) {
  const why = typeof reason === 'string' ? reason.trim() : '';
  if (!PLAYERS.some((p) => p.id === player)) throw new ValidationError({ player: 'pick a teammate' });
  if (!why || why.length > 1000) throw new ValidationError({ reason: 'say why, in at most 1000 characters' });
  return new Store(db, { now: () => now }).tx(async (s) => {
    const { _ev: ev, _meeting: meeting, ...event } = await getEvent(s, id);
    if (!meeting) throw new HttpError(409, 'conflict', 'Only a meeting can have more than one teammate');
    if (!meeting.counts) throw new HttpError(409, 'conflict', 'This meeting does not count any more');
    const by = actor?.email ?? 'admin', ref = meeting.ref ?? meeting.base;
    await s.query(`INSERT INTO meeting_attendees (ref, player, basis, added_by, reason, created_at) VALUES ($1, $2, 'admin', $3, $4, $5)
      ON CONFLICT (ref, player) DO UPDATE SET basis = 'admin', added_by = $3, reason = $4 WHERE NOT meeting_attendees.credited`, [ref, player, by, why, now]);
    if (!await s.payAttendee({ ...meeting, at: event.at, player, note: `Added by ${PLAYERS.find((p) => p.email === by)?.name ?? 'an admin'}: was in the meeting` })) {
      throw new HttpError(409, 'conflict', `${playerName(player)} already has the points for this meeting`);
    }
    await s.query('UPDATE meeting_attendees SET credited = true WHERE ref = $1 AND player = $2', [ref, player]);
    const { rows: [award] } = await s.query("SELECT points::float8 AS points FROM ledger WHERE kind = 'outreach' AND ref = $1", [`${meeting.base}@${player}`]);
    await audit(s, actor, 'event.attendee', eventKey(ev.type, ev.kind, ev.ref), { player, points: award.points, reason: why });
    return { points: award.points };
  });
}

// The admin's view of one event: the event, the verdict (gate answers, evidence), every ledger row, overrides and disputes.
export async function eventDetail(db, id) {
  const { _ev: ev, _verdict: v, _meeting: meeting, ...event } = await getEvent(db, id);
  const key = eventKey(ev.type, ev.kind, ev.ref);
  const [attendees, earlier, ledger, overrides, disputes] = await Promise.all([
    meeting ? attendeesOf(db, meeting) : null, v ? earlierVerdicts(db, v.kind, v.ref) : [],
    db.query(`SELECT id, week::text AS week, points::float8 AS points, kind, ref, note, event_at, created_at FROM ledger
      WHERE ((kind = $1 OR ($1 = 'attendance' AND kind = 'attendance-refund')) AND ref = $2 AND $3) OR (kind = 'override' AND split_part(ref, '@', 1) = $4) ORDER BY id`, [ev.kind, ev.ref, ev.type === 'l', key]),
    db.query(`SELECT id, source, from_tier, to_tier, from_points::float8 AS from_points, to_points::float8 AS to_points, reason, by_email, created_at
      FROM event_overrides WHERE event_kind = $1 AND event_ref = $2 ORDER BY id`, [fileKind(ev), ev.ref]),
    db.query(`SELECT d.id, d.status, d.note, d.reply, d.from_tier, d.to_tier, d.created_at, d.resolved_at, u.email AS by_email, r.email AS resolved_by
      FROM disputes d LEFT JOIN users u ON u.id = d.user_id LEFT JOIN users r ON r.id = d.resolved_by
      WHERE d.event_kind = $1 AND d.event_ref = $2 ORDER BY d.id`, [fileKind(ev), ev.ref]),
  ]);
  return {
    event,
    verdict: v ? {
      kind: v.kind, ref: v.ref, relevant: v.relevant, category: v.category, tier: v.tier, points: v.points, rationale: v.rationale,
      gateModel: v.gate_model, gateVersion: v.gate_version, gateAnswers: v.gate_answers, scoreModel: v.score_model, scoreVersion: v.score_version,
      scorePending: v.score_pending, rulesVersion: v.rules_version, decidedAt: v.decided_at, evidence: evidenceOf(v),
    } : null,
    earlierVerdicts: earlier,
    // teammates: who can still be added. None once the meeting no longer counts (its prospect was excluded).
    meeting: attendees && { attendees, teammates: meeting.counts ? PLAYERS.filter((p) => !attendees.some((a) => a.player === p.id)).map((p) => ({ id: p.id, name: p.name })) : [] },
    ledger: ledger.rows, overrides: overrides.rows, disputes: disputes.rows, tiers: IMPACT_TIERS,
  };
}

// Sets an event's tier: the ledger gets the difference, the verdict the tier, and the change is recorded and audited.
// source: 'override' | 'rescore' | 'dispute'. Returns { changed, delta, from }.
export async function applyTier(db, id, options) {
  const now = options.now ?? new Date();
  const store = new Store(db, { now: () => now });
  return store.tx((s) => applyTierInTx(s, id, options));
}

async function applyTierInTx(s, id, { tier, reason, source = 'override', actor, now = s.now(), verdictUpdate = null }) {
  const target = IMPACT_TIERS.find((t) => t.id === tier);
  if (!target) throw new ValidationError({ tier: `must be one of ${IMPACT_TIERS.map((t) => t.id).join(', ')}` });
  const why = typeof reason === 'string' ? reason.trim() : '';
  if (!why || why.length > 1000) throw new ValidationError({ reason: 'say why, in at most 1000 characters' });
  // Lock the original event, not a correction row (there may be none yet).
  // The subsequent reads see all adjustments committed by the preceding writer.
  const ev = parseEventId(id);
  const table = ev.type === 'l' ? 'ledger' : 'verdicts';
  await s.query(`SELECT 1 FROM ${table} WHERE kind = $1 AND ref = $2 FOR UPDATE`, [ev.kind, ev.ref]);
  const { _verdict: v, _meeting: meeting, ...event } = await getEvent(s, id);
  if (event.kind === 'attendance') throw new HttpError(409, 'conflict', 'Attendance is not scored by tier');
  if (!event.player || !PLAYERS.some((p) => p.id === event.player)) throw new HttpError(409, 'conflict', 'This event has no player to score');
  const delta = Math.round((target.points - event.points) * 100) / 100;
  if (delta === 0 && event.tier === tier && source === 'dispute') return { changed: false, delta, from: event.tier };
  if (delta === 0 && event.tier === tier && !verdictUpdate) throw new HttpError(409, 'conflict', 'The event already has that tier');
  const key = eventKey(ev.type, ev.kind, ev.ref);
  const ledgerRef = delta !== 0 ? `${key}@${source === 'override' ? 'admin' : source}@${randomUUID()}` : null;
  if (ledgerRef) {
    await s.award({ player: event.player, eventAt: event.at, points: delta, kind: 'override', ref: ledgerRef, note: `${event.tierLabel ?? (event.size ? `size ${event.size}` : 'No tier')} → ${target.label}` });
  }
  if (v) {
    if (verdictUpdate) {
      const u = verdictUpdate;
      await s.query(`UPDATE verdicts SET gate_model = $3, gate_version = $4, relevant = $5, category = $6, gate_answers = $7, score_model = $8, score_version = $9,
        rationale = $10, score_pending = false, decided_at = $11 WHERE kind = $1 AND ref = $2`,
      [v.kind, v.ref, u.gateModel, u.gateVersion, u.relevant, u.category ?? null, JSON.stringify(u.gateAnswers ?? {}), u.scoreModel ?? null, u.scoreVersion ?? null, u.rationale, now]);
    }
    // The verdict on a joint meeting is about everyone who was in it, not only about this teammate's event.
    const shared = !verdictUpdate && meeting && (await s.meetingAwards(meeting)).length > 1;
    if (!shared) await s.query('UPDATE verdicts SET tier = $3, points = $4 WHERE kind = $1 AND ref = $2', [v.kind, v.ref, tier, Math.round(target.points)]);
  }
  if (ev.type === 'l' && ev.kind === 'pr' && source !== 'rescore') {
    await s.query(`UPDATE prs SET override_by = $2, override_reason = $3, override_at = $4 WHERE repo || '#' || number = $1`, [ev.ref, actor?.email ?? 'admin', why, now]);
  }
  await s.query(`INSERT INTO event_overrides (event_kind, event_ref, player, source, from_tier, to_tier, from_points, to_points, reason, ledger_ref, by_user, by_email, created_at)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
  [fileKind(ev), ev.ref, event.player, source, event.tier, tier, event.points, target.points, why, ledgerRef, actor?.id ?? null, actor?.email ?? null, now]);
  if (source !== 'rescore') {
    await s.query('INSERT INTO judge_feedback (kind, ref, from_value, to_value, reason, by_email, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7)',
      [v?.kind ?? ev.kind, v?.ref ?? ev.ref, event.tier ?? String(event.points), tier, why, actor?.email ?? 'admin', now]);
  }
  await audit(s, actor, `event.${source}`, key, { player: event.player, from: event.tier, to: tier, points: { from: event.points, to: target.points }, reason: why });
  return { changed: delta !== 0 || event.tier !== tier, delta, from: event.tier };
}

// Asks the judge again with the stored evidence. evaluate(evidence) -> a verdict (engine/relevance.js createEvaluator).
export async function rescoreEvent(db, id, { evaluate, actor, now = new Date() }) {
  const { _verdict: v, _ev: ev, _meeting: meeting, ...event } = await getEvent(db, id);
  if (!v?.evidence) throw new HttpError(409, 'conflict', 'This event has no stored evidence to re-score');
  const fresh = await evaluate(v.evidence);
  if (!fresh || typeof fresh.tier !== 'string') throw new HttpError(502, 'judge_failed', 'The judge gave no verdict');
  // A pipeline stage is classify-only: still valid, it keeps the points it was awarded from the points table (its
  // verdict carries none), so only the verdict's record changes. No longer valid, it falls to none below.
  if (v.kind === 'outreach' && fresh.relevant) {
    await db.tx(async (t) => {
      await t.query(`UPDATE verdicts SET gate_model = $3, gate_version = $4, relevant = true, category = $5, gate_answers = $6, rationale = $7, score_pending = false, decided_at = $8
        WHERE kind = $1 AND ref = $2`, [v.kind, v.ref, fresh.gateModel, fresh.gateVersion, fresh.category ?? null, JSON.stringify(fresh.gateAnswers ?? {}), fresh.rationale, now]);
      await audit(t, actor, 'event.rescore', eventKey(ev.type, ev.kind, ev.ref), { player: event.player, from: event.tier, to: event.tier, points: { from: event.points, to: event.points }, reason: `Re-scored: ${String(fresh.rationale ?? '').slice(0, 900)}` });
    });
    return { changed: false, delta: 0, from: event.tier, to: event.tier, rationale: fresh.rationale };
  }
  const change = { tier: fresh.relevant ? fresh.tier : 'none', reason: `Re-scored: ${String(fresh.rationale ?? '').slice(0, 900)}`, source: 'rescore', actor, now };
  const result = await new Store(db, { now: () => now }).tx(async (s) => {
    const own = await applyTierInTx(s, id, { ...change, verdictUpdate: fresh });
    // A meeting that does not count counts for nobody who was in it.
    for (const other of meeting ? await attendeesOf(s, meeting) : []) {
      if (other.id !== id && (await getEvent(s, other.id)).points !== 0) await applyTierInTx(s, other.id, change);
    }
    return own;
  });
  return { ...result, to: fresh.relevant ? fresh.tier : 'none', rationale: fresh.rationale };
}

// Disputes.
export async function openDispute(db, id, { user, player, note }) {
  const text = typeof note === 'string' ? note.trim() : '';
  if (!text || text.length > 1000) throw new ValidationError({ note: 'say what is wrong, in at most 1000 characters' });
  const { _ev: ev, _meeting, ...event } = await getEvent(db, id);
  if (!player || event.player !== player.id) throw new HttpError(403, 'not_yours', 'You can only dispute your own events');
  if (event.kind === 'attendance' && event.dispute?.status === 'accepted') throw new HttpError(409, 'conflict', 'This penalty was already waived');
  if (event.dispute?.status === 'open') throw new HttpError(409, 'conflict', 'This event is already disputed');
  await db.tx(async (t) => {
    await t.query('INSERT INTO disputes (event_kind, event_ref, player, user_id, note, from_tier) VALUES ($1, $2, $3, $4, $5, $6)', [fileKind(ev), ev.ref, player.id, user.id, text, event.tier]);
    await audit(t, user, 'dispute.open', eventKey(ev.type, ev.kind, ev.ref), { player: player.id });
  });
}

export async function listDisputes(db, { status = 'open' } = {}) {
  if (!['open', 'accepted', 'rejected', 'all'].includes(status)) throw new ValidationError({ status: 'must be open, accepted, rejected or all' });
  const { rows } = await db.query(`SELECT d.id, d.event_kind, d.event_ref, d.player, d.note, d.status, d.reply, d.from_tier, d.to_tier, d.created_at, d.resolved_at,
      u.email AS by_email, r.email AS resolved_by FROM disputes d LEFT JOIN users u ON u.id = d.user_id LEFT JOIN users r ON r.id = d.resolved_by
     WHERE $1 = 'all' OR d.status = $1 ORDER BY d.id DESC LIMIT 200`, [status]);
  return rows.map((r) => {
    const verdictOnly = r.event_kind.startsWith('verdict:');
    return {
      id: r.id, eventId: eventId(verdictOnly ? 'v' : 'l', verdictOnly ? r.event_kind.slice(8) : r.event_kind, r.event_ref), kind: verdictOnly ? r.event_kind.slice(8) : r.event_kind,
      ref: r.event_ref, player: r.player, playerName: playerName(r.player), note: r.note, status: r.status, reply: r.reply,
      fromTier: r.from_tier, toTier: r.to_tier, by: r.by_email, at: r.created_at, resolvedAt: r.resolved_at, resolvedBy: r.resolved_by,
    };
  });
}

// action 'accept' (a tier override or an attendance refund) or 'reject' (with a reply to the player).
export async function resolveDispute(db, disputeId, { action, tier = null, reply = '' }, actor, now = new Date()) {
  const d = (await db.query('SELECT * FROM disputes WHERE id = $1', [Number(disputeId)])).rows[0];
  if (!d) throw new HttpError(404, 'not_found', 'No such dispute');
  if (d.status !== 'open') throw new HttpError(409, 'conflict', 'This dispute is already resolved');
  const text = typeof reply === 'string' ? reply.trim() : '';
  if (text.length > 1000) throw new ValidationError({ reply: 'must be at most 1000 characters' });
  if (!['accept', 'reject'].includes(action)) throw new ValidationError({ action: 'must be accept or reject' });
  if (action === 'reject' && !text) throw new ValidationError({ reply: 'tell the player why' });
  const attendance = d.event_kind === 'attendance';
  if (attendance && tier !== null) throw new ValidationError({ tier: 'attendance has no tier' });
  const verdictOnly = d.event_kind.startsWith('verdict:');
  const id = eventId(verdictOnly ? 'v' : 'l', verdictOnly ? d.event_kind.slice(8) : d.event_kind, d.event_ref);
  await db.tx(async (t) => {
    const { rows } = await t.query(`UPDATE disputes SET status = $2, reply = $3, to_tier = $4, resolved_by = $5, resolved_at = $6 WHERE id = $1 AND status = 'open' RETURNING id`,
      [d.id, action === 'accept' ? 'accepted' : 'rejected', text || null, action === 'accept' ? tier : null, actor?.id ?? null, now]);
    if (!rows.length) throw new HttpError(409, 'conflict', 'This dispute is already resolved');
    const store = new Store(t, { now: () => now, inTx: true });
    if (action === 'accept' && attendance) {
      // One refund per meeting/player. Scoring restores only the LP actually lost, never work points.
      await store.award({ player: d.player, eventAt: now, kind: 'attendance-refund', ref: d.event_ref, points: 0,
        note: JSON.stringify({ title: 'Attendance refund', reason: 'Dispute accepted' }) });
    } else if (action === 'accept') {
      await applyTierInTx(store, id,
        { tier, reason: `Dispute accepted: ${text || d.note}`.slice(0, 1000), source: 'dispute', actor, now });
    }
    await audit(t, actor, `dispute.${action}`, String(d.id), { player: d.player, event: d.event_ref, tier: action === 'accept' ? tier : null });
  });
}
