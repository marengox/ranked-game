import { conversationRef, conversationRefSql } from './conversation.js';

// The indexed identities shared by engine projections and the admin event feed.
export const prRef = "(p.repo || '#' || p.number::text)";
export const outreachRef = "(o.entry_key || ':' || o.stage)";
export const outreachVerdictRef = "(o.source || ':' || o.ref)";
// A correction suffix starts AFTER the stage; entry keys may themselves contain '@'.
export const outreachLedgerRef = String.raw`regexp_replace(l.ref, ':(outreach|reply|meeting|qualified|deal)(@.*)?$', ':\1')`;

// A ledger row without what a correction added behind its award.
const awardOf = "regexp_replace(l.ref, '@(excluded|restored)@.*$', '')";
// The verdict behind an outreach ledger row l with its outreach row o. A teammate's own outreach or reply
// ('<party>:<stage>@<player>') has the verdict on their own conversation (outreach_candidates.award_ref, migration 111),
// and none when an admin gave it without one: the outreach row's is about the first teammate's conversation.
export const awardVerdictRef = `COALESCE((SELECT c.source || ':' || c.ref FROM outreach_candidates c WHERE c.award_ref = ${awardOf} LIMIT 1),
  CASE WHEN ${awardOf} ~ ':(outreach|reply)@' AND right(${awardOf}, length(l.player) + 1) = '@' || l.player THEN NULL ELSE ${outreachVerdictRef} END)`;

// Who was paid for an outreach row o: several teammates with one person or in a joint meeting, or a deal more than one
// of them worked on.
const awardedTo = `SELECT string_agg(DISTINCT l.player, ', ') AS player FROM ledger l WHERE l.kind = 'outreach' AND l.points > 0 AND ${outreachLedgerRef} = ${outreachRef}`;

export async function eventLabels(db) {
  const [prs, outreach, verdicts] = await Promise.all([
    db.query(`SELECT ${prRef} AS ref, title, size FROM prs p`),
    db.query(`SELECT DISTINCT ${outreachRef} AS ref, COALESCE(o.label, o.prospect) AS title FROM outreach o`),
    db.query(`SELECT v.tier, CASE WHEN v.kind IN ('pr', 'direct') THEN 'pr:' || v.ref WHEN v.kind = 'social' THEN 'social:' || v.ref ELSE 'outreach:' || COALESCE(c.award_ref, ${outreachRef}) END AS key FROM verdicts v
      LEFT JOIN outreach o ON v.kind = 'outreach' AND v.ref = ${outreachVerdictRef}
      LEFT JOIN outreach_candidates c ON v.kind = 'outreach' AND c.award_ref IS NOT NULL AND v.ref = c.source || ':' || c.ref`),
  ]);
  return { prs: new Map(prs.rows.map((r) => [r.ref, r])), outreach: new Map(outreach.rows.map((r) => [r.ref, r.title])), tiers: new Map(verdicts.rows.map((r) => [r.key, r.tier])) };
}

