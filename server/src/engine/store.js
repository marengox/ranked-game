// All engine SQL. Points only ever enter through award(), which writes to the append-only ledger.
// pool is the database interface from core/db.js ({ query, tx }); inside tx() the Store wraps the transaction.
import { readAttributionMailboxes } from '../connectors/google/mailbox.js';
import * as events from './event-index.js';
import { partyLabel } from './parties.js';
import { firstBehind, sharedAddressOf } from '../connectors/google/relays.js';
import { qualificationKey } from './counterparty-intake.js';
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
// In SQL, for an outreach_candidates row c: the judge turned it down, and that is all there is to it. An admin's override
// or a dispute settles it. A stage with no verdict (with one of our own addresses) was never judged at all.
const TURNED_DOWN = `(c.settled AND c.state = 'irrelevant' AND c.stage IN ('outreach', 'reply')
  AND EXISTS (SELECT 1 FROM verdicts v WHERE v.kind = 'outreach' AND v.ref = c.source || ':' || c.ref AND NOT v.relevant)
  AND NOT EXISTS (SELECT 1 FROM event_overrides e WHERE e.event_kind = 'verdict:outreach' AND e.event_ref = c.source || ':' || c.ref AND e.source <> 'rescore')
  AND NOT EXISTS (SELECT 1 FROM disputes d WHERE d.event_kind = 'verdict:outreach' AND d.event_ref = c.source || ':' || c.ref))`;
