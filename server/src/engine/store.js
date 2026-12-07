// All engine SQL. Points only ever enter through award(), which writes to the append-only ledger.
// pool is the database interface from core/db.js ({ query, tx }); inside tx() the Store wraps the transaction.
import { readAttributionMailboxes } from '../connectors/google/mailbox.js';
import * as events from './event-index.js';
import { partyLabel } from './parties.js';
import { createHash } from 'node:crypto';
import { RULES, PLAYERS, outreachOwner } from './rules.js';
import { closeInstant, dayOf, ledgerWeek, readAsHistory, seasonOf, seasonWeeks, weekOf } from './weeks.js';

// A PR first stored after its merge day closed counts on its own day (migration 103): nobody could have scored it live.
export const seenLate = (mergedAt, firstSeenAt) => Boolean(firstSeenAt) && new Date(firstSeenAt).getTime() > closeInstant(dayOf(mergedAt)).getTime();

export const fail = (status, message) => Object.assign(new Error(message), { status });
const PR_COLUMNS = `commits, branch, work_kind, repo, number, player, author_login, title, url, merged_at, is_revert, reverts, size, judge_size, summary, reason, prompt_version, model, judged_at, judge_attempts, judge_error, override_by, override_reason, override_at, ship_claimed_by, ship_claimed_at, ship_confirmed_by, ship_confirmed_at, reverted_by, reverted_at`;

// A direct-commit group has no PR number, so it gets a stable negative one from its identity.
// Default branch omits the branch segment to stay identical to legacy main direct-commit keys.
// batch: the first commit of a push (one item per push); without it, the item of a whole day (rows stored before
// pushes scored at once keep those numbers).
export function directNumber(repo, player, day, week, branch = null, batch = null) {
  const key = `${branch ? `${repo}|${branch}|${player}|${day}|${week}` : `${repo}|${player}|${day}|${week}`}${batch ? `|${batch}` : ''}`;
  return -parseInt(createHash('sha256').update(key).digest('hex').slice(0, 7), 16) - 1;
}
// One feature of a group, numbered from the group so a re-run lands on the same row.
export const featureNumber = (groupNumber, index) => -parseInt(createHash('sha256').update(`${groupNumber}:${index}`).digest('hex').slice(0, 7), 16) - 1;
export const playerByEmail = (email) => PLAYERS.find((p) => p.email === String(email ?? '').trim().toLowerCase()) ?? null;
const EXCLUDED = 'Excluded';
// The key of a candidate stored before launch, when candidates carried no key: a document stage under its document, any
// other once per company, so a candidate from before per-party dedup can never score a party twice.
const legacyEntryKey = ({ prospect, stage, ref, document }) => (['qualified', 'deal'].includes(stage)
  ? `${prospect}#${document ?? ref ?? ''}` : prospect);
// A PTO day can change only while it is open or still to come.
function openDay(now, day) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(day)) || day < dayOf(now)) throw fail(400, 'Pick today or a later day');
}
const sizePoints = (size) => RULES.sizes[size] ?? 0;

export class Store {
  constructor(pool, { now = () => new Date(), inTx = false } = {}) { this.pool = pool; this.now = now; this.inTx = inTx; }
  // Dates are sent as ISO strings so Postgres and PGlite read them the same way.
  query(sql, args) { return this.pool.query(sql, args?.map((a) => (a instanceof Date ? a.toISOString() : a))); }

  // A correction is several writes, so do them together or not at all.
  async tx(work) {
    if (this.inTx || !this.pool.tx) return work(this);
    return this.pool.tx((t) => work(new Store(t, { now: this.now, inTx: true })));
  }
  async getState(key) { return (await this.query('SELECT value FROM sync_state WHERE key = $1', [key])).rows[0]?.value ?? null; }
  async setState(key, value) {
    await this.query('INSERT INTO sync_state (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = now()', [key, value]);
  }

  async claim(kind, ref, owner, ttlMs) {
    const { rows } = await this.query(`INSERT INTO judge_claims (kind, ref, claimed_by, claimed_until)
      VALUES ($1, $2, $3, now() + $4 * interval '1 millisecond')
      ON CONFLICT (kind, ref) DO UPDATE SET claimed_by = EXCLUDED.claimed_by, claimed_until = EXCLUDED.claimed_until
      WHERE judge_claims.claimed_until < now() RETURNING claimed_by`, [kind, ref, owner, ttlMs]);
    return rows[0]?.claimed_by === owner;
  }
  async release(kind, ref, owner) {
    await this.query('DELETE FROM judge_claims WHERE kind = $1 AND ref = $2 AND claimed_by = $3', [kind, ref, owner]);
  }

  async getVerdict(kind, ref) {
    const row = (await this.query('SELECT * FROM verdicts WHERE kind = $1 AND ref = $2', [kind, ref])).rows[0];
    return row ? { kind: row.kind, ref: row.ref, gateModel: row.gate_model, gateVersion: row.gate_version, relevant: row.relevant, category: row.category,
      gateAnswers: row.gate_answers, scoreModel: row.score_model, scoreVersion: row.score_version, tier: row.tier, points: row.points, rationale: row.rationale, evidence: row.evidence, scorePending: row.score_pending } : null;
  }
  async saveVerdict(verdict, evidence) {
    const v = verdict;
    await this.query(`INSERT INTO verdicts (kind, ref, gate_model, gate_version, relevant, category, gate_answers, score_model, score_version, tier, points, rationale, evidence, decided_at, score_pending)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) ON CONFLICT (kind, ref) DO UPDATE SET
        score_model = EXCLUDED.score_model, score_version = EXCLUDED.score_version, tier = EXCLUDED.tier, points = EXCLUDED.points,
        rationale = EXCLUDED.rationale, score_pending = false, decided_at = EXCLUDED.decided_at, evidence = EXCLUDED.evidence
        WHERE verdicts.score_pending AND NOT EXCLUDED.score_pending`,
    [v.kind, v.ref, v.gateModel, v.gateVersion, v.relevant, v.category, JSON.stringify(v.gateAnswers), v.scoreModel, v.scoreVersion, v.tier, v.points, v.rationale, JSON.stringify(evidence), this.now(), v.scorePending ?? false]);
    return this.getVerdict(v.kind, v.ref);
  }

