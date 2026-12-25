// The admin's observability log (Admin > Logs): every piece of work that came into the server for each player, what
// became of it and why, in one timeline. Read-only: it joins what the pipelines already record.
//
//   candidate  c  a stage the outreach pipeline saw (email, LinkedIn, calendar, Drive, signed notices): outreach_candidates,
//                 with its verdict (verdicts kind 'outreach', ref '<source>:<ref>'), its timings (outreach_timings), whether
//                 it counted (an outreach row from the same source and ref) and the ledger award and LP it moved
//   read       r  a stored conversation (LinkedIn chat, Gmail thread) active in the window that gave no stage, and why
//   pr         p  a merged PR (prs) with its verdict and award
//   verdict    v  any other judged event (social posts, direct commits) with its award
//   held       h  an outreach or reply held back at an upgrade (engine/outreach-pipeline.js conversationStages): never judged
//   signal     s  a signed-document notice or customer folder (signals) and how it was classified
//   ledger     l  a ledger row nothing above explains: attendance, overrides, reverts, raids
//   teammates  t  a teammates' progress line (computed by the scorer, engine/scoring.js)
//   close      d  a game day's close line
//
// listLogs returns a summary per entry; logEntry(id) the full record: raw payloads, the judge's answers and
// probabilities, the evidence it read, every ledger row, timings and LP lines.
import { HttpError } from '../http/util.js';
import { ValidationError } from '../core/settings.js';
import { readSettings } from '../core/settings.js';
import { Store, isExchange } from '../engine/store.js';
import { readCareer } from '../engine/view.js';
import { historyStart, closeInstant } from '../engine/weeks.js';
import { conversationStages, stagesOf } from '../engine/outreach-pipeline.js';
import { conversationRef, conversationRefSql } from '../engine/conversation.js';
import { isOwnAddress } from '../engine/counterparty-intake.js';
import { isMachineAddress } from '../connectors/google/gmail.js';
import { outreachLedgerRef } from '../engine/event-index.js';
import { CORRECTION_KINDS, earlierVerdicts, eventKey } from './events.js';

const DAY_MS = 86_400_000;
const MAX_DAYS = 31;
const MAX_EVIDENCE = 40_000;
const STAGES = 'outreach|reply|meeting|qualified|deal';
const baseOf = (ref) => String(ref).replace(new RegExp(`:(${STAGES})(@.*)?$`), ':$1');
const iso = (d) => (d ? new Date(d).toISOString() : null);
const num = (v) => (v == null ? null : Number(v));
const round = (v, n = 2) => (v == null || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 10 ** n) / 10 ** n);
const json = (text) => { try { return JSON.parse(text); } catch { return null; } };

export const logId = (...parts) => Buffer.from(JSON.stringify(parts)).toString('base64url');
function parseLogId(id) {
  try {
    const parts = JSON.parse(Buffer.from(String(id), 'base64url').toString('utf8'));
    if (Array.isArray(parts) && 'crpvslho'.includes(parts[0]) && parts.slice(1).every((p) => typeof p === 'string' || typeof p === 'number')) return parts;
  } catch { /* fall through */ }
  throw new HttpError(404, 'not_found', 'No such log entry');
}

const SOURCES = {
  email: 'Gmail', linkedin: 'LinkedIn messages', calendar: 'Google Calendar', drive: 'Google Drive', signed: 'Signed document',
  github: 'GitHub', x: 'X', social: 'Social', attendance: 'Standups', admin: 'Admin', engine: 'Scoring engine',
};
const sourceLabel = (s) => SOURCES[s] ?? s;
const STAGE_LABEL = { outreach: 'Outreach', reply: 'Reply', meeting: 'Meeting', qualified: 'Qualified', deal: 'Deal' };

// The gate's answers as numbers: { real, category, categoryProbability, notRelevant }.
export function gateOdds(answers) {
  if (!Array.isArray(answers)) return null;
  const real = answers.find((a) => a?.name === 'real');
  const cat = answers.find((a) => a?.name === 'category');
  const odds = Array.isArray(cat?.probabilities) ? cat.probabilities : [];
  return {
    real: round(real?.probability, 3),
    category: cat?.choice ?? null,
    categoryProbability: round(odds.find((o) => o.value === cat?.choice)?.probability, 3),
    notRelevant: round(odds.find((o) => o.value === 'not_relevant')?.probability, 3),
    refused: answers.some((a) => a?.type === 'refusal'),
  };
}

const verdictSummary = (v) => (v ? {
  relevant: v.relevant, category: v.category, tier: v.tier, points: v.points, rationale: v.rationale, odds: gateOdds(v.gate_answers),
  gateModel: v.gate_model, scoreModel: v.score_model, decidedAt: iso(v.decided_at), scorePending: v.score_pending,
} : null);
// judgeContext (relevance.js): the context text the prompts read and every memory lookup the judge made. Verdicts from
// before it was recorded have none.
const verdictFull = (v) => {
  if (!v) return null;
  const { judgeContext = null, ...evidence } = v.evidence ?? {};
  const text = JSON.stringify(v.evidence ? evidence : null);
  return {
    ...verdictSummary(v), kind: v.kind, ref: v.ref, gateVersion: v.gate_version, scoreVersion: v.score_version, rulesVersion: v.rules_version,
    gateAnswers: v.gate_answers, judgeContext, evidence: text.length > MAX_EVIDENCE ? { truncated: true, text: text.slice(0, MAX_EVIDENCE) } : v.evidence ? evidence : null,
  };
};

