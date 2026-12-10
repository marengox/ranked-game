// The indexed identities shared by engine projections and the admin event feed.
export const prRef = "(p.repo || '#' || p.number::text)";
export const outreachRef = "(o.entry_key || ':' || o.stage)";
export const outreachVerdictRef = "(o.source || ':' || o.ref)";
// A correction suffix starts AFTER the stage; entry keys may themselves contain '@'.
export const outreachLedgerRef = String.raw`regexp_replace(l.ref, ':(outreach|reply|meeting|qualified|deal)(@.*)?$', ':\1')`;

export async function eventLabels(db) {
  const [prs, outreach, verdicts] = await Promise.all([
    db.query(`SELECT ${prRef} AS ref, title, size FROM prs p`),
    db.query(`SELECT DISTINCT ${outreachRef} AS ref, COALESCE(o.label, o.prospect) AS title FROM outreach o`),
    db.query(`SELECT v.tier, CASE WHEN v.kind IN ('pr', 'direct') THEN 'pr:' || v.ref WHEN v.kind = 'social' THEN 'social:' || v.ref ELSE 'outreach:' || ${outreachRef} END AS key FROM verdicts v LEFT JOIN outreach o ON v.kind = 'outreach' AND v.ref = ${outreachVerdictRef}`),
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

// ref: the event's own '<source>:<ref>', whose rows (its reply and its ':outreach') are left out: the history is what
// came before it elsewhere. Rows are keyed per party, so the event's own rows are found by source and ref.
// names: optional { [party]: string[] } for cross-channel person matching (e.g. a Calendar booking with a personal
// email matching an earlier counted LinkedIn outreach/reply labelled with that person's full name).
export async function prospectHistory(db, { parties = [], names = {}, before = null, ref = '' }) {
  if (!parties.length) return {};
  const at = String(ref).indexOf(':');
  const [source, own] = at < 0 ? ['', ''] : [String(ref).slice(0, at), String(ref).slice(at + 1).replace(/:outreach$/, '')];
  const { rows } = await db.query(`SELECT o.prospect, o.stage, o.occurred_at AS at, o.title, o.source, o.ref, o.label,
      l.player, v.category, v.rationale
    FROM outreach o
    JOIN ledger l ON l.kind = 'outreach' AND l.ref = ${outreachRef} AND l.points > 0
    LEFT JOIN verdicts v ON v.kind = 'outreach' AND v.ref = ${outreachVerdictRef}
    WHERE o.status = 'counted' AND o.prospect = ANY($1) AND ($2::timestamptz IS NULL OR o.occurred_at < $2)
      AND ($3 = '' OR o.source IS DISTINCT FROM $4 OR regexp_replace(COALESCE(o.ref, ''), ':outreach$', '') <> $3)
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
      JOIN ledger l ON l.kind = 'outreach' AND l.ref = ${outreachRef} AND l.points > 0
      LEFT JOIN verdicts v ON v.kind = 'outreach' AND v.ref = ${outreachVerdictRef}
      WHERE o.status = 'counted' AND o.label IS NOT NULL AND ($1::timestamptz IS NULL OR o.occurred_at < $1)
        AND ($2 = '' OR o.source IS DISTINCT FROM $3 OR regexp_replace(COALESCE(o.ref, ''), ':outreach$', '') <> $2)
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
     LEFT JOIN LATERAL (SELECT tier FROM verdicts v WHERE v.ref = COALESCE(${prRef}, ${outreachVerdictRef}, CASE WHEN l.kind = 'social' THEN l.ref END)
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