  // Idempotent per (kind, ref). eventAt picks the week: its real week while open, else the open week.
  // created_at is the store's clock, so a late row can be placed on the day it was recorded. history: the event was
  // read after the fact (weeks.js readAsHistory), so it keeps its real week and its own time whenever it is recorded.
  async award({ player, eventAt, points, kind, ref, note = null, history = false }) {
    const week = ledgerWeek(eventAt, this.now(), history);
    const { rows } = await this.query(
      `INSERT INTO ledger (player, week, points, kind, ref, note, event_at, created_at, history) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (kind, ref) DO NOTHING RETURNING id`, [player, week, points, kind, ref, note, eventAt, this.now(), Boolean(history)]);
    return rows.length === 1;
  }
  // Every ledger row, for the event scoring: what it was, when it happened (event_at), when it was recorded, its week,
  // and whether it is history read after the fact.
  async ledgerRows() {
    return (await this.query('SELECT id, player, week::text AS week, points::float8 AS points, kind, ref, note, event_at, created_at, history FROM ledger ORDER BY event_at, id')).rows;
  }
  // The names a ledger row's ref points at, for the event lists: every PR's title and size, every outreach step's prospect.
  eventLabels() { return events.eventLabels(this); }
  async weeklyScores() {
    const { rows } = await this.query("SELECT player, week::text AS week, sum(CASE WHEN kind = 'attendance' THEN 0 ELSE points END)::float8 AS score FROM ledger GROUP BY player, week");
    return rows;
  }

  // Excused weeks: one per player per season, for this week or one already closed in this season.
  async excusedWeeks() {
    return (await this.query('SELECT player, season, week::text AS week, reason, added_by, added_at FROM excused_weeks ORDER BY week')).rows;
  }
  async excuseWeek({ player, week, reason, by }) {
    const open = weekOf(this.now());
    const info = seasonOf(open);
    if (!info || !seasonWeeks(info).includes(week) || week > open) throw fail(400, 'Pick this week or a closed week of this season');
    const { rows } = await this.query(
      `INSERT INTO excused_weeks (player, season, week, reason, added_by) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (player, season) DO NOTHING RETURNING week`, [player, info.number, week, reason ? String(reason).slice(0, 500) : null, by]);
    if (!rows.length) throw fail(409, 'You have already excused a week this season. Undo it first.');
  }
  async unexcuseWeek(player) {
    const info = seasonOf(weekOf(this.now()));
    if (!info) return;
    await this.query('DELETE FROM excused_weeks WHERE player = $1 AND season = $2', [player, info.number]);
  }

  // PTO days: [{ player, day, source }] for the days a player is away, by day. Only the open game day and later ones can
  // change, so a closed day never does. A player's own mark or unmark beats the calendar's.
  async ptoDays({ player = null, from = null } = {}) {
    return (await this.query(`SELECT player, day::text AS day, source FROM pto_days
      WHERE away AND ($1::text IS NULL OR player = $1) AND ($2::date IS NULL OR day >= $2) ORDER BY day, player`, [player, from])).rows;
  }
  async markPto({ player, day, by = null }) {
    openDay(this.now(), day);
    await this.query(`INSERT INTO pto_days (player, day, away, source, set_by) VALUES ($1, $2, true, 'player', $3)
      ON CONFLICT (player, day) DO UPDATE SET away = true, source = 'player', set_by = $3, updated_at = now()
      WHERE NOT pto_days.away OR pto_days.source <> 'player'`, [player, day, by]);
  }
  // Unmarking a day the calendar set keeps a row saying so; the player's own mark just goes.
  async unmarkPto({ player, day, by = null }) {
    openDay(this.now(), day);
    await this.tx(async (t) => {
      await t.query("DELETE FROM pto_days WHERE player = $1 AND day = $2 AND source = 'player'", [player, day]);
      await t.query(`UPDATE pto_days SET away = false, source = 'player', set_by = $3, updated_at = now()
        WHERE player = $1 AND day = $2 AND source = 'calendar'`, [player, day, by]);
    });
  }
  // The calendar's days for one player from `from` to `to` (both included): marks the new ones, clears the ones it
  // marked before that are gone. Never touches a day the player set or unmarked.
  async syncCalendarPto({ player, from, to, days }) {
    openDay(this.now(), from);
    const wanted = [...new Set(days)].filter((d) => d >= from && d <= to);
    return this.tx(async (t) => {
      const cleared = (await t.query(`DELETE FROM pto_days WHERE player = $1 AND source = 'calendar' AND day BETWEEN $2 AND $3
        AND NOT (day::text = ANY($4::text[])) RETURNING day`, [player, from, to, wanted])).rows.length;
      const marked = wanted.length ? (await t.query(`INSERT INTO pto_days (player, day, away, source, set_by)
        SELECT $1, d::date, true, 'calendar', 'calendar' FROM unnest($2::text[]) AS d ON CONFLICT (player, day) DO NOTHING RETURNING day`, [player, wanted])).rows.length : 0;
      return { marked, cleared };
    });
  }