// LP lines from the scorer: ledger id -> the event's line; and every teammates' progress and close line per player.
async function lpLines(store, now) {
  const { players } = await readCareer(store, now);
  const byLedger = new Map(), teammates = [], days = [];
  for (const p of players) {
    for (const e of p.events ?? []) {
      if (e.kind === 'teammates') teammates.push({ player: p.id, ...e });
      else if (e.id != null) byLedger.set(e.id, { player: p.id, gain: e.gain, lp: e.lp, countedAt: e.at, day: e.day });
    }
    for (const d of p.days ?? []) days.push({ player: p.id, ...d });
  }
  return { byLedger, teammates, days };
}
const lpOf = (lines, rows) => {
  const hits = rows.map((r) => lines.byLedger.get(r.id)).filter(Boolean);
  return hits.length ? round(hits.reduce((s, h) => s + h.gain, 0)) : null;
};

const outcomeLabel = {
  scored: 'Scored', rejected: 'Rejected by the judge', duplicate: 'Already counted', excluded: 'Excluded prospect', waiting: 'Waiting',
  teammate: 'Counted for a teammate', unsent: 'Never sent', retrying: 'Retrying', held: 'Held back', ignored: 'No stage', lp: 'LP line', correction: 'Correction', none: 'Scored 0',
};
const entry = (e) => ({ ...e, outcomeLabel: outcomeLabel[e.outcome] ?? e.outcome });

// Who was paid for the outreach or reply with a person: a function of { party, stage } that gives their player ids.
// Rows from before parties were keyed (migration 099) and people behind a relay are found as Store.exchangeState does.
async function exchangePlayers(store, events) {
  const parties = [...new Set(events.map((e) => e.party).filter(Boolean))];
  const id = (party, stage) => `${party}\u0001${stage}`;
  const entries = new Map(parties.flatMap((party) => ['outreach', 'reply'].map((stage) => [id(party, stage), new Set([party])])));
  for (const r of (await store.query("SELECT entry_key, dedup_key, stage FROM outreach WHERE dedup_key = ANY($1) AND entry_key <> dedup_key AND stage IN ('outreach', 'reply')", [parties])).rows) entries.get(id(r.dedup_key, r.stage))?.add(r.entry_key);
  for (const party of parties) for (const stage of ['outreach', 'reply']) for (const key of await store.creditedBehindRelay(party, stage)) entries.get(id(party, stage)).add(key);
  const refs = [...entries].flatMap(([key, set]) => [...set].map((entry) => `${entry}:${key.split('\u0001').at(-1)}`));
  const paid = new Map();
  for (const r of (await store.query(`SELECT DISTINCT ${outreachLedgerRef} AS ref, l.player FROM ledger l WHERE l.kind = 'outreach' AND ${outreachLedgerRef} = ANY($1)`, [refs])).rows) paid.set(r.ref, [...paid.get(r.ref) ?? [], r.player]);
  return ({ party, stage }) => [...new Set([...entries.get(id(party, stage)) ?? []].flatMap((entry) => paid.get(`${entry}:${stage}`) ?? []))];
}

// Outreach and replies held back at an upgrade, oldest first: [{ event, channel, store, conversation, ... }]. event is what
// Store.recordAutomatic takes, should an admin award it; it is then no longer held. alreadyCounted: awarding it would add
// nothing, because the player has that stage with that person from elsewhere, or a teammate had it first (countedFor).
async function heldStages(store, conversations) {
  const from = new Map(conversations.map((s) => [{ ...s.conversation, channel: s.channel, owner: s.conversation?.owner ?? s.store, player: s.player }, s]));
  const { held } = await conversationStages(store, [...from.keys()], { excluded: await store.excludedProspects() });
  if (!held.length) return [];
  const paid = await exchangePlayers(store, held.map((h) => h.event));
  return held.map(({ item, event: { conversation, ...event } }) => {
    const countedFor = paid(event);
    return { ...from.get(item), event: { ...event, key: event.party, alreadyCounted: countedFor.length > 0, countedFor } };
  })
    .sort((a, b) => a.event.at.localeCompare(b.event.at));
}
const HELD = 'Reached before the last upgrade, and never offered for scoring by the version that read it. Held back until an admin decides.';
// Every held stage, whatever its date (cli.js held-outreach).
export async function heldOutreach(db) {
  return (await heldStages(new Store(db), await storedConversations(db))).map(({ event }) => event);
}