const nameTokens = (value) => String(value ?? '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
const fullNameTokens = (value) => {
  const tokens = nameTokens(value);
  return tokens.filter((t) => t.length >= 2).length >= 2 ? tokens : null;
};
// Matches full person names across channels while tolerating credentials ("Kevin Britton" <-> "Kevin Britton P.E.").
// Requires at least two multi-character tokens so single first names never cross-link unrelated people.
function samePersonName(a, b) {
  const ta = fullNameTokens(a), tb = fullNameTokens(b);
  if (!ta || !tb) return false;
  const sa = new Set(ta), sb = new Set(tb);
  return ta.every((t) => sb.has(t)) || tb.every((t) => sa.has(t));
}

// ref: the event's own '<source>:<ref>', whose rows (every person's outreach and reply on it) are left out: the history is what
// came before it elsewhere. Rows are keyed per party, so the event's own rows are found by source and ref.
// names: optional { [party]: string[] } for cross-channel person matching (e.g. a Calendar booking with a personal
// email matching an earlier counted LinkedIn outreach/reply labelled with that person's full name).
const clipText = (text, max) => {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  return s.length <= max ? s : `${s.slice(0, max - 1)}…`;
};
const isBookingTitle = (title) => /^Appointment (booked|canceled|cancelled|updated):/i.test(String(title ?? '').trim());
const emailDomain = (addr) => { const s = String(addr ?? '').toLowerCase(); return s.includes('@') ? s.split('@')[1] : s; };

function summarizeConversation(conv, channel) {
  const msgs = (conv?.messages ?? []).filter((m) => !m.automated && String(m.text ?? '').trim());
  if (!msgs.length) return null;
  const people = new Map((conv.participants ?? []).map((p) => [String(p.identity ?? '').toLowerCase(), p.name || p.identity]));
  const recent = msgs.slice(-3).map((m) => ({
    from: clipText(people.get(String(m.sender ?? '').toLowerCase()) || m.sender || '', 50),
    text: clipText(m.text, 140),
  }));
  const latestAt = msgs.at(-1)?.at ?? conv.at ?? null;
  return {
    channel,
    ...(latestAt ? { on: new Date(latestAt).toISOString().slice(0, 10) } : {}),
    ...(conv.title ? { title: clipText(conv.title, 80) } : {}),
    messages: recent,
  };
}

// Fast local pre-meeting / pre-event conversation lookup from cached Gmail threads (gmail_evidence) and LinkedIn DMs
// (sync_state unipile_chats:*). Runs in Postgres with zero wait for meeting transcripts, giving the gate immediate
// context on who a @gmail.com or first-time guest is from prior emails or LinkedIn exchanges.
export async function priorConversations(db, { parties = [], names = {}, before = null, ref = '' }) {
  if (!parties.length) return {};
  const at = String(ref).indexOf(':');
  const [source, own] = at < 0 ? ['', ''] : [String(ref).slice(0, at), conversationRef(String(ref).slice(at + 1))];
  const beforeMs = before ? Date.parse(before) : NaN;
  const named = new Map(Object.entries(names ?? {}).map(([party, list]) => [party, (list ?? []).filter((n) => fullNameTokens(n))]).filter(([, list]) => list.length));
  const out = {};
  const seen = new Map();
  const push = (party, id, item) => {
    if (!item) return;
    const bag = seen.get(party) ?? seen.set(party, new Set()).get(party);
    if (bag.has(id) || bag.size >= 2) return;
    bag.add(id);
    (out[party] ??= []).push(item);
  };
  const matchesParty = (party, participant) => {
    const id = String(participant?.identity ?? '').toLowerCase();
    const pLower = String(party ?? '').toLowerCase();
    if (id && (id === pLower || (!pLower.includes('@') && emailDomain(id) === pLower))) return true;
    const candidateNames = named.get(party);
    return Boolean(candidateNames?.length && participant?.name && candidateNames.some((n) => samePersonName(n, participant.name)));
  };

  // 1. Cached Gmail conversations
  const { rows: mailRows } = await db.query(
    `SELECT ref, occurred_at, payload FROM gmail_evidence
     WHERE kind = 'conversations' AND ($1::timestamptz IS NULL OR occurred_at <= $1)
     ORDER BY occurred_at DESC LIMIT 250`,
    [before],
  ).catch(() => ({ rows: [] }));
  for (const row of mailRows) {
    if (source === 'email' && own && row.ref === own) continue;
    const conv = row.payload;
    if (!conv || isBookingTitle(conv.title)) continue;
    const outsiders = (conv.participants ?? []).filter((p) => p.role === 'party' && !p.automated);
    if (!outsiders.length) continue;
    for (const party of parties) {
      if (outsiders.some((p) => matchesParty(party, p))) {
        push(party, `email:${row.ref}`, summarizeConversation(conv, 'email'));
      }
    }
  }

  // 2. Cached LinkedIn conversations (Unipile)
  const { rows: chatRows } = await db.query(
    `SELECT value FROM sync_state WHERE key LIKE 'unipile_chats:%'`,
  ).catch(() => ({ rows: [] }));
  for (const row of chatRows) {
    let parsed;
    try { parsed = JSON.parse(row.value); } catch { continue; }
    const convs = Object.values(parsed?.conversations ?? {});
    for (const conv of convs) {
      if (source === 'linkedin' && own && conv?.ref === own) continue;
      const outsiders = (conv?.participants ?? []).filter((p) => p.role === 'party' && !p.automated);
      if (!outsiders.length) continue;
      const msgs = (conv.messages ?? []).filter((m) => !Number.isFinite(beforeMs) || Date.parse(m.at ?? '') <= beforeMs);
      if (!msgs.length) continue;
      for (const party of parties) {
        if (outsiders.some((p) => matchesParty(party, p))) {
          push(party, `linkedin:${conv.ref}`, summarizeConversation({ ...conv, messages: msgs }, 'linkedin'));
        }
      }
    }
  }
  return out;
}

export async function prospectHistory(db, { parties = [], names = {}, before = null, ref = '' }) {
  if (!parties.length) return {};
  const at = String(ref).indexOf(':');
  const [source, own] = at < 0 ? ['', ''] : [String(ref).slice(0, at), conversationRef(String(ref).slice(at + 1))];
  const { rows } = await db.query(`SELECT o.prospect, o.stage, o.occurred_at AS at, o.title, o.source, o.ref, o.label,
      l.player, v.category, v.rationale
    FROM outreach o
    JOIN LATERAL (${awardedTo}) l ON l.player IS NOT NULL
    LEFT JOIN verdicts v ON v.kind = 'outreach' AND v.ref = ${outreachVerdictRef}
    WHERE o.status = 'counted' AND o.prospect = ANY($1) AND ($2::timestamptz IS NULL OR o.occurred_at < $2)
      AND ($3 = '' OR o.source IS DISTINCT FROM $4 OR ${conversationRefSql("COALESCE(o.ref, '')")} <> $3)
    ORDER BY o.occurred_at DESC LIMIT 300`, [parties, before, own, source]);
  const found = {};
  const seen = new Map();
  const add = (key, row) => {
    const id = `${row.source ?? ''}:${row.ref ?? ''}:${row.stage}:${row.at}`;
    const bag = seen.get(key) ?? seen.set(key, new Set()).get(key);
    if (bag.has(id)) return;
    bag.add(id);
    (found[key] ??= []).push({
      stage: row.stage, at: row.at, title: row.title, player: row.player,
      ...(row.source ? { source: row.source } : {}),
      ...(row.category ? { category: row.category } : {}),
      ...(row.rationale ? { rationale: row.rationale } : {}),
    });
  };
  for (const row of rows) add(row.prospect, row);

  const named = Object.entries(names ?? {}).map(([party, list]) => [party, (list ?? []).filter((n) => fullNameTokens(n))])
    .filter(([, list]) => list.length);
  if (named.length) {
    const { rows: labelled } = await db.query(`SELECT o.prospect, o.stage, o.occurred_at AS at, o.title, o.source, o.ref, o.label,
        l.player, v.category, v.rationale
      FROM outreach o
      JOIN LATERAL (${awardedTo}) l ON l.player IS NOT NULL
      LEFT JOIN verdicts v ON v.kind = 'outreach' AND v.ref = ${outreachVerdictRef}
      WHERE o.status = 'counted' AND o.label IS NOT NULL AND ($1::timestamptz IS NULL OR o.occurred_at < $1)
        AND ($2 = '' OR o.source IS DISTINCT FROM $3 OR ${conversationRefSql("COALESCE(o.ref, '')")} <> $2)
      ORDER BY o.occurred_at DESC LIMIT 1000`, [before, own, source]);
    for (const [party, candidateNames] of named) {
      for (const row of labelled) {
        if (candidateNames.some((n) => samePersonName(n, row.label))) add(party, row);
      }
    }
  }
  return found;
}

// Both PR and direct verdicts may match a PR; other event kinds match at most one.
// Bound those per-event probes rather than building whole-table hashes for one week.
export async function weekItems(db, week, options = {}) {
  const player = typeof options === 'string' ? options : options.player;
  const { rows } = await db.query(
    `SELECT l.player, l.kind, l.ref, l.points::float8 AS points, l.note, l.week::text AS week, l.event_at,
       p.repo, p.number, p.title, p.url, p.size, p.judge_size, p.summary, p.reason, p.override_by, p.override_reason, p.ship_claimed_at, p.ship_confirmed_at, p.ship_confirmed_by, p.reverted_at, p.merged_at, p.player AS pr_player,
       o.prospect, o.label AS outreach_label, o.stage, o.status, o.source, o.title AS outreach_title, o.reason AS outreach_reason, o.occurred_at, v.tier
     FROM ledger l
     LEFT JOIN prs p ON ${prRef} = CASE WHEN l.kind IN ('pr', 'ship', 'revert') THEN l.ref
                                            WHEN l.kind = 'override' THEN split_part(l.ref, '@', 1) END
     LEFT JOIN LATERAL (SELECT * FROM outreach o WHERE l.kind IN ('outreach', 'outreach-reversal')
         AND ${outreachRef} = ${outreachLedgerRef} LIMIT 1) o ON true
     LEFT JOIN LATERAL (SELECT tier FROM verdicts v WHERE v.ref = COALESCE(${prRef}, CASE WHEN o.stage IS NOT NULL THEN ${awardVerdictRef} END, CASE WHEN l.kind = 'social' THEN l.ref END)
       AND v.kind = ANY(CASE WHEN p.repo IS NOT NULL THEN ARRAY['pr','direct'] WHEN o.stage IS NOT NULL THEN ARRAY['outreach'] ELSE ARRAY['social'] END) LIMIT 2) v ON true
     WHERE l.week = $1 ${player == null ? '' : 'AND l.player = $2'} AND o.reason IS DISTINCT FROM 'Excluded' ORDER BY l.points DESC, l.id`, player == null ? [week] : [week, player]);
  return rows;
}

export async function stageCounts(db, player) {
  const { rows } = await db.query(
    `SELECT ${player == null ? 'l.player,' : ''} l.week::text AS week, o.stage, sum(CASE WHEN l.points > 0 THEN 1 WHEN l.points < 0 THEN -1 ELSE 0 END)::int AS n, sum(l.points)::float8 AS points
     FROM ledger l
     JOIN outreach o ON ${outreachRef} = ${outreachLedgerRef}
     WHERE l.kind IN ('outreach', 'outreach-reversal') ${player == null ? '' : 'AND l.player = $1'}
     GROUP BY l.player, l.week, o.stage`, player == null ? [] : [player]);
  return rows;
}