  // PRs
  async upsertPr(pr) {
    const workKind = pr.workKind ?? (pr.commits ? 'direct_group' : 'pr');
    await this.query(
      `INSERT INTO prs (repo, number, player, author_login, title, url, merged_at, is_revert, reverts, commits, branch, work_kind, first_seen_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       ON CONFLICT (repo, number) DO UPDATE SET title = EXCLUDED.title,
         branch = COALESCE(prs.branch, EXCLUDED.branch),
         work_kind = COALESCE(prs.work_kind, EXCLUDED.work_kind)`,
      [pr.repo, pr.number, pr.player, pr.author, pr.title, pr.url, pr.mergedAt, pr.isRevert, pr.reverts, pr.commits ?? null, pr.branch ?? null, workKind, this.now()]);
  }
  // The commits (of those given) an item already holds, so a re-read push is never grouped twice.
  async groupedShas(shas) {
    if (!shas.length) return new Set();
    return new Set((await this.query('SELECT DISTINCT s FROM prs, unnest(commits) AS s WHERE commits && $1::text[] AND s = ANY($1::text[])', [shas])).rows.map((r) => r.s));
  }
  async upsertDirectGroup({ repo, branch = null, player, author, title, url, mergedAt, day, week, commits, number: given = null }) {
    const number = given ?? directNumber(repo, player, day, week, branch);
    await this.upsertPr({ repo, number, player, author, title, url, mergedAt, isRevert: false, reverts: null, commits, branch, workKind: 'direct_group' });
    return number;
  }
  async markIntegrationPr({ repo, number, player, author, title, url, mergedAt, branch = null }) {
    return this.tx(async (db) => {
      await db.upsertPr({ repo, number, player, author, title, url, mergedAt, isRevert: false, reverts: null, branch, workKind: 'integration_pr' });
      const { rows } = await db.query(
        `UPDATE prs SET size = 'none', judge_size = 'none', work_kind = 'integration_pr',
           summary = $3, reason = $4, judged_at = COALESCE(judged_at, $5), judge_error = NULL
         WHERE repo = $1 AND number = $2 AND size IS NULL RETURNING player, merged_at`,
        [repo, number, 'Integration PR whose branch commits were scored separately.',
          'Tracked integration PR: commits and sub-PRs on its branch already score individually.', db.now()]);
      if (!rows.length) return false;
      await db.award({ player: rows[0].player, eventAt: rows[0].merged_at, points: 0, kind: 'pr', ref: `${repo}#${number}` });
      return true;
    });
  }
  async getPr(repo, number) {
    return (await this.query(`SELECT ${PR_COLUMNS} FROM prs WHERE repo = $1 AND number = $2`, [repo, number])).rows[0] ?? null;
  }
  async unjudgedPrs(limit, maxAttempts = 5) {
    const { rows } = await this.query(
      `SELECT ${PR_COLUMNS} FROM prs WHERE size IS NULL AND NOT is_revert AND reverted_at IS NULL AND judge_attempts < $2 ORDER BY merged_at LIMIT $1`, [limit, maxAttempts]);
    return rows;
  }
  async unjudgedDirectPrs(limit, repo = null, maxAttempts = 5, branch = null) {
    return (await this.query(`SELECT ${PR_COLUMNS} FROM prs
      WHERE size IS NULL AND NOT is_revert AND reverted_at IS NULL AND judge_attempts < $2
        AND commits IS NOT NULL AND ($3::text IS NULL OR repo=$3)
        AND ($4::text IS NULL OR branch=$4) ORDER BY merged_at LIMIT $1`,
    [limit, maxAttempts, repo, branch])).rows;
  }
  async recordJudgeFailure(repo, number, message) {
    await this.query('UPDATE prs SET judge_attempts = judge_attempts + 1, judge_error = $3 WHERE repo = $1 AND number = $2', [repo, number, message]);
  }
  async applyRuling(repo, number, ruling) {
    return this.tx(async (db) => {
      const { rows } = await db.query(
        `UPDATE prs SET size = $3, judge_size = $3, summary = $4, reason = $5, prompt_version = $6, model = $7, judged_at = $8, judge_error = NULL
         WHERE repo = $1 AND number = $2 AND size IS NULL AND reverted_at IS NULL AND NOT is_revert RETURNING player, merged_at, first_seen_at`,
        [repo, number, ruling.size, ruling.summary, ruling.reason, ruling.promptVersion, ruling.model, db.now()]);
      if (!rows.length) return false;
      await db.award({ player: rows[0].player, eventAt: rows[0].merged_at, points: ruling.points ?? sizePoints(ruling.size), kind: 'pr', ref: `${repo}#${number}`, history: seenLate(rows[0].merged_at, rows[0].first_seen_at) });
      return true;
    });
  }
  // The judge's split of a day's direct commits: each feature becomes its own item and scores
  // like a PR. The group's row stays, sized none with no points, so it's never judged again.
  async applyFeatures(repo, number, { features, promptVersion, model }, childNumber = featureNumber) {
    return this.tx(async (db) => {
      const at = db.now();
      const { rows } = await db.query(
        `UPDATE prs SET size = 'none', judge_size = 'none', work_kind = COALESCE(work_kind, 'direct_group'), summary = $3, prompt_version = $4, model = $5, judged_at = $6, judge_error = NULL
         WHERE repo = $1 AND number = $2 AND size IS NULL AND reverted_at IS NULL AND NOT is_revert RETURNING player, author_login, url, merged_at, branch, first_seen_at`,
        [repo, number, `Split into ${features.length}`, promptVersion, model, at]);
      if (!rows.length) return false;
      const group = rows[0];
      for (const [i, feature] of features.entries()) {
        const child = childNumber(number, i);
        const url = feature.commits.length === 1 ? `https://github.com/${repo}/commit/${feature.commits[0]}` : group.url;
        await db.query(
          `INSERT INTO prs (repo, number, player, author_login, title, url, merged_at, commits, branch, work_kind, size, judge_size, summary, reason, prompt_version, model, judged_at, first_seen_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'direct_feature', $10, $10, $11, $12, $13, $14, $15, $16) ON CONFLICT (repo, number) DO NOTHING`,
          [repo, child, group.player, group.author_login, feature.title, url, group.merged_at, feature.commits, group.branch ?? null, feature.size, feature.summary, feature.reason, promptVersion, model, at, group.first_seen_at]);
        await db.award({ player: group.player, eventAt: group.merged_at, points: feature.points ?? sizePoints(feature.size), kind: 'pr', ref: `${repo}#${child}`, history: seenLate(group.merged_at, group.first_seen_at) });
      }
      return true;
    });
  }
  // A teammate changes a size. The difference lands in the merge week if it's open, else this week.
  async overridePr(repo, number, { size, reason, by }) {
    if (!(size in RULES.sizes)) throw fail(400, 'Unknown size');
    if (!reason?.trim()) throw fail(400, 'A reason is required');
    const person = playerByEmail(by);
    return this.tx(async (db) => {
      const pr = await db.getPr(repo, number);
      if (!pr) throw fail(404, 'PR not found');
      if (pr.player === person?.id) throw fail(403, 'A teammate has to make this call');
      if (pr.size === null) throw fail(409, 'The judge has not ruled on this PR yet');
      if (pr.reverted_at) throw fail(409, 'This PR was reverted');
      if (pr.size === size) throw fail(409, 'That is already its size');
      const at = db.now();
      const shipped = pr.ship_confirmed_at ? 2 : 1;
      await db.query('UPDATE prs SET size = $3, override_by = $4, override_reason = $5, override_at = $6 WHERE repo = $1 AND number = $2', [repo, number, size, by, reason.trim(), at]);
      await db.query('INSERT INTO judge_feedback (kind, ref, from_value, to_value, reason, by_email, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7)', ['pr', `${repo}#${number}`, pr.size, size, reason.trim(), by, at]);
      await db.award({ player: pr.player, eventAt: pr.merged_at, points: (sizePoints(size) - sizePoints(pr.size)) * shipped, kind: 'override', ref: `${repo}#${number}@${new Date(at).toISOString()}`, note: `${pr.size} → ${size}` });
      return db.getPr(repo, number);
    });
  }
  async claimShipped(repo, number, by) {
    const person = playerByEmail(by);
    const { rows } = await this.query(
      `UPDATE prs SET ship_claimed_by = $3, ship_claimed_at = $4
       WHERE repo = $1 AND number = $2 AND player = $5 AND ship_claimed_at IS NULL AND reverted_at IS NULL AND size IN ('S', 'M', 'L') RETURNING number`,
      [repo, number, by, this.now(), person?.id ?? '']);
    if (!rows.length) throw fail(409, 'Only the author can claim this, once, on a sized PR');
  }
  // The bonus doubles the PR's points. It lands in the week it's confirmed.
  async confirmShipped(repo, number, by) {
    return this.tx(async (db) => {
      const pr = await db.getPr(repo, number);
      if (!pr) throw fail(404, 'PR not found');
      if (!pr.ship_claimed_at) throw fail(409, 'Nothing has been claimed');
      if (pr.ship_confirmed_at) throw fail(409, 'Already confirmed');
      if (pr.reverted_at) throw fail(409, 'This PR was reverted');
      if (playerByEmail(by)?.id === pr.player || by === pr.ship_claimed_by) throw fail(403, 'A teammate has to confirm this');
      const at = db.now();
      await db.query('UPDATE prs SET ship_confirmed_by = $3, ship_confirmed_at = $4 WHERE repo = $1 AND number = $2', [repo, number, by, at]);
      await db.award({ player: pr.player, eventAt: at, points: sizePoints(pr.size), kind: 'ship', ref: `${repo}#${number}`, note: `Confirmed by ${playerByEmail(by)?.name ?? by}` });
      return db.getPr(repo, number);
    });
  }
  // A revert takes back what the PR has earned, in the week of the revert. The target may not
  // have been judged yet: then it is simply never judged, and nothing is deducted.
  async applyRevert(target, revert) {
    const [repo, number] = [target.slice(0, target.lastIndexOf('#')), Number(target.slice(target.lastIndexOf('#') + 1))];
    return this.tx(async (db) => {
      // Both this update and applyRuling guard the same PR row. The winner holds
      // its lock through the ledger write; a waiting update rechecks eligibility.
      const { rows: [pr] } = await db.query(`UPDATE prs SET reverted_by = $3, reverted_at = $4
        WHERE repo = $1 AND number = $2 AND reverted_at IS NULL AND NOT is_revert RETURNING player, size`,
      [repo, number, `${revert.repo}#${revert.number}`, revert.mergedAt]);
      if (!pr) return false;
      if (pr.size !== null) {
        const earned = Number((await db.query("SELECT COALESCE(sum(points), 0) AS points FROM ledger WHERE ref = $1 AND kind IN ('pr', 'ship') OR kind = 'override' AND split_part(ref, '@', 1) = $1", [target])).rows[0].points);
        await db.award({ player: pr.player, eventAt: revert.mergedAt, points: -earned, kind: 'revert', ref: target, note: `Reverted by ${revert.repo}#${revert.number}` });
      }
      return true;
    });
  }