// Why a stored conversation gave no stage on or after the history start (stagesOf, as offer() reads it).
function noStageReason(conversation, player, { since, newcomersSince }) {
  const found = stagesOf({ ...conversation, player }, { since, newcomersSince });
  const messages = conversation.messages ?? [];
  const owner = String(conversation.owner ?? '').toLowerCase();
  if (!conversation.participants?.some((p) => p.role === 'party' && !p.automated)) return 'Nobody outside the company is on it (teammates and automated senders are not parties).';
  if (!messages.some((m) => m.sender === owner && !m.automated)) return 'The player never wrote in it, and a reply only counts once the player answers.';
  if (found.length && found.every((e) => e.at < since)) {
    return `Its stages (${found.map((e) => `${e.stage} on ${e.at.slice(0, 10)}`).join(', ')}) are all from before the history start (${since.slice(0, 10)}).`;
  }
  if (!found.length) return 'No outreach or reply: the player\'s messages are not to an outside person, or only to people already on the conversation who have not answered since.';
  return 'Its stages were found but not offered yet: they show up after the next pass.';
}

// What became of the mail an email stage was read from. Until migration 110 a draft was read as sent mail; a thread stored
// since then (reader) holds only what went out, so this is asked only of verdicts from before (oldRule). 'never': the thread is stored, and neither that mail nor any later one
// from the player to that person is in it. 'gone': the mailbox was read again without drafts and holds no exchange in the
// thread any more, so it was a draft or a mail deleted since, which can't be told apart. null: it was sent, it was
// somebody else's message, or nothing stored can tell.
function unsentMail(c, thread, readers) {
  if (!isExchange(c.stage) || !c.mail || c.reopened_at) return null;
  const { sender, at } = c.mail;
  if (thread) {
    if (!thread.reader) return null;
    const sent = thread.messages.filter((m) => m.sender === sender || m.sender === thread.owner);
    return sent.some((m) => Date.parse(m.at) === Date.parse(at) || (Date.parse(m.at) >= Date.parse(at) && (!m.to || m.to.includes(c.party)))) ? null : 'never';
  }
  return readers.has(sender) && !isOwnAddress(c.party) && !isMachineAddress(c.party) ? 'gone' : null;
}

// Stored conversations: LinkedIn chats (Unipile checkpoints) and Gmail threads, each with its player.
async function storedConversations(db) {
  const out = [];
  const unipile = (await db.query(`SELECT p.id AS player, c.external_id FROM connections c JOIN players p ON p.user_id = c.user_id WHERE c.connector = 'unipile'`)).rows;
  // Players' LinkedIn ids (connectors/unipile/messages.js teamOf): a chat stored before a teammate was known has them as a party.
  const team = new Set((await db.query(`SELECT lower(t.value) AS id FROM sync_state s CROSS JOIN LATERAL jsonb_each_text(s.value::jsonb) AS t WHERE s.key = 'unipile_team'
    UNION SELECT lower(value) FROM sync_state WHERE key LIKE 'unipile\\_member:%'`)).rows.map((r) => r.id));
  const asTeam = (c) => (c?.participants?.some((p) => p.role === 'party' && team.has(p.identity))
    ? { ...c, participants: c.participants.map((p) => (p.role === 'party' && team.has(p.identity) ? { ...p, role: 'player' } : p)) } : c);
  for (const u of unipile) {
    const state = json((await db.query('SELECT value FROM sync_state WHERE key = $1', [`unipile_chats:${u.external_id}`])).rows[0]?.value ?? '{}') ?? {};
    for (const c of Object.values(state.conversations ?? {})) out.push({ channel: 'linkedin', player: u.player, store: u.external_id, conversation: asTeam(c) });
  }
  const owners = new Map((await db.query('SELECT p.id, lower(u.email) AS email FROM players p JOIN users u ON u.id = p.user_id')).rows.map((r) => [r.email, r.id]));
  const gmail = await db.query("SELECT owner, ref, payload FROM gmail_evidence WHERE kind = 'conversations'").catch(() => ({ rows: [] }));
  for (const g of gmail.rows) out.push({ channel: 'email', player: owners.get(String(g.owner).toLowerCase()) ?? g.owner, store: g.owner, conversation: g.payload });
  return out;
}