// The newest message it was turned down on, and never one from before the upgrade (migration 110).
const AGAIN_AFTER = "GREATEST(c.read_through, (SELECT since FROM scoring_since WHERE rule = 'second_look'))";
const sizePoints = (size) => RULES.sizes[size] ?? 0;
// The stages of an exchange with one person, which each teammate can earn for themselves.
export const isExchange = (stage) => stage === 'outreach' || stage === 'reply';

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
  priorConversations(options) { return events.priorConversations(this, options); }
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
        for (const a of awards) await db.award({ player: a.player, eventAt: a.event_at ?? row.occurred_at, points: -a.points, kind: 'outreach-reversal', ref: `${a.ref}@excluded@${stamp}`, note: 'Excluded' });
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
        for (const a of awards) await db.award({ player: a.player, eventAt: a.event_at ?? row.occurred_at, points: a.points, kind: 'outreach', ref: `${a.ref}@restored@${stamp}` });
      }
    });
  }
  // Every ledger award for one (entry_key, stage) pair, one per player: each teammate's own exchange with a person, a
  // joint meeting, a deal with several players.
  async outreachAwards(entryKey, stage) {
    const baseRef = `${entryKey}:${stage}`;
    const { rows } = await this.query(
      `SELECT DISTINCT ON (player) player, points::float8 AS points, ref, event_at
       FROM ledger
       WHERE kind = 'outreach' AND regexp_replace(ref, ':(outreach|reply|meeting|qualified|deal)(@.*)?$', ':\\1') = $1
       ORDER BY player, id`,
      [baseRef],
    );
    return rows.length ? rows : [{ player: outreachOwner(), points: RULES.outreach[stage], ref: baseRef }];
  }
  // Joint meetings. A meeting is one calendar event, and every teammate who attended is paid its full points: the first
  // to be recorded under the meeting's own ledger ref, everyone else under '<ref>@<player>', as a deal with several
  // players is.
  //
  // One meeting's awards, the first one first, one per player. ref: the calendar event; base: a ledger ref of the meeting;
  // either may be missing. Its ledger refs come in two forms: under its outreach row's key (which before migration 099 was
  // the party alone and says nothing about the event) and under '<party>#<event>'. Both are looked up, so that a player
  // paid by hand under either is never paid again.
  async meetingAwards({ ref = null, base = null }) {
    const { rows } = await this.query(`SELECT player, (array_agg(points::float8 ORDER BY id))[1] AS points, (array_agg(ref ORDER BY id))[1] AS ref
      FROM (SELECT l.id, l.player, l.points, l.ref, ${events.outreachLedgerRef} AS base FROM ledger l WHERE l.kind = 'outreach' AND l.points > 0) l
      WHERE base = $2::text OR base IN (SELECT entry_key || ':meeting' FROM outreach WHERE source = 'calendar' AND stage = 'meeting' AND ref = $1::text)
        OR right(base, length('#' || $1::text || ':meeting')) = '#' || $1::text || ':meeting'
      GROUP BY player ORDER BY min(id)`, [ref, base]);
    return rows;
  }
  // Teammates with evidence that they were in a meeting: [{ ref, player, basis, fullReadAt? }]. The first evidence stays.
  async addAttendees(list) {
    if (!list.length) return;
    await this.query(`INSERT INTO meeting_attendees (ref, player, basis, full_read_at, created_at)
      SELECT e->>'ref', e->>'player', e->>'basis', (e->>'fullReadAt')::timestamptz, $2 FROM jsonb_array_elements($1) AS e
      ON CONFLICT DO NOTHING`, [JSON.stringify(list), this.now()]);
  }
  // Pays every attendee not paid yet whose meeting has been counted, whichever of the two came first. A meeting that
  // ended before the upgrade to joint meetings (migration 110) pays nobody else by itself, and neither does one the judge
  // turned down when an admin asked again. Returns how many were paid.
  async creditAttendees() {
    const { rows } = await this.query(`SELECT a.ref, a.player, a.full_read_at FROM meeting_attendees a
      JOIN outreach o ON o.source = 'calendar' AND o.stage = 'meeting' AND o.ref = a.ref AND o.status = 'counted'
      WHERE NOT a.credited AND o.occurred_at >= COALESCE((SELECT since FROM scoring_since WHERE rule = 'joint_meetings'), '-infinity')
        AND NOT EXISTS (SELECT 1 FROM verdicts v WHERE v.kind = 'outreach' AND v.ref = 'calendar:' || a.ref AND NOT v.relevant)
      ORDER BY o.occurred_at, a.ref, a.created_at, a.player`);
    let paid = 0;
    for (const { ref, player, full_read_at: fullReadAt } of rows) if (await this.payAttendee({ ref, player, fullReadAt })) paid += 1;
    return paid;
  }
  // Pays one more teammate for a counted meeting the points its first one got, once per player, at the meeting's own time
  // (in the open week once its week has closed). base, at: for a meeting that has no outreach row, a ledger ref of it and
  // its time. False when the player has the points already or the meeting does not count (any more).
  async payAttendee({ ref = null, base = null, at = null, player, fullReadAt = null, note = null }) {
    return this.tx(async (db) => {
      // Excluding the prospect takes back what everyone was paid by then: the lock keeps it from missing this one.
      const { rows: [row] } = await db.query(`SELECT entry_key, status, occurred_at FROM outreach o WHERE stage = 'meeting'
        AND ((source = 'calendar' AND ref = $1::text) OR ${events.outreachRef} = $2::text) ORDER BY (${events.outreachRef} = $2::text) DESC NULLS LAST LIMIT 1 FOR UPDATE`, [ref, base]);
      if (row ? row.status !== 'counted' : !base) return false;
      const own = base ?? `${row.entry_key}:meeting`, eventAt = row?.occurred_at ?? at;
      const awards = await db.meetingAwards({ ref, base: own });
      const paid = !awards.some((a) => a.player === player) && await db.award({ player, eventAt, points: awards[0]?.points ?? RULES.outreach.meeting,
        kind: 'outreach', ref: `${own}@${player}`, note, history: readAsHistory(eventAt, fullReadAt) });
      if (ref) await db.query('UPDATE meeting_attendees SET credited = true WHERE ref = $1 AND player = $2', [ref, player]);
      return paid;
    });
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
      "SELECT prospect FROM outreach WHERE status = 'counted' AND NOT (stage = 'meeting' AND prospect = 'internal') ORDER BY occurred_at, entry_key",
    );
    return [...new Set(rows.map((r) => r.prospect).filter(Boolean))];
  }
  async knownQualifications() {
    return (await this.query(`SELECT o.prospect, s.counterparty FROM outreach o
      LEFT JOIN signals s ON s.source=o.source AND s.ref=o.ref
      WHERE o.stage='qualified' AND (o.status IN ('counted','pending') OR o.reason='Excluded')
      ORDER BY o.occurred_at, o.entry_key`)).rows;
  }
  // Mailbox addresses stay internal while cached evidence exists, even after disconnect.
  // Legacy evidence without a player can use a sign-in, delegated or verified OAuth address.
  async gmailOwners() {
    const { rows } = await this.query(`SELECT p.id, u.email, p.identities->>'google' AS delegated, c.email AS connected
      FROM players p LEFT JOIN users u ON u.id = p.user_id
      LEFT JOIN connections c ON c.user_id = p.user_id AND c.connector = 'google'`);
    const owners = new Map((await this.query('SELECT owner FROM gmail_mailboxes')).rows.map((r) => [r.owner.toLowerCase(), null]));
    for (const field of ['email', 'delegated', 'connected']) {
      for (const r of rows) if (r[field]) owners.set(r[field].toLowerCase(), r.id);
    }
    return owners;
  }
  async gmailAttributionEvidence(configuredMailboxes = []) {
    const [signals, outreachRows, mailboxes] = await Promise.all([
      this.query("SELECT ref, source, occurred_at, sender, subject, counterparty, evidence, player FROM signals WHERE source <> 'drive' AND source <> 'bank'"),
      this.query("SELECT o.prospect, o.stage, o.source, o.occurred_at, l.player FROM outreach o JOIN ledger l ON l.kind = 'outreach' AND regexp_replace(l.ref, ':(outreach|reply|meeting|qualified|deal)(@.*)?$', ':\\1') = o.entry_key || ':' || o.stage WHERE o.status = 'counted' AND o.source IN ('email', 'signed')"),
      readAttributionMailboxes(this, configuredMailboxes),
    ]);
    return { signals: signals.rows, outreachRows: outreachRows.rows, mailboxes: mailboxes.filter(Boolean) };
  }
  // The outreach rows (entry keys) under which a person behind a relay already has this stage by the address they share:
  // people there were not told apart at first, so one of them holds it, whoever wrote first in the conversation it was
  // counted from.
  async creditedBehindRelay(party, stage) {
    const shared = sharedAddressOf(party);
    if (!shared) return [];
    const { rows } = await this.query(`SELECT o.entry_key, c.payload->'conversation' AS conversation FROM outreach o JOIN outreach_candidates c ON c.source = o.source AND c.ref = o.ref
      WHERE o.stage = $2 AND $1 IN (o.dedup_key, o.entry_key)`, [shared, stage]);
    return rows.filter((row) => row.conversation && firstBehind(row.conversation, shared) === party).map((row) => row.entry_key);
  }
  // When each rule that applies from an upgrade on began here (migrations 110 and 111): { rule: ISO time }. A rule without
  // an entry has always applied.
  async scoringSince() {
    return Object.fromEntries((await this.query('SELECT rule, since FROM scoring_since')).rows.map((r) => [r.rule, new Date(r.since).toISOString()]));
  }
  // Who has the outreach or reply with a person (key), and whether `player` can still earn it from a message at `at`:
  // { row, players, own, open }.
  //   row      the person's outreach row for the stage, locked: the first teammate's. Null when there is none
  //   players  everyone paid for it, under the row's key or the person's, also by hand; own: this player is one of them
  //   open     nobody is ever paid twice. Each teammate earns it for themselves, except from a message older than the
  //            upgrade that brought this (migration 111, 'teammate_credit') or an outreach to someone a colleague had
  //            already written to on the thread (joined, engine/outreach-pipeline.js): then only the first teammate does.
  async exchangeState({ key, stage, player, at, party = null, joined = false }) {
    const { rows } = await this.query(`SELECT entry_key, status, occurred_at FROM outreach WHERE stage = $2 AND (dedup_key = $1 OR entry_key = $1)
      ORDER BY dedup_key = $1 DESC NULLS LAST FOR UPDATE`, [key, stage]);
    const entries = [...rows.map((r) => r.entry_key), ...await this.creditedBehindRelay(party, stage)];
    const awards = (await this.query(`SELECT l.player, min(l.event_at) AS at FROM ledger l WHERE l.kind = 'outreach' AND ${events.outreachLedgerRef} = ANY($1::text[]) GROUP BY l.player`,
      [[...new Set([key, ...entries])].map((entry) => `${entry}:${stage}`)])).rows;
    // A row without a ledger award is the outreach owner's, as everywhere (outreachAwards).
    if (entries.length && !awards.length) awards.push({ player: outreachOwner(), at: rows[0]?.occurred_at ?? 0 });
    // An admin can also pay a conversation that did not score, through its verdict (admin/events.js).
    const raised = async () => (await this.query(`SELECT 1 FROM outreach_candidates c
      JOIN ledger l ON l.kind = 'override' AND split_part(l.ref, '@', 1) = 'verdict:outreach:' || replace(c.source || ':' || c.ref, '@', '%40')
      WHERE c.entry_key = $1 AND c.stage = $2 AND c.payload->>'player' = $3 HAVING sum(l.points) > 0`, [key, stage, player])).rows.length > 0;
    const own = awards.some((a) => a.player === player) || await raised();
    const row = rows[0] ?? null;
    const since = (await this.scoringSince()).teammate_credit;
    const before = (time) => Boolean(since) && +new Date(time) < Date.parse(since);
    const taken = joined ? awards.length > 0 : before(at) && [...awards.map((a) => a.at), ...rows.map((r) => r.occurred_at)].some(before);
    return { row, players: awards.map((a) => a.player), own, open: !own && !taken && (!row || row.status === 'counted') };
  }
  // An outreach or reply a player earned with one person: the first teammate's under the person's own ledger ref, everyone
  // else's under '<ref>@<player>', at the time of their own message. False when it is not theirs to earn (exchangeState).
  async recordExchange({ key, prospect, stage, at, source, ref, title, label, party, player, points, joined, history }) {
    let state = await this.exchangeState({ key, stage, player, at, party, joined });
    if (!state.open) return false;
    let awardRef = `${key}:${stage}`;
    if (!state.row) {
      const { rows } = await this.query(`INSERT INTO outreach (entry_key, dedup_key, prospect, stage, status, occurred_at, source, ref, title, label) VALUES ($1, $1, $2, $3, 'counted', $4, $5, $6, $7, $8)
        ON CONFLICT DO NOTHING RETURNING entry_key`, [key, prospect, stage, at, source, ref, title, label]);
      // Another pass recorded it meanwhile: it is known and locked now.
      if (!rows.length) {
        state = await this.exchangeState({ key, stage, player, at, party, joined });
        if (!state.open || !state.row) return false;
      }
    }
    if (state.row) awardRef = `${state.row.entry_key}:${stage}@${player}`;
    if (!await this.award({ player, eventAt: at, points, kind: 'outreach', ref: awardRef, history })) return false;
    await this.query('UPDATE outreach_candidates SET award_ref = $3 WHERE source = $1 AND ref = $2', [source, ref, awardRef]);
    return true;
  }
  // A stage the outreach pipeline settled, under the key it counts once under (candidate.key, see
  // engine/outreach-pipeline.js). Outreach and reply count once per person for each teammate (recordExchange). For the
  // other stages a key already counted adds nothing: the first to reach it keeps it.
  // The one exception adds and never takes away: a teammate's copy of the same signed notice (one send reaches every
  // co-recipient within minutes) credits that teammate too, at the original time. A later notice about the document,
  // a reminder or a re-send, adds nothing. fullReadAt: the start of the full read that first saw the candidate, if one
  // did; a stage from before it is history and counts on its own day (weeks.js readAsHistory).
  async recordAutomatic({ prospect, stage, at, source, ref, title, key = null, document = null, player = outreachOwner(), players = null, points = RULES.outreach[stage], label = null, party = null, conversation = null, fullReadAt = null, joined = false, internal = false }) {
    const history = readAsHistory(at, fullReadAt);
    // A candidate offered before labels were written still carries its conversation, so its label is worked out here.
    // Only the admin candidate log needs the calendar title. Shared views and feeds get a neutral label.
    const shown = internal ? 'Internal meeting' : label ?? partyLabel({ source, party, conversation });
    const reason = internal ? 'Attended an internal meeting with another person. Daily standups are excluded.' : null;
    const recipients = Array.isArray(players) && players.length ? [...new Set(players)] : [player];
    // Keep the winning document in the ledger ref for co-recipient matching. Qualification itself is unique
    // per counterparty, even for a pending candidate carrying an old per-document key.
    const entryKey = stage === 'qualified' || (stage === 'deal' && key == null)
      ? `${prospect}#${document ?? ref ?? ''}` : key ?? prospect;
    const dedupKey = stage === 'qualified' ? qualificationKey(prospect) : entryKey;
    return this.tx(async (db) => {
      if ((await db.query('SELECT 1 FROM excluded_prospects WHERE prospect=$1',[prospect])).rows.length) return false;
      if (isExchange(stage)) return db.recordExchange({ key: entryKey, prospect, stage, at, source, ref, title, label: shown, party, player: recipients[0], points, joined, history });
      const { rows } = await db.query(
        `INSERT INTO outreach (entry_key, dedup_key, prospect, stage, status, occurred_at, source, ref, title, label, reason) VALUES ($1, $2, $3, $4, 'counted', $5, $6, $7, $8, $9, $10)
         ON CONFLICT DO NOTHING RETURNING entry_key`, [entryKey, dedupKey, prospect, stage, at, source, ref, internal ? null : title, shown, reason]);
      if (!rows.length) {
        if (source !== 'signed') return false;
        const counted = (await db.query("SELECT entry_key, occurred_at FROM outreach WHERE dedup_key = $1 AND stage = $2 AND status = 'counted' AND source = 'signed'", [dedupKey, stage])).rows[0];
        if (stage === 'qualified' && counted?.entry_key !== entryKey) return false;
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
  // readThrough: the newest message by a person in its conversation, kept beside the payload (reopenCandidate).
  async addCandidates(events) {
    const batch = new Map();
    const flush = async () => {
      if (!batch.size) return;
      await this.query(`INSERT INTO outreach_candidates (source,ref,prospect,entry_key,stage,occurred_at,payload,read_through)
        SELECT e->>'source',e->>'ref',e->>'prospect',COALESCE(e->>'key',e->>'prospect'),e->>'stage',(e->>'at')::timestamptz,e - 'readThrough',(e->>'readThrough')::timestamptz
        FROM jsonb_array_elements($1) AS e
        ON CONFLICT (source,ref) DO UPDATE SET payload=CASE WHEN outreach_candidates.payload ? 'fullReadAt'
            THEN jsonb_set(EXCLUDED.payload,'{fullReadAt}',outreach_candidates.payload->'fullReadAt')
            ELSE EXCLUDED.payload - 'fullReadAt' END,prospect=EXCLUDED.prospect,entry_key=EXCLUDED.entry_key,stage=EXCLUDED.stage,occurred_at=EXCLUDED.occurred_at,read_through=EXCLUDED.read_through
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
  // Which of these (source, ref) already have a candidate, or an award an admin made without one, and who it is about:
  // [{ source, ref, party, prospect, awarded, player, reopened, again_after }]. awarded: there is an award and no candidate.
  // reopened: it is waiting to be judged again. again_after: the judge turned it down, and a message by a person later
  // than this has it judged again (reopenCandidate); null when nothing does.
  async candidateParties(refs) {
    return (await this.query(`WITH asked AS (SELECT DISTINCT source, ref FROM jsonb_to_recordset($1::jsonb) AS e(source text, ref text)),
      stored AS (SELECT c.source, c.ref, c.prospect, lower(c.payload->>'party') AS party, false AS awarded, c.payload->>'player' AS player,
        c.reopened_at IS NOT NULL AND NOT c.settled AND c.state = 'pending' AS reopened, CASE WHEN ${TURNED_DOWN} THEN ${AGAIN_AFTER} END AS again_after
        FROM outreach_candidates c JOIN asked USING (source, ref))
      SELECT * FROM stored UNION ALL
      SELECT o.source, o.ref, o.prospect, lower(o.entry_key), true, NULL, false, NULL FROM outreach o JOIN asked USING (source, ref)
        WHERE NOT EXISTS (SELECT 1 FROM stored s WHERE s.source = o.source AND s.ref = o.ref)`, [JSON.stringify(refs)])).rows;
  }
  // Opens a stage the judge turned down for one more judgement, because of a message written since (event.readThrough):
  // event is the stage with its whole conversation, dated at that message, so it counts from there and never on a day
  // that has closed. The earlier verdict is kept in earlier_verdicts. False when there is nothing (more) to judge again,
  // or nothing to earn: the player already has the stage with that person, or it is not theirs to earn (exchangeState).
  async reopenCandidate({ readThrough, ...event }) {
    const at = this.now(), ref = `${event.source}:${event.ref}`;
    return this.tx(async (db) => {
      // An admin's override locks the verdict too, so either it is seen here or it finds the verdict gone.
      await db.query("SELECT 1 FROM verdicts WHERE kind = 'outreach' AND ref = $1 FOR UPDATE", [ref]);
      if (!(await db.exchangeState(event)).open) return false;
      const { rows } = await db.query(`UPDATE outreach_candidates c SET state='pending',settled=false,delayed=false,payload=$3,prospect=$4,entry_key=$5,
          occurred_at=$6,read_through=$7::timestamptz,reopened_at=$7::timestamptz,updated_at=$8
        WHERE c.source=$1 AND c.ref=$2 AND ${TURNED_DOWN} AND ${AGAIN_AFTER} < $7::timestamptz RETURNING 1`,
      [event.source, event.ref, JSON.stringify(event), event.prospect, event.key, event.at, readThrough, at]);
      if (!rows.length) return false;
      await db.query("INSERT INTO earlier_verdicts (kind, ref, verdict, replaced_at) SELECT kind, ref, to_jsonb(v), $2 FROM verdicts v WHERE kind = 'outreach' AND ref = $1", [ref, at]);
      await db.query("DELETE FROM verdicts WHERE kind = 'outreach' AND ref = $1", [ref]);
      await db.query('UPDATE outreach_timings SET occurred_at=$3,seen_at=$4,classified_at=NULL,awarded_at=NULL,board_version=NULL,applied_at=NULL WHERE source=$1 AND ref=$2',
        [event.source, event.ref, event.at, at]);
      return true;
    });
  }
  // The accounts whose older stages are held back: [{ channel, owner, before, released }] (migration 109).
  async outreachHolds() { return (await this.query('SELECT channel, owner, before, released FROM outreach_holds')).rows; }
  // Latency: the first sighting of each (source, ref); later offers keep it.
  async seen(events, at = this.now()) {
    await this.query(`INSERT INTO outreach_timings (source,ref,occurred_at,seen_at)
      SELECT e->>'source',e->>'ref',(e->>'at')::timestamptz,$2 FROM jsonb_array_elements($1) AS e ON CONFLICT DO NOTHING`,
    [JSON.stringify(events.map(({ source, ref, at: occurred }) => ({ source, ref, at: occurred }))), at]);
  }
  async pendingCandidates() {
    return (await this.query(`SELECT payload, read_through FROM outreach_candidates
      WHERE state='pending' AND NOT settled ORDER BY occurred_at,source,ref`)).rows.map((r) => ({ ...r.payload, ...(r.read_through ? { readThrough: r.read_through } : {}) }));
  }
  // Each (entry key, stage) with a classified candidate not yet settled.
  async unsettledClassified() {
    return (await this.query(`SELECT DISTINCT entry_key AS key, stage FROM outreach_candidates WHERE NOT settled AND state <> 'pending'`)).rows;
  }
  // readThrough: what the judge had read, in case a later message replaced the candidate meanwhile.
  async readyCandidate(event, evaluated, readThrough = null) {
    await this.query(`WITH ruled AS (UPDATE outreach_candidates SET state=$3,payload=$4,delayed=false,updated_at=$5,read_through=$6
      WHERE source=$1 AND ref=$2 AND state='pending' RETURNING source,ref)
      UPDATE outreach_timings t SET classified_at=$5 FROM ruled WHERE t.source=ruled.source AND t.ref=ruled.ref`,
    [event.source,event.ref,evaluated ? 'ready' : 'irrelevant',JSON.stringify(evaluated ?? event),this.now(),readThrough]);
  }
  async delayCandidate(event) {
    await this.query(`UPDATE outreach_candidates SET delayed=true,updated_at=$3
      WHERE source=$1 AND ref=$2 AND state='pending'`,[event.source,event.ref,this.now()]);
  }
  // Settles one key's candidates in time order. The first to reach the key is credited; an earlier candidate still
  // pending holds every later one back, so a slow verdict cannot hand the stage to someone who reached it later. An
  // outreach or reply a player earns for themselves (exchangeState) only waits behind that player's own.
  async finalizeCandidates(key, stage) {
    return this.tx(async (db) => {
      const { rows } = await db.query(`SELECT source,ref,state,payload FROM outreach_candidates
        WHERE entry_key=$1 AND stage=$2 AND NOT settled ORDER BY occurred_at,source,ref FOR UPDATE`, [key,stage]);
      const since = isExchange(stage) ? Date.parse((await db.scoringSince()).teammate_credit ?? '') || -Infinity : Infinity;
      const pending = new Set();
      let counted=0, settled=0;
      for (const row of rows) {
        const { player, at, joined } = row.payload;
        if (row.state === 'pending') { pending.add(player); continue; }
        if (Date.parse(at) >= since && !joined ? pending.has(player) : pending.size) continue;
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
    // A qualified claim competes with automatic awards, whose entry keys still include the document.
    try {
      const { rows } = await this.query(
        `INSERT INTO outreach (entry_key, dedup_key, prospect, stage, status, occurred_at, source, note)
         VALUES ($1, $5, $1, $2, 'pending', $3, 'claim', $4)
         ON CONFLICT (entry_key, stage) DO UPDATE SET status = 'pending', occurred_at = $3, note = $4,
           dedup_key = EXCLUDED.dedup_key, judge_error = NULL, reason = NULL
         WHERE outreach.status = 'rejected' AND outreach.source = 'claim'
         RETURNING prospect`, [clean, stage, this.now(), note ?? null, stage === 'qualified' ? qualificationKey(clean) : null]);
      if (rows.length) return clean;
    } catch (error) {
      if (error.constraint !== 'outreach_dedup_key') throw error;
    }
    throw fail(409, 'This stage is already counted or waiting for a ruling');
  }
  async pendingClaims() { return (await this.query(`SELECT prospect, stage, note, occurred_at FROM outreach WHERE status = 'pending' ORDER BY occurred_at`)).rows; }
  async recordClaimFailure(prospect, stage, message) { await this.query('UPDATE outreach SET judge_error = $3 WHERE entry_key = $1 AND stage = $2', [prospect, stage, message]); }
  async ruleClaim(prospect, stage, ruling) {
    return this.tx(async (db) => {
      const status = ruling.verdict === 'met' ? 'counted' : 'rejected';
      const { rows } = await db.query(
        `UPDATE outreach SET status = $3, reason = $4, prompt_version = $5, model = $6, decided_by = 'judge', decided_at = $7,
           dedup_key = CASE WHEN stage = 'qualified' AND $3 = 'rejected' THEN NULL ELSE dedup_key END, judge_error = NULL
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
      await db.query(`UPDATE outreach SET status = $3, reason = $4, decided_by = $5, decided_at = $6,
        dedup_key = CASE WHEN stage <> 'qualified' THEN dedup_key WHEN $3 = 'counted' THEN replace(prospect, ' ', '') END
        WHERE entry_key = $1 AND stage = $2`, [prospect, stage, status, reason.trim(), by, at]);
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