  // Outreach
  // What the funnel already counted for these prospect keys before a moment, leaving out one thread (`ref`: "<source>:<thread id>").
  // The gate and the scorer read it as each outside party's history (relevance.js).
  prospectHistory(options) { return events.prospectHistory(this, options); }
  async excludedProspects() { return new Set((await this.query('SELECT prospect FROM excluded_prospects')).rows.map((r) => r.prospect)); }
  async listExcluded() { return (await this.query('SELECT prospect, reason, added_by, added_at FROM excluded_prospects ORDER BY prospect')).rows; }
  async addExcluded(prospect, reason, by) {
    const clean = String(prospect ?? '').trim().toLowerCase();
    if (clean.length < 2) throw fail(400, 'Enter a prospect name, domain, or email address');
    // Excluding also takes back what the prospect already earned (including per-thread outreach/replies), in the weeks it was earned.
    await this.tx(async (db) => {
      await db.query('INSERT INTO excluded_prospects (prospect, reason, added_by) VALUES ($1, $2, $3) ON CONFLICT (prospect) DO UPDATE SET reason = $2', [clean, reason ?? null, by]);
      const { rows } = await db.query(`UPDATE outreach SET status = 'rejected', reason = '${EXCLUDED}', decided_by = $2, decided_at = $3 WHERE prospect = $1 AND status = 'counted' RETURNING entry_key, stage, occurred_at`, [clean, by, db.now()]);
      const stamp = new Date(db.now()).toISOString();
      for (const row of rows) {
        const awards = await db.outreachAwards(row.entry_key, row.stage);
        for (const a of awards) await db.award({ player: a.player, eventAt: row.occurred_at, points: -a.points, kind: 'outreach-reversal', ref: `${a.ref}@excluded@${stamp}`, note: 'Excluded' });
      }
    });
  }
  // Removing an exclusion gives back what excluding took away.
  async removeExcluded(prospect) {
    await this.tx(async (db) => {
      await db.query('DELETE FROM excluded_prospects WHERE prospect = $1', [prospect]);
      const { rows } = await db.query(`UPDATE outreach SET status = 'counted', reason = NULL, decided_by = NULL, decided_at = NULL WHERE prospect = $1 AND status = 'rejected' AND reason = '${EXCLUDED}' RETURNING entry_key, stage, occurred_at`, [prospect]);
      const stamp = new Date(db.now()).toISOString();
      for (const row of rows) {
        const awards = await db.outreachAwards(row.entry_key, row.stage);
        for (const a of awards) await db.award({ player: a.player, eventAt: row.occurred_at, points: a.points, kind: 'outreach', ref: `${a.ref}@restored@${stamp}` });
      }
    });
  }
  // Every positive ledger award row for one (entry_key, stage) pair (supports multi-player deals).
  async outreachAwards(entryKey, stage) {
    const baseRef = `${entryKey}:${stage}`;
    const { rows } = await this.query(
      `SELECT DISTINCT ON (player) player, points::float8 AS points, ref
       FROM ledger
       WHERE kind = 'outreach' AND regexp_replace(ref, ':(outreach|reply|meeting|qualified|deal)(@.*)?$', ':\\1') = $1
       ORDER BY player, id`,
      [baseRef],
    );
    return rows.length ? rows : [{ player: outreachOwner(), points: RULES.outreach[stage], ref: baseRef }];
  }
  // Corrections use the original award, not a stage's old fixed points.
  async outreachPoints(entryKey, stage) {
    const awards = await this.outreachAwards(entryKey, stage);
    return awards[0]?.points ?? RULES.outreach[stage];
  }
  // Whose outreach point it was: the first ledger row (the outreach owner when there is none yet).
  async outreachPlayer(entryKey, stage) {
    const ref = `${entryKey}:${stage}`;
    const { rows } = await this.query("SELECT player FROM ledger WHERE kind = 'outreach' AND (ref = $1 OR left(ref, length($1) + 1) = $1 || '@') ORDER BY id LIMIT 1", [ref]);
    return rows[0]?.player ?? outreachOwner();
  }
  // Known prospects and email signals/threads used for counterparty deduplication and Gmail attribution.
  async knownProspects() {
    const { rows } = await this.query(
      "SELECT prospect FROM outreach WHERE status = 'counted' ORDER BY occurred_at, entry_key",
    );
    return [...new Set(rows.map((r) => r.prospect).filter(Boolean))];
  }
  async gmailAttributionEvidence(configuredMailboxes = []) {
    const [signals, outreachRows, mailboxes] = await Promise.all([
      this.query("SELECT ref, source, occurred_at, sender, subject, counterparty, evidence, player FROM signals WHERE source <> 'drive' AND source <> 'bank'"),
      this.query("SELECT o.prospect, o.stage, o.source, o.occurred_at, l.player FROM outreach o JOIN ledger l ON l.kind = 'outreach' AND regexp_replace(l.ref, ':(outreach|reply|meeting|qualified|deal)(@.*)?$', ':\\1') = o.entry_key || ':' || o.stage WHERE o.status = 'counted' AND o.source IN ('email', 'signed')"),
      readAttributionMailboxes(this, configuredMailboxes),
    ]);
    return { signals: signals.rows, outreachRows: outreachRows.rows, mailboxes: mailboxes.filter(Boolean) };
  }
  // A stage the outreach pipeline settled, under the key it counts once under (candidate.key, see
  // engine/outreach-pipeline.js). A key already counted for the stage adds nothing: the first to reach it keeps it.
  // The one exception adds and never takes away: a teammate's copy of the same signed notice (one send reaches every
  // co-recipient within minutes) credits that teammate too, at the original time. A later notice about the document,
  // a reminder or a re-send, adds nothing. fullReadAt: the start of the full read that first saw the candidate, if one
  // did; a stage from before it is history and counts on its own day (weeks.js readAsHistory).
  async recordAutomatic({ prospect, stage, at, source, ref, title, key = null, document = null, player = outreachOwner(), players = null, points = RULES.outreach[stage], label = null, party = null, conversation = null, fullReadAt = null }) {
    const history = readAsHistory(at, fullReadAt);
    // A candidate offered before labels were written still carries its conversation, so its label is worked out here.
    const shown = label ?? partyLabel({ source, party, conversation });
    const recipients = Array.isArray(players) && players.length ? [...new Set(players)] : [player];
    const entryKey = key ?? legacyEntryKey({ prospect, stage, ref, document });
    return this.tx(async (db) => {
      if ((await db.query('SELECT 1 FROM excluded_prospects WHERE prospect=$1',[prospect])).rows.length) return false;
      const { rows } = await db.query(
        `INSERT INTO outreach (entry_key, dedup_key, prospect, stage, status, occurred_at, source, ref, title, label) VALUES ($1, $1, $2, $3, 'counted', $4, $5, $6, $7, $8)
         ON CONFLICT DO NOTHING RETURNING entry_key`, [entryKey, prospect, stage, at, source, ref, title, shown]);
      if (!rows.length) {
        if (source !== 'signed') return false;
        const counted = (await db.query("SELECT entry_key, occurred_at FROM outreach WHERE dedup_key = $1 AND stage = $2 AND status = 'counted' AND source = 'signed'", [entryKey, stage])).rows[0];
        if (!counted || Math.abs(new Date(at) - new Date(counted.occurred_at)) > 10 * 60_000) return false;
        const awarded = new Set((await db.outreachAwards(counted.entry_key, stage)).map((a) => a.player));
        let added = false;
        for (const recipient of recipients.filter((p) => !awarded.has(p))) {
          if (await db.award({ player: recipient, eventAt: counted.occurred_at, points, kind: 'outreach', ref: `${counted.entry_key}:${stage}@${recipient}`, history: readAsHistory(counted.occurred_at, fullReadAt) })) added = true;
        }
        return added;
      }
      if (recipients.length === 1) {
        await db.award({ player: recipients[0], eventAt: at, points, kind: 'outreach', ref: `${entryKey}:${stage}`, history });
      } else {
        for (const recipient of recipients) {
          await db.award({ player: recipient, eventAt: at, points, kind: 'outreach', ref: `${entryKey}:${stage}@${recipient}`, history });
        }
      }
      return true;
    });
  }
  // A candidate is one stage seen in one item (source, ref). Offering it again replaces it while it is pending and
  // its player's (so a teammate's copy of a shared thread cannot take it over); a settled candidate never changes.
  // Whether a full read saw it (fullReadAt) is decided by its first sighting: a candidate first seen live stays live
  // when a daily full read offers it again, and history stays history when a live read does.
  async addCandidates(events) {
    const batch = new Map();
    const flush = async () => {
      if (!batch.size) return;
      await this.query(`INSERT INTO outreach_candidates (source,ref,prospect,entry_key,stage,occurred_at,payload)
        SELECT e->>'source',e->>'ref',e->>'prospect',COALESCE(e->>'key',e->>'prospect'),e->>'stage',(e->>'at')::timestamptz,e
        FROM jsonb_array_elements($1) AS e
        ON CONFLICT (source,ref) DO UPDATE SET payload=CASE WHEN outreach_candidates.payload ? 'fullReadAt'
            THEN jsonb_set(EXCLUDED.payload,'{fullReadAt}',outreach_candidates.payload->'fullReadAt')
            ELSE EXCLUDED.payload - 'fullReadAt' END,prospect=EXCLUDED.prospect,entry_key=EXCLUDED.entry_key,stage=EXCLUDED.stage,occurred_at=EXCLUDED.occurred_at
        WHERE outreach_candidates.state='pending' AND NOT outreach_candidates.settled
          AND COALESCE(EXCLUDED.payload->>'pending','false') <> 'true'
          AND (outreach_candidates.payload->>'pending'='true'
            OR (EXCLUDED.payload::jsonb ? 'players' AND NOT (outreach_candidates.payload::jsonb ? 'players'))
            OR outreach_candidates.payload->>'player' IS NOT DISTINCT FROM EXCLUDED.payload->>'player')`,
      [JSON.stringify([...batch.values()])]);
      batch.clear();
    };
    for (const event of events) {
      const key = JSON.stringify([event.source,event.ref]);
      // Postgres forbids updating one conflict target twice in a statement. Preserve input
      // order across duplicates (a resolved candidate may replace its pending version).
      if (batch.size >= 500 || batch.has(key)) await flush();
      batch.set(key, event);
    }
    await flush();
  }
  // Latency: the first sighting of each (source, ref); later offers keep it.
  async seen(events, at = this.now()) {
    await this.query(`INSERT INTO outreach_timings (source,ref,occurred_at,seen_at)
      SELECT e->>'source',e->>'ref',(e->>'at')::timestamptz,$2 FROM jsonb_array_elements($1) AS e ON CONFLICT DO NOTHING`,
    [JSON.stringify(events.map(({ source, ref, at: occurred }) => ({ source, ref, at: occurred }))), at]);
  }
  async pendingCandidates() {
    return (await this.query(`SELECT payload FROM outreach_candidates
      WHERE state='pending' AND NOT settled ORDER BY occurred_at,source,ref`)).rows.map((r) => r.payload);
  }
  // Each (entry key, stage) with a classified candidate not yet settled.
  async unsettledClassified() {
    return (await this.query(`SELECT DISTINCT entry_key AS key, stage FROM outreach_candidates WHERE NOT settled AND state <> 'pending'`)).rows;
  }
  async readyCandidate(event, evaluated) {
    await this.query(`WITH ruled AS (UPDATE outreach_candidates SET state=$3,payload=$4,delayed=false,updated_at=$5
      WHERE source=$1 AND ref=$2 AND state='pending' RETURNING source,ref)
      UPDATE outreach_timings t SET classified_at=$5 FROM ruled WHERE t.source=ruled.source AND t.ref=ruled.ref`,
    [event.source,event.ref,evaluated ? 'ready' : 'irrelevant',JSON.stringify(evaluated ?? event),this.now()]);
  }
  async delayCandidate(event) {
    await this.query(`UPDATE outreach_candidates SET delayed=true,updated_at=$3
      WHERE source=$1 AND ref=$2 AND state='pending'`,[event.source,event.ref,this.now()]);
  }
  // Settles one key's candidates in time order. The first to reach the key is credited; an earlier candidate still
  // pending holds every later one back, so a slow verdict cannot hand the stage to someone who reached it later.
  async finalizeCandidates(key, stage) {
    return this.tx(async (db) => {
      const { rows } = await db.query(`SELECT source,ref,state,payload FROM outreach_candidates
        WHERE entry_key=$1 AND stage=$2 AND NOT settled ORDER BY occurred_at,source,ref FOR UPDATE`, [key,stage]);
      let counted=0, settled=0;
      for (const row of rows) {
        if (row.state === 'pending') break;
        if (row.state === 'ready' && await db.recordAutomatic(row.payload)) {
          counted++;
          // The award bumped board_version in this transaction: it reaches LP when that version is published.
          await db.query(`UPDATE outreach_timings SET awarded_at=$3,board_version=(SELECT board_version FROM processing_head WHERE id=1)
            WHERE source=$1 AND ref=$2`, [row.source,row.ref,db.now()]);
        }
        await db.query('UPDATE outreach_candidates SET settled=true,updated_at=$3 WHERE source=$1 AND ref=$2',
          [row.source,row.ref,db.now()]);
        settled++;
      }
      return { counted, settled };
    });
  }
  // Outreach not settled yet: candidates, and (when a judge classifies them) signals still to classify.
  async outreachWaiting({ signals = false } = {}) {
    const { rows } = await this.query(`SELECT (SELECT count(*) FROM outreach_candidates WHERE NOT settled)
      + (CASE WHEN $1 THEN (SELECT count(*) FROM signals WHERE judged_at IS NULL AND attempts < 5) ELSE 0 END) AS n`, [signals]);
    return Number(rows[0].n);
  }
  // Signals: signed-document notices and new customer folders. A folder needs no judge.
  async addSignals(list) {
    for (const s of list) {
      const judged = s.stage ? this.now() : null;
      await this.query(
        `INSERT INTO signals (ref, source, occurred_at, sender, subject, stage, counterparty, reason, judged_at, player, evidence) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         ON CONFLICT (ref) DO NOTHING`, [s.ref, s.source, s.at, s.sender ?? null, s.subject ?? null, s.stage ?? null, s.counterparty ?? null, s.reason ?? null, judged, s.player ?? outreachOwner(), JSON.stringify(s)]);
    }
    // A notice's candidate shares its (source, ref), so it is seen when the notice is.
    if (list.length) await this.seen(list);
  }
  async unjudgedSignals(limit, maxAttempts = 5) {
    return (await this.query(`SELECT ref, source, occurred_at, sender, subject, evidence, player FROM signals WHERE judged_at IS NULL AND attempts < $2 ORDER BY occurred_at LIMIT $1`, [limit, maxAttempts])).rows;
  }
  async ruleSignal(ref, { stage, counterparty, reason, promptVersion, model }) {
    await this.query(`UPDATE signals SET stage = $2, counterparty = $3, reason = $4, prompt_version = $5, model = $6, judged_at = $7, judge_error = NULL WHERE ref = $1`,
      [ref, stage, counterparty || null, reason, promptVersion, model, this.now()]);
    await this.query(`UPDATE outreach_timings t SET classified_at=$2 FROM signals s WHERE s.ref=$1 AND t.source=s.source AND t.ref=s.ref`, [ref, this.now()]);
  }
  async recordSignalFailure(ref, message) { await this.query('UPDATE signals SET attempts = attempts + 1, judge_error = $2 WHERE ref = $1', [ref, message]); }
  async winningSignals() {
    return (await this.query(`SELECT ref, source, occurred_at, subject, stage, counterparty, reason, evidence, player FROM signals WHERE stage IN ('deal', 'qualified') AND counterparty IS NOT NULL ORDER BY occurred_at`)).rows;
  }
  async submitClaim({ prospect, stage, note, by }) {
    if (playerByEmail(by)?.lane !== 'outreach') throw fail(403, 'Only outreach players submit outreach claims');
    if (!['qualified', 'deal'].includes(stage)) throw fail(400, 'Claims are for qualified or deal');
    const clean = String(prospect ?? '').trim().toLowerCase();
    if (!clean.includes('.')) throw fail(400, 'Enter the prospect as a domain or email address');
    const { rows } = await this.query(
      `INSERT INTO outreach (entry_key, prospect, stage, status, occurred_at, source, note) VALUES ($1, $1, $2, 'pending', $3, 'claim', $4)
       ON CONFLICT (entry_key, stage) DO UPDATE SET status = 'pending', occurred_at = $3, note = $4, judge_error = NULL, reason = NULL WHERE outreach.status = 'rejected'
       RETURNING prospect`, [clean, stage, this.now(), note ?? null]);
    if (!rows.length) throw fail(409, 'This stage is already counted or waiting for a ruling');
    return clean;
  }
  async pendingClaims() { return (await this.query(`SELECT prospect, stage, note, occurred_at FROM outreach WHERE status = 'pending' ORDER BY occurred_at`)).rows; }
  async recordClaimFailure(prospect, stage, message) { await this.query('UPDATE outreach SET judge_error = $3 WHERE entry_key = $1 AND stage = $2', [prospect, stage, message]); }
  async ruleClaim(prospect, stage, ruling) {
    return this.tx(async (db) => {
      const status = ruling.verdict === 'met' ? 'counted' : 'rejected';
      const { rows } = await db.query(
        `UPDATE outreach SET status = $3, reason = $4, prompt_version = $5, model = $6, decided_by = 'judge', decided_at = $7, judge_error = NULL
         WHERE entry_key = $1 AND stage = $2 AND status = 'pending' RETURNING occurred_at`, [prospect, stage, status, ruling.reason, ruling.promptVersion, ruling.model, db.now()]);
      if (!rows.length) return false;
      if (status === 'counted') await db.award({ player: await db.outreachPlayer(prospect, stage), eventAt: rows[0].occurred_at, points: ruling.points ?? RULES.outreach[stage], kind: 'outreach', ref: `${prospect}:${stage}` });
      return true;
    });
  }
  // A teammate overrules the judge on someone's claim, in either direction.
  async overrideClaim(prospect, stage, { status, reason, by }) {
    if (!['counted', 'rejected'].includes(status)) throw fail(400, 'Unknown status');
    if (!reason?.trim()) throw fail(400, 'A reason is required');
    return this.tx(async (db) => {
      if (playerByEmail(by)?.id === await db.outreachPlayer(prospect, stage)) throw fail(403, 'A teammate has to make this call');
      const { rows } = await db.query('SELECT status, occurred_at FROM outreach WHERE entry_key = $1 AND stage = $2', [prospect, stage]);
      const row = rows[0];
      if (!row) throw fail(404, 'Claim not found');
      if (row.status === status) throw fail(409, `Already ${status}`);
      const at = db.now();
      await db.query('UPDATE outreach SET status = $3, reason = $4, decided_by = $5, decided_at = $6 WHERE entry_key = $1 AND stage = $2', [prospect, stage, status, reason.trim(), by, at]);
      await db.query('INSERT INTO judge_feedback (kind, ref, from_value, to_value, reason, by_email, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7)', ['outreach', `${prospect}:${stage}`, row.status, status, reason.trim(), by, at]);
      const stamp = new Date(at).toISOString();
      if (status === 'counted') await db.award({ player: await db.outreachPlayer(prospect, stage), eventAt: row.occurred_at, points: RULES.outreach[stage], kind: 'outreach', ref: `${prospect}:${stage}${row.status === 'rejected' ? `@${stamp}` : ''}` });
      else if (row.status === 'counted') await db.award({ player: await db.outreachPlayer(prospect, stage), eventAt: at, points: -RULES.outreach[stage], kind: 'outreach-reversal', ref: `${prospect}:${stage}@${stamp}`, note: reason.trim() });
      return true;
    });
  }