// filters: { days (1..31), player }. -> { from, to, historyStart, threshold, players: [{ id, name, active, entries }] }
export async function listLogs(db, { days = 3, player = null, now = new Date() } = {}) {
  const span = Number(days);
  if (!Number.isInteger(span) || span < 1 || span > MAX_DAYS) throw new ValidationError({ days: `must be 1 to ${MAX_DAYS}` });
  const to = new Date(now), from = new Date(+to - span * DAY_MS);
  const store = new Store(db, { now: () => to });
  const since = historyStart();
  const [players, ledger, lines, candidates, allCandidateRefs, prs, verdicts, signals, excluded, settings, began, readers] = await Promise.all([
    db.query('SELECT id, name, active FROM players ORDER BY position, created_at, id'),
    store.ledgerRows(),
    lpLines(store, to),
    db.query(`SELECT c.source, c.ref, c.prospect, c.entry_key, c.stage, c.occurred_at, c.state, c.settled, c.delayed, c.updated_at,
        c.payload->>'player' AS player, c.payload->'players' AS players, COALESCE(c.payload->>'label', c.payload->>'title') AS title, c.payload->>'party' AS party,
        c.payload->>'fullReadAt' AS full_read_at, c.payload->>'continued' AS continued, c.reopened_at, c.award_ref,
        -- The message of ours the stage was read from, when it was one of ours.
        (SELECT jsonb_build_object('sender', m->>'sender', 'at', m->>'at') FROM jsonb_array_elements(c.payload->'conversation'->'messages') AS m
          WHERE c.source = 'email' AND (m->>'at')::timestamptz = (c.payload->>'at')::timestamptz AND EXISTS (SELECT 1 FROM jsonb_array_elements(c.payload->'conversation'->'participants') AS p
            WHERE p->>'identity' = m->>'sender' AND p->>'role' = 'player') LIMIT 1) AS mail, jsonb_array_length(COALESCE(v.evidence->'judgeContext'->'lookups', '[]'::jsonb)) AS lookups,
        t.seen_at, t.classified_at, t.awarded_at, t.applied_at, o.status AS o_status,
        v.relevant, v.category, v.rationale, v.gate_answers, v.gate_model, v.score_model, v.tier, v.points AS v_points, v.decided_at, v.score_pending
      FROM outreach_candidates c
      LEFT JOIN outreach_timings t ON t.source = c.source AND t.ref = c.ref
      LEFT JOIN outreach o ON o.source = c.source AND o.ref = c.ref AND o.stage = c.stage
      LEFT JOIN verdicts v ON v.kind = 'outreach' AND v.ref = c.source || ':' || c.ref
      WHERE c.occurred_at >= $1 AND c.occurred_at < $2`, [from, to]),
    db.query(`SELECT DISTINCT source, ${conversationRefSql('ref')} AS base_ref FROM outreach_candidates`),
    db.query(`SELECT p.repo, p.number, p.player, p.title, p.url, p.merged_at, p.size, p.judge_size, p.reason, p.summary, p.judge_error, p.reverted_at, p.override_by,
        v.kind AS v_kind, v.relevant, v.category, v.rationale, v.gate_answers, v.gate_model, v.score_model, v.tier, v.points AS v_points, v.decided_at, v.score_pending
      FROM prs p LEFT JOIN LATERAL (SELECT * FROM verdicts v WHERE v.ref = p.repo || '#' || p.number AND v.kind IN ('pr', 'direct') ORDER BY v.decided_at DESC LIMIT 1) v ON true
      WHERE p.merged_at >= $1 AND p.merged_at < $2`, [from, to]),
    db.query(`SELECT v.*, v.evidence->>'player' AS player, COALESCE(v.evidence->>'title', v.evidence->>'summary', v.evidence->>'subject') AS title, v.evidence->>'url' AS url,
        v.evidence->>'source' AS v_source, COALESCE(v.evidence->>'at', v.evidence->>'occurredAt', v.evidence->>'mergedAt', v.decided_at::text) AS at
      FROM verdicts v WHERE v.kind NOT IN ('outreach', 'pr')
        AND COALESCE(v.evidence->>'at', v.evidence->>'occurredAt', v.evidence->>'mergedAt', v.decided_at::text)::timestamptz >= $1
        AND COALESCE(v.evidence->>'at', v.evidence->>'occurredAt', v.evidence->>'mergedAt', v.decided_at::text)::timestamptz < $2`, [from, to]).catch(() => ({ rows: [] })),
    db.query('SELECT ref, source, occurred_at, sender, subject, stage, counterparty, reason, model, judge_error, judged_at, player FROM signals WHERE occurred_at >= $1 AND occurred_at < $2', [from, to]),
    db.query('SELECT prospect FROM excluded_prospects'),
    readSettings(db),
    store.scoringSince(),
    // The mailboxes whose stored threads have all been read without drafts (connectors/google/mailbox.js).
    db.query("SELECT substr(key, length('gmail_reader:') + 1) AS owner FROM sync_state WHERE key LIKE 'gmail\\_reader:%'"),
  ]);
  const excludedSet = new Set(excluded.rows.map((r) => r.prospect));
  const byBase = new Map();
  for (const r of ledger) {
    const key = `${r.kind}\u0001${r.kind === 'outreach' ? baseOf(r.ref) : r.ref}`;
    (byBase.get(key) ?? byBase.set(key, []).get(key)).push(r);
  }
  const covered = new Set();
  const take = (kind, ref, mine = () => true) => {
    const rows = (byBase.get(`${kind}\u0001${ref}`) ?? []).filter(mine);
    for (const r of rows) covered.add(r.id);
    return rows;
  };
  const out = [];

  const conversations = await storedConversations(db);
  const threads = new Map(conversations.filter((s) => s.channel === 'email').map((s) => [`${s.store}\u0001${s.conversation.ref}`, s.conversation]));
  const cleanReaders = new Set(readers.rows.map((r) => r.owner));
  const paidFor = await exchangePlayers(store, candidates.rows.filter((c) => isExchange(c.stage)).map((c) => ({ party: c.entry_key, stage: c.stage })));
  // An outreach or reply is one teammate's own: its award is the candidate's (migration 111) and nobody else's.
  for (const c of candidates.rows.filter((x) => isExchange(x.stage))) {
    const base = `${c.entry_key}:${c.stage}`;
    const award = c.award_ref ?? (c.o_status === 'counted' ? base : null);
    const mine = award ? take('outreach', baseOf(award), (r) => r.ref === award || r.ref.startsWith(`${award}@restored@`)) : [];
    const paid = paidFor({ party: c.entry_key, stage: c.stage });
    const oldRule = Boolean(began.judge_rule && c.decided_at && +new Date(c.decided_at) < Date.parse(began.judge_rule));
    const unsent = oldRule ? unsentMail(c, threads.get(`${c.mail?.sender}\u0001${conversationRef(c.ref)}`), cleanReaders) : null;
    let outcome;
    if (c.state === 'pending') outcome = c.delayed ? 'retrying' : 'waiting';
    else if (mine.length) outcome = 'scored';
    else if (c.state === 'ready' && !c.settled) outcome = 'waiting';
    else if (paid.includes(c.player)) outcome = 'duplicate';
    else if (unsent === 'never') outcome = 'unsent';
    else if (c.state === 'irrelevant') outcome = 'rejected';
    else if (excludedSet.has(c.prospect)) outcome = 'excluded';
    else outcome = paid.length ? 'teammate' : 'none';
    const name = c.title || c.party || c.prospect, what = STAGE_LABEL[c.stage];
    const why = {
      waiting: c.state === 'pending' ? 'Waiting for the judge.' : 'Waiting behind an earlier candidate for the same person.',
      retrying: 'The judge could not be reached; retrying.',
      duplicate: `${what} with ${c.party ?? name} already counted for ${c.player}, from another conversation.`,
      unsent: 'Read from a draft: no such mail went out in this thread.',
      excluded: `${c.prospect} is an excluded prospect.`,
      teammate: `${what} with ${c.party ?? name} already counted for ${paid.join(', ')}, and this one could only count for whoever reached them first.`,
      none: 'It counted, but no points were recorded for it.',
    }[outcome] ?? c.rationale;
    for (const who of new Set([c.player, ...mine.map((r) => r.player)])) {
      const rows = mine.filter((r) => r.player === who);
      out.push(entry({
        id: logId('c', c.source, c.ref), type: 'candidate', player: who, at: iso(c.occurred_at), seenAt: iso(c.seen_at),
        source: c.source, sourceLabel: sourceLabel(c.source), what, stage: c.stage, title: name, party: c.party ?? c.prospect,
        outcome, points: rows.reduce((s, r) => s + Number(r.points), 0), lp: lpOf(lines, rows), why,
        odds: gateOdds(c.gate_answers), category: c.category,
        flags: [c.continued === 'true' && 'follow-up on an older conversation', c.full_read_at && 'found by a full read', c.reopened_at && 'judged again after a new message',
          Number(c.lookups) > 0 && `${c.lookups} memory lookup${Number(c.lookups) === 1 ? '' : 's'}`,
          oldRule && outcome === 'rejected' && 'judged before the current rule',
          unsent === 'gone' && outcome === 'rejected' && 'no longer in the mailbox: a draft or a deleted mail',
          unsent === 'never' && outcome === 'scored' && 'read from a draft that was never sent'].filter(Boolean),
      }));
    }
  }

  for (const c of candidates.rows.filter((x) => !isExchange(x.stage))) {
    const base = `${c.entry_key}:${c.stage}`;
    const all = byBase.get(`outreach\u0001${base}`) ?? [];
    // Everyone paid for it has it in their list: a joint meeting's candidate names only the teammate it was first read from.
    const owners = [...new Set([...(Array.isArray(c.players) && c.players.length ? c.players : [c.player]), ...(c.o_status === 'counted' ? all.map((r) => r.player) : [])])];
    for (const who of owners) {
      const mine = c.o_status === 'counted' ? take('outreach', base, (r) => r.player === who) : [];
      let outcome;
      if (c.state === 'pending') outcome = c.delayed ? 'retrying' : 'waiting';
      else if (c.state === 'irrelevant') outcome = 'rejected';
      else if (mine.length) outcome = 'scored';
      else if (!c.settled) outcome = 'waiting';
      else if (excludedSet.has(c.prospect)) outcome = 'excluded';
      else outcome = 'duplicate';
      const holders = [...new Set(all.map((r) => r.player))];
      out.push(entry({
        id: logId('c', c.source, c.ref), type: 'candidate', player: who, at: iso(c.occurred_at), seenAt: iso(c.seen_at),
        source: c.source, sourceLabel: sourceLabel(c.source), what: STAGE_LABEL[c.stage] ?? c.stage, stage: c.stage, title: c.title || c.party || c.prospect,
        party: c.party ?? c.prospect, outcome, points: mine.length ? mine.reduce((s, r) => s + Number(r.points), 0) : 0, lp: lpOf(lines, mine),
        why: outcome === 'duplicate' ? `${STAGE_LABEL[c.stage] ?? c.stage} with ${c.title || c.party || c.prospect} already counted${holders.length ? ` for ${holders.join(', ')}` : ''}.`
          : outcome === 'excluded' ? `${c.prospect} is an excluded prospect.` : outcome === 'waiting' ? (c.state === 'pending' ? 'Waiting for the judge.' : 'Waiting behind an earlier candidate for the same person.')
            : outcome === 'retrying' ? 'The judge could not be reached; retrying.' : c.rationale,
        odds: gateOdds(c.gate_answers), category: c.category,
        flags: [c.continued === 'true' && 'follow-up on an older conversation', c.full_read_at && 'found by a full read', c.reopened_at && 'judged again after a new message', Number(c.lookups) > 0 && `${c.lookups} memory lookup${Number(c.lookups) === 1 ? '' : 's'}`].filter(Boolean),
      }));
    }
  }

  const candidateRefs = new Set(allCandidateRefs.rows.map((c) => `${c.source}\u0001${c.base_ref}`));
  const heldIn = new Set();
  for (const { event: e, channel, store: account, conversation: c } of await heldStages(store, conversations)) {
    heldIn.add(c);
    if (e.at < iso(from) || e.at >= iso(to)) continue;
    out.push(entry({
      id: logId('h', channel, account, String(c.ref), e.ref), type: 'held', player: e.player, at: e.at, source: channel, sourceLabel: sourceLabel(channel),
      what: STAGE_LABEL[e.stage], stage: e.stage, title: c.title || e.label || e.party, party: e.label ?? e.party, outcome: e.countedFor.includes(e.player) ? 'duplicate' : e.alreadyCounted ? 'teammate' : 'held', points: 0, lp: null,
      why: e.alreadyCounted ? `Held back at the last upgrade, and ${STAGE_LABEL[e.stage].toLowerCase()} with them already counted for ${e.countedFor.join(', ')} from another conversation.` : HELD,
    }));
  }
  for (const s of conversations) {
    const c = s.conversation;
    const at = c?.at ?? c?.messages?.at(-1)?.at;
    if (!at || at < iso(from) || at >= iso(to) || candidateRefs.has(`${s.channel}\u0001${String(c.ref)}`) || heldIn.has(c)) continue;
    const others = (c.participants ?? []).filter((p) => p.role === 'party').map((p) => p.name ?? p.identity);
    out.push(entry({
      id: logId('r', s.channel, s.store, String(c.ref)), type: 'read', player: s.player, at, source: s.channel, sourceLabel: sourceLabel(s.channel),
      what: s.channel === 'email' ? 'Email thread' : 'LinkedIn chat', title: c.title || others.join(', ') || String(c.ref), party: others.join(', ') || null,
      outcome: 'ignored', points: 0, lp: null, why: noStageReason(c, s.player, { since, newcomersSince: began.thread_newcomers }), messages: c.messages?.length ?? 0,
    }));
  }

  for (const p of prs.rows) {
    const ref = `${p.repo}#${p.number}`;
    const rows = take('pr', ref);
    const scored = rows.reduce((s, r) => s + Number(r.points), 0);
    out.push(entry({
      id: logId('p', ref), type: 'pr', player: p.player, at: iso(p.merged_at), source: 'github', sourceLabel: 'GitHub', what: p.v_kind === 'direct' ? 'Direct commits' : `PR${p.size ? ` (${p.size})` : ''}`,
      title: p.title, url: p.url, outcome: p.size == null && !rows.length ? (p.judge_error ? 'retrying' : 'waiting') : scored > 0 ? 'scored' : p.relevant === false ? 'rejected' : 'none',
      points: scored, lp: lpOf(lines, rows), why: p.rationale ?? p.reason ?? p.judge_error ?? null, odds: gateOdds(p.gate_answers), tier: p.tier,
      flags: [p.reverted_at && 'reverted', p.override_by && 'changed by an admin'].filter(Boolean),
    }));
  }

  for (const v of verdicts.rows) {
    const kind = v.kind === 'direct' ? 'pr' : v.kind;
    const rows = take(kind, v.ref);
    const scored = rows.reduce((s, r) => s + Number(r.points), 0);
    const src = v.kind === 'social' ? (v.v_source ?? String(v.ref).split(':')[0]) : v.kind === 'direct' ? 'github' : v.kind;
    out.push(entry({
      id: logId('v', v.kind, v.ref), type: 'verdict', player: v.player ?? rows[0]?.player ?? null, at: iso(v.at), source: src, sourceLabel: sourceLabel(src),
      what: v.kind === 'social' ? 'Social post' : v.kind === 'direct' ? 'Direct commits' : v.kind, title: v.title ?? v.ref, url: v.url,
      outcome: v.score_pending ? 'waiting' : scored > 0 ? 'scored' : v.relevant ? 'none' : 'rejected', points: scored, lp: lpOf(lines, rows),
      why: v.rationale, odds: gateOdds(v.gate_answers), tier: v.tier,
    }));
  }

  for (const s of signals.rows) {
    out.push(entry({
      id: logId('s', s.ref), type: 'signal', player: s.player, at: iso(s.occurred_at), source: s.source, sourceLabel: sourceLabel(s.source),
      what: s.stage && s.stage !== 'none' ? `Signal: ${s.stage}` : 'Signal', title: s.subject || s.counterparty || s.ref,
      outcome: s.stage == null ? (s.judge_error ? 'retrying' : 'waiting') : s.stage === 'none' ? 'rejected' : 'scored', points: 0, lp: null,
      why: s.reason ?? s.judge_error ?? null, flags: s.stage && s.stage !== 'none' ? ['classified: becomes a candidate'] : [],
    }));
  }

  for (const r of ledger) {
    if (covered.has(r.id)) continue;
    const at = r.event_at ?? r.created_at;
    if (!at || at < from || at >= to) continue;
    const note = json(r.note) ?? {};
    const correction = CORRECTION_KINDS.includes(r.kind);
    const src = r.kind === 'attendance' ? 'attendance' : correction ? 'admin' : r.kind === 'social' ? String(r.ref).split(':')[0] : r.kind === 'pr' ? 'github' : r.kind === 'outreach' ? 'engine' : r.kind;
    out.push(entry({
      id: logId('l', r.id), type: 'ledger', player: r.player, at: iso(at), source: src, sourceLabel: sourceLabel(src),
      what: r.kind === 'attendance' ? 'Standup' : correction ? `Correction (${r.kind})` : r.kind === 'outreach' ? (STAGE_LABEL[baseOf(r.ref).split(':').at(-1)] ?? 'Outreach') : r.kind,
      title: note.title ?? (correction ? r.note : null) ?? (r.kind === 'outreach' ? baseOf(r.ref).replace(new RegExp(`:(${STAGES})$`), '') : r.ref),
      outcome: correction ? 'correction' : Number(r.points) > 0 ? 'scored' : Number(r.points) < 0 ? 'correction' : 'none',
      points: Number(r.points), lp: lpOf(lines, [r]), why: note.reason ?? (typeof r.note === 'string' && !note.title ? r.note : null),
    }));
  }

  for (const d of lines.days) {
    if (d.open) continue;
    const at = closeInstant(d.day);
    if (at < from || at >= to) continue;
    out.push(entry({ id: `d:${d.player}:${d.day}`, type: 'close', player: d.player, at: iso(at), source: 'engine', sourceLabel: 'Scoring engine',
      what: 'Day close', title: `Close of ${d.day}`, outcome: 'lp', points: 0, lp: round(d.raid ?? 0), lpAfter: round(d.lp),
      why: d.raid ? 'Raid reward paid at day close.' : 'End-of-day summary.',
      breakdown: { tasks: round(d.gain), penalties: round(d.penalty), raid: round(d.raid), net: round(d.delta + (d.raid ?? 0)), lp: round(d.lp) },
      detail: false }));
  }

  const names = new Map(players.rows.map((p) => [p.id, p]));
  const grouped = new Map(players.rows.map((p) => [p.id, []]));
  for (const e of out) {
    if (player && e.player !== player) continue;
    const key = e.player ?? '(unassigned)';
    (grouped.get(key) ?? grouped.set(key, []).get(key)).push(e);
  }
  return {
    from: iso(from), to: iso(to), historyStart: since, threshold: settings['ai.gate.threshold'] ?? 0.5,
    players: [...grouped].filter(([id, list]) => (!player || id === player) && (list.length || names.get(id)?.active))
      .map(([id, list]) => ({ id, name: names.get(id)?.name ?? id, active: names.get(id)?.active ?? false, entries: list.sort((a, b) => String(b.at).localeCompare(String(a.at))) })),
  };
}

// The whole record behind one entry.
export async function logEntry(db, id, { now = new Date() } = {}) {
  const [type, ...key] = parseLogId(id);
  const store = new Store(db, { now: () => now });
  const lines = await lpLines(store, now);
  const ledgerOf = async (where, args) => (await db.query(`SELECT id, player, week::text AS week, points::float8 AS points, kind, ref, note, event_at, created_at, history FROM ledger WHERE ${where} ORDER BY id`, args)).rows
    .map((r) => ({ ...r, lp: lines.byLedger.get(r.id) ?? null }));
  const verdict = async (kind, ref) => verdictFull((await db.query('SELECT * FROM verdicts WHERE kind = ANY($1) AND ref = $2 ORDER BY decided_at DESC LIMIT 1', [[].concat(kind), ref])).rows[0]);

  if (type === 'c') {
    const [source, ref] = key;
    const c = (await db.query('SELECT * FROM outreach_candidates WHERE source = $1 AND ref = $2', [source, ref])).rows[0];
    if (!c) throw new HttpError(404, 'not_found', 'No such candidate');
    const base = `${c.entry_key}:${c.stage}`;
    const [earlier, timings, counted, awards, v, rivals] = await Promise.all([
      earlierVerdicts(db, 'outreach', `${source}:${ref}`),
      db.query('SELECT * FROM outreach_timings WHERE source = $1 AND ref = $2', [source, ref]),
      db.query('SELECT * FROM outreach WHERE entry_key = $1 AND stage = $2', [c.entry_key, c.stage]),
      ledgerOf(`kind = 'outreach' AND regexp_replace(ref, ':(${STAGES})(@.*)?$', ':\\1') = $1`, [base]),
      verdict('outreach', `${source}:${ref}`),
      db.query('SELECT source, ref, state, settled, occurred_at, payload->>\'player\' AS player FROM outreach_candidates WHERE entry_key = $1 AND stage = $2 ORDER BY occurred_at', [c.entry_key, c.stage]),
    ]);
    const { conversation, ...payload } = c.payload ?? {};
    // Another teammate's outreach or reply with the same person has its own entry.
    const award = c.award_ref ?? (counted.rows.some((o) => o.source === source && o.ref === ref) ? base : null);
    const ledger = isExchange(c.stage) ? awards.filter((r) => award && (r.ref === award || r.ref.startsWith(`${award}@restored@`))) : awards;
    return {
      type: 'candidate', key: { source, ref, entryKey: c.entry_key, stage: c.stage, prospect: c.prospect },
      state: { state: c.state, settled: c.settled, delayed: c.delayed, updatedAt: iso(c.updated_at) },
      timings: timings.rows[0] ?? null, counted: counted.rows, ledger, verdict: v, earlierVerdicts: earlier.map(({ gateAnswers, ...e }) => ({ ...e, odds: gateOdds(gateAnswers) })), rivals: rivals.rows, payload, conversation: conversation ?? null,
      teammates: ledger.map((r) => lines.teammates.filter((t) => t.player === r.player && t.ref === r.ref)).flat(),
    };
  }
  if (type === 'r') {
    const [channel, owner, ref] = key;
    const conv = (await storedConversations(db)).find((s) => s.channel === channel && String(s.store) === owner && String(s.conversation?.ref) === ref);
    if (!conv) throw new HttpError(404, 'not_found', 'No such conversation');
    const since = historyStart(), newcomersSince = (await store.scoringSince()).thread_newcomers;
    return { type: 'read', channel, player: conv.player, historyStart: since, reason: noStageReason(conv.conversation, conv.player, { since, newcomersSince }),
      stages: stagesOf({ ...conv.conversation, player: conv.player }, { since, newcomersSince }).map(({ conversation, ...s }) => s), conversation: conv.conversation };
  }
  if (type === 'h') {
    const [channel, account, ref, stageRef] = key;
    const found = (await heldStages(store, (await storedConversations(db)).filter((s) => s.channel === channel && String(s.store) === account && String(s.conversation?.ref) === ref)))
      .find((h) => h.event.ref === stageRef);
    if (!found) throw new HttpError(404, 'not_found', 'This stage is no longer held');
    return { type: 'held', reason: HELD, event: found.event, conversation: found.conversation };
  }
  if (type === 'p') {
    const [ref] = key;
    const pr = (await db.query("SELECT * FROM prs WHERE repo || '#' || number = $1", [ref])).rows[0];
    if (!pr) throw new HttpError(404, 'not_found', 'No such PR');
    const ledger = await ledgerOf("(kind = 'pr' AND ref = $1) OR (kind = ANY($2) AND split_part(ref, '@', 1) = $1)", [ref, CORRECTION_KINDS]);
    return { type: 'pr', pr, ledger, verdict: await verdict(['pr', 'direct'], ref) };
  }
  if (type === 'v') {
    const [kind, ref] = key;
    const ledgerKind = kind === 'direct' ? 'pr' : kind;
    const ledger = await ledgerOf("(kind = $1 AND ref = $2) OR (kind = ANY($3) AND split_part(ref, '@', 1) = $4)", [ledgerKind, ref, CORRECTION_KINDS, eventKey('l', ledgerKind, ref)]);
    return { type: 'verdict', ledger, verdict: await verdict(kind, ref) };
  }
  if (type === 's') {
    const [ref] = key;
    const signal = (await db.query('SELECT * FROM signals WHERE ref = $1', [ref])).rows[0];
    if (!signal) throw new HttpError(404, 'not_found', 'No such signal');
    const candidates = (await db.query("SELECT source, ref, stage, state, settled, occurred_at FROM outreach_candidates WHERE ref = $1 OR ref LIKE $1 || ':%'", [ref])).rows;
    const classification = json((await db.query('SELECT value FROM sync_state WHERE key = $1', [`signal_classification:${signal.source}:${ref}`])).rows[0]?.value ?? 'null');
    return { type: 'signal', signal, classification, candidates };
  }
  if (type === 'l') {
    const [rowId] = key;
    const ledger = await ledgerOf('id = $1', [Number(rowId)]);
    if (!ledger.length) throw new HttpError(404, 'not_found', 'No such ledger row');
    return { type: 'ledger', ledger, note: json(ledger[0].note) ?? ledger[0].note };
  }
  throw new HttpError(404, 'not_found', 'This entry has no more detail');
}