  // Raid bosses. Every raid win, one entry each: a week with two wins pays twice.
  async hitWeeks() {
    return (await this.query('SELECT hit_week::text AS week FROM goals WHERE hit_week IS NOT NULL')).rows.map((r) => r.week);
  }

  // Raid goals from a goals provider (a connector), in its order. A goal that left the provider stays,
  // marked not present, so a win it already paid is kept.
  async syncRaidGoals(month, goals) {
    await this.tx(async (db) => {
      await db.query('UPDATE goals SET present = false WHERE month = $1', [month]);
      for (const [position, goal] of goals.entries()) {
        await db.query(`INSERT INTO goals (month, title, position, status) VALUES ($1, $2, $3, $4)
          ON CONFLICT (month, title) DO UPDATE SET position = $3, status = $4, present = true`, [month, goal.text, position, goal.status]);
      }
    });
  }
  async unjudgedGoals(limit = 10, maxAttempts = 5) {
    return (await this.query(`SELECT month::text AS month, title AS goal FROM goals WHERE judged_at IS NULL AND present AND attempts < $1
      ORDER BY month, position LIMIT $2`, [maxAttempts, limit])).rows;
  }
  async ruleGoal(month, goal, ruling) {
    const measured = ruling.measurable && ruling.metric !== 'none';
    await this.query(`UPDATE goals SET metric = $3, target = $4, direction = $5, reason = $6, prompt_version = $7, model = $8,
      judge_error = NULL, judged_at = $9 WHERE month = $1 AND title = $2`,
    [month, goal, measured ? ruling.metric : null, measured ? ruling.target : null, measured ? ruling.direction : null, ruling.reason, ruling.promptVersion, ruling.model, this.now()]);
  }
  async recordGoalFailure(month, goal, message) {
    await this.query('UPDATE goals SET attempts = attempts + 1, judge_error = $3 WHERE month = $1 AND title = $2', [month, goal, message]);
  }
  async setGoalValue(month, goal, value) { await this.query('UPDATE goals SET value = $3 WHERE month = $1 AND title = $2', [month, goal, value]); }
  async markGoalHit(month, goal, week) {
    await this.query('UPDATE goals SET hit_week = $3, hit_at = $4 WHERE month = $1 AND title = $2 AND hit_week IS NULL', [month, goal, week, this.now()]);
  }
  async listRaidGoals() {
    return (await this.query(`SELECT month::text AS month, title AS goal, position, present, status, metric, target::float8 AS target, direction, value::float8 AS value,
      reason, judge_error, judged_at, hit_week::text AS hit_week FROM goals ORDER BY month, position`)).rows;
  }
  // What each player did in a week, for the player pages and the post.
  weekItems(week, options = {}) { return events.weekItems(this, week, options); }
  // For agents and the Slack feed: PRs with the judge's ruling, newest merge first. Filters combine: refs ('repo#n'), words in the
  // title, a player, merged within [from, to).
  async agentPrs({ refs = null, search = null, player = null, from = null, to = null, limit = 20 } = {}) {
    const where = [], args = [];
    const arg = (value) => { args.push(value); return `$${args.length}`; };
    if (refs) where.push(`p.repo || '#' || p.number = ANY(${arg(refs)}::text[])`);
    if (search) where.push(`p.title ILIKE ${arg(`%${search.replace(/[\\%_]/g, '\\$&')}%`)}`);
    if (player) where.push(`p.player = ${arg(player)}`);
    if (from) where.push(`p.merged_at > ${arg(from)}`);
    if (to) where.push(`p.merged_at <= ${arg(to)}`);
    const { rows } = await this.query(
      `SELECT p.repo, p.number, p.player, p.title, p.url, p.merged_at, p.size, p.judge_size, p.reason, p.judge_error,
         p.override_by, p.override_reason, p.ship_confirmed_at, p.reverted_at, p.is_revert, v.tier, v.points, v.score_pending
       FROM prs p
       LEFT JOIN LATERAL (SELECT tier, points, score_pending FROM verdicts
         WHERE kind IN ('pr', 'direct') AND ref = p.repo || '#' || p.number ORDER BY kind = 'pr' DESC LIMIT 1) v ON true
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY p.merged_at DESC, p.repo, p.number LIMIT ${arg(limit)}`, args);
    return rows;
  }
  // The keys one feed message in Slack covered (slack_posts), by Slack's message id.
  async postKeys(ts) {
    return (await this.query('SELECT key FROM slack_posts WHERE ts = $1 ORDER BY key', [ts])).rows.map((r) => r.key);
  }
  // Outreach per week and stage for one player: how many counted (net of take-backs) and their points.
  stageCounts(player) { return events.stageCounts(this, player); }
  allStageCounts() { return events.stageCounts(this); }
  async waiting(player) {
    const { rows } = await this.query(`SELECT repo, number, title, url, merged_at, judge_error FROM prs WHERE player = $1 AND size IS NULL AND NOT is_revert AND reverted_at IS NULL ORDER BY merged_at DESC LIMIT 50`, [player]);
    return rows;
  }
  async unconfirmedShips() {
    return (await this.query(`SELECT repo, number, title, url, player, ship_claimed_by FROM prs WHERE ship_claimed_at IS NOT NULL AND ship_confirmed_at IS NULL AND reverted_at IS NULL ORDER BY ship_claimed_at`)).rows;
  }
  async listClaims() {
    return (await this.query(`SELECT prospect, stage, status, note, reason, decided_by, judge_error, occurred_at FROM outreach WHERE source = 'claim' ORDER BY occurred_at DESC LIMIT 50`)).rows;
  }
  async listFeedback() {
    return (await this.query(`SELECT kind, ref, from_value, to_value, reason, by_email, created_at FROM judge_feedback ORDER BY id DESC LIMIT 200`)).rows;
  }
}
