// Pure scoring (PvP): the roster's scored events in, every player's LP and ranks out. No I/O here. The rules are in
// rules.js and explained in the rulebook.
import { RULES } from './rules.js';
import { addDays, closeInstant, dayOf, daysBetween } from './weeks.js';

// The rank band an LP value sits in: 0 is Wood, bands.length is the top band (Challenger if #1).
export function bandIndex(lp, rules = RULES) {
  const index = rules.bands.findIndex((upper) => lp < upper);
  return index >= 0 ? index : rules.bands.length;
}

const sum = (list) => list.reduce((a, b) => a + b, 0);

// The curve: what a gap (a player's points today minus the median) is worth in LP. Symmetric and logarithmic, so one
// enormous day or one bad day cannot swing LP without limit. s (scale) and p (par) are the admin's.
export const curve = (gap, rules = RULES) => rules.scale * Math.sign(gap) * Math.log(1 + Math.abs(gap) / rules.par);

// MMR: a player's hidden form, a moving average of their daily gaps (half-life mmrHalfLife days), carried across seasons.
// The multiplier compares where a player stands among the day's roster by MMR and by LP, each as a share of the others they
// are above (ties count half, so 0 is the bottom, 1 the top): standing = rank by MMR − rank by LP. Under-ranked players
// (standing > 0) gain more and lose less, over-ranked players the reverse; smooth, with no caps. c is the admin's mmrWeight.
//   m = exp(c · standing) on gains, 1 ÷ m on losses
// Hidden: never put the MMR, the standing or m in a player-facing payload.
export const mmrMultiplier = (change, { standing, placing } = {}, rules = RULES) => {
  if (placing || standing == null) return 1;
  const m = Math.exp(rules.mmrWeight * standing);
  return change < 0 ? 1 / m : m;
};
const nextMmr = (mmr, gap, rules) => mmr + (1 - 2 ** (-1 / rules.mmrHalfLife)) * (gap - mmr);
// Where value sits among values (its own included once): the share of the others below it, ties counting half.
function rankAmong(values, value) {
  if (values.length < 2) return 0.5;
  const below = values.filter((v) => v < value).length, level = values.filter((v) => v === value).length - 1;
  return (below + level / 2) / (values.length - 1);
}
// The level of the model before 1.0, which MMR starts from at launch: the mean of a player's first `placement` days of
// points from their first work event, then a moving average of the day's points (same half-life), a day counting at most
// LEGACY_DAILY_CAP. In points per day; null before the player's first work day.
const LEGACY_DAILY_CAP = 30;
function nextLevel(legacy, points, rules) {
  const input = Math.min(points, LEGACY_DAILY_CAP);
  if (legacy.placed.length < Math.max(1, rules.placement)) {
    legacy.placed.push(input);
    legacy.level = sum(legacy.placed) / legacy.placed.length;
  } else legacy.level = nextMmr(legacy.level, input, rules);
}

// The median of a list of numbers (0 for an empty list).
function median(values) {
  if (!values.length) return 0;
  const v = [...values].sort((a, b) => a - b), m = v.length >> 1;
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

// Per-kind normalisation (rules.normalize): the family a scored event's points belong to. engineering: PRs and direct
// commits with their ship bonuses and reverts; pipeline: every outreach stage and its reversals; social: posts. An admin
// correction (kind 'override') belongs to the family of the event it corrects, whose key starts its ref (admin/events.js
// eventKey: a PR's 'repo#n', else '[verdict:]kind:ref'). Attendance, and anything else, is in no family.
const FAMILIES = { pr: 'engineering', direct: 'engineering', commit: 'engineering', ship: 'engineering', revert: 'engineering', outreach: 'pipeline', 'outreach-reversal': 'pipeline', social: 'social' };
export function familyOf({ kind, ref }) {
  if (kind !== 'override') return FAMILIES[kind] ?? null;
  const key = String(ref ?? '').replace(/^verdict:/, '');
  const prefix = /^([a-z][\w-]*):/.exec(key)?.[1];
  return prefix ? FAMILIES[prefix] ?? null : key.includes('#') ? 'engineering' : null;
}

// The factors that rescale a day's points by family, fixed when the day opens from the days before it only:
//   norm_F = the median active day of family F (a player's day with points in F, their F points) over the previous
//            windowDays game days, across the roster
//   K      = the median active day of all work combined (a player's day total with any work points) over the same window
// and points of F count × K ÷ norm_F. A family with fewer than minActiveDays active days in the window is not rescaled
// (norm_F = K), and with no history at all (no K) nothing is. history: day -> { all: [totals], [family]: [totals] }.
function dayFactors(history, day, { windowDays, minActiveDays }) {
  const pooled = { all: [] };
  for (let i = 1; i <= windowDays; i++) {
    const past = history.get(addDays(day, -i));
    if (past) for (const [family, totals] of Object.entries(past)) (pooled[family] ??= []).push(...totals);
  }
  if (!pooled.all.length) return null;
  const k = median(pooled.all);
  return Object.fromEntries(Object.entries(pooled).filter(([family]) => family !== 'all')
    .map(([family, totals]) => [family, totals.length >= minActiveDays ? k / median(totals) : 1]));
}

// Each game day is a match against the team. players: [{ id, events, active = true, from, until }] the whole roster, each with
// their scored events across seasons ({ at, points, kind?, ...anything }; `at` is the instant the event counts at, a Date,
// a timestamp or an ISO string; any order). points are hidden: an input only, the same for every kind of work.
// A game day runs from one company-time cutoff to the next, named by the date it closes on, weekends included. An event
// counts toward the game day of its `at`: the ledger hands in the moment a verdict was decided when it came after its
// own day had closed (view.js), so a closed day never changes.
// The roster on a day, whose points make the median (players on zero included): everyone who scored that day, every
// active player between `from` and `until` (the admin's "plays from / until" dates; open-ended when missing), and a former
// player (active: false) from `from` (else their first event) to `until` (else their last event). Dates keep a player who
// joins or leaves from rewriting the medians of days already played.
// On each of a player's work events, LP moves by m · (f(gap now) − f(gap at their previous event today)), both gaps
// against the median at that moment, so other players' events never move it. At the cutoff one close line moves the
// day to m · f(gap final). LP starts each season at 0 and never goes below 0, so near 0 a line can move less than that.
// Attendance rows are flat LP deductions, never points. A raid win pays at the close of its day.
// Promotion is immediate; you drop a rank only once more than demotionBuffer LP below its floor.
// Options:
//   seasonOf    (day) => season number, or null for a day outside every season (nothing happens on it)
//   raidDays    the days a raid win pays on (one entry per win), at the day's close
//   from        the first day to score (default: the day of the first event)
//   now         the instant to score up to: later events are ignored, and the open day has no close line yet
//   launch      the first day of 1.0 (a day). Before it the multiplier is 1 and the old level is kept instead of an MMR; on it
//               every player's MMR starts from that level rescaled to gap units (their level minus the roster's median
//               level, players without one at 0), LP carries on as it was, and a placement opens for everyone. Without it
//               MMR runs from the first day, each player starting at 0.
//   multiplier  (change, { player, day, season, lp, placing, line, mmr, standing }) => m, the multiplier on a line's change
//               (line: 'event' | 'close'). Default: mmrMultiplier (exp(c · standing) on gains, its inverse on losses,
//               1 while placing or before launch). standing is null before launch.
//   away        (player, day) => true when the player is not playing that day (a PTO day): no match, no LP change, and
//               not in the median
// rules.normalize: { enabled, windowDays, minActiveDays }: when enabled, each work event's points count × its family's
// factor for the day (dayFactors) toward the day's points and the median; the gap, the curve and the lines are unchanged.
// Attendance and raids are never rescaled.
// Returns { [id]: { days, events } }.
//   days: one row per game day from `from` to the day `now` falls in, oldest first:
//     { day, season, points, median, n, gain, close, penalty, raid, delta, lp, band, atRisk, change, placing, open, away, mmr }
//     points: the day's points, normalised when rules.normalize is on (a take-back lowers it, never below 0). median: the
//     roster's median at the close, or now. Both are hidden: never put them in a player-facing payload. n: work events. gain: LP from the event lines.
//     close: LP from the close line (0 until the cutoff). penalty: LP deducted for attendance (<= 0). raid: a raid win
//     paid at the close. delta: gain + close + penalty, the day's net LP change (raid not included). lp: LP at the
//     day's close, or at `now` for the open day. change: 'up' | 'down' | null, a rank change that day. placing: a
//     placement day, normal play with the multiplier at 1: before the player's first work event, or one of their first
//     `placement` days counted from it (never again), and from launch on one of the first `placement` days of the season
//     (counted from its first day scored) or of 1.0 (from launch). mmr: the hidden MMR the day ran on, from before its
//     close (null before launch or before the player's first match). MMR moves at each close the player played (not on an
//     away day), carries across seasons, and keeps moving while placing.
//   events: every event that counted, in time order: { ...event, at (ISO), day, season, gain, lp }. gain is the LP the
//     event line moved (0 for a 0-point row); lp: LP right after it.
export function scoreRoster(players, { seasonOf = () => 1, raidDays = [], from, now = new Date(), rules = RULES, launch, multiplier = (change, context) => mmrMultiplier(change, context, rules), away = () => false } = {}) {
  const nowMs = new Date(now).getTime();
  const state = players.map((p, index) => {
    const counted = (p.events ?? []).map((e, i) => ({ e, i, t: new Date(e.at).getTime() })).filter(({ t }) => Number.isFinite(t) && t <= nowMs)
      .sort((a, b) => a.t - b.t || a.i - b.i);
    const days = counted.map(({ t }) => dayOf(t));
    const firstWork = counted.find(({ e }) => e.kind !== 'attendance');
    const active = p.active !== false;
    return {
      id: p.id, index, counted, days: new Set(days),
      firstDay: days[0] ?? null, firstWorkDay: firstWork ? dayOf(firstWork.t) : null,
      // a former player with no events and no dates never played: an empty range
      joined: p.from ?? (active ? null : days[0] ?? '9999-12-31'), left: p.until ?? (active ? null : days.at(-1) ?? ''),
      season: null, lp: 0, band: 0, mmr: null, legacy: { placed: [], level: null }, rows: [], scored: [],
    };
  });
  const firstDays = state.map((s) => s.firstDay).filter(Boolean).sort();
  const first = from ?? firstDays[0];
  const out = Object.fromEntries(state.map((s) => [s.id, { days: s.rows, events: s.scored }]));
  if (!first) return out;
  const byDay = new Map();
  for (const s of state) for (const x of s.counted) { const day = dayOf(x.t); if (!byDay.has(day)) byDay.set(day, []); byDay.get(day).push({ s, ...x }); }
  let launched = launch == null, openSeason = null, seasonStart = null;
  // Placement: the player's first `placement` days from `start` (a day, or null for none).
  const placingFrom = (start, day) => start != null && start <= day && day < addDays(start, rules.placement);
  const rostered = (s, day) => s.days.has(day) || ((s.joined == null || s.joined <= day) && (s.left == null || day <= s.left));
  const normalize = rules.normalize?.enabled ? rules.normalize : null;
  // Normalisation: day -> { all, [family] } the raw totals of the day's active players (on the roster and not away), from
  // every day scored, a day outside the seasons included (its work tells what a typical day is, though nothing is played).
  const history = new Map();
  const record = (day) => {
    const own = new Map();
    for (const { s, e } of byDay.get(day) ?? []) {
      const family = e.kind === 'attendance' ? null : familyOf(e);
      if (!family || !rostered(s, day) || away(s.id, day)) continue;
      const points = Number(e.points) || 0, totals = own.get(s) ?? own.set(s, { all: 0 }).get(s);
      totals.all += points; totals[family] = (totals[family] ?? 0) + points;
    }
    const totals = { all: [] };
    for (const t of own.values()) for (const [family, value] of Object.entries(t)) if (value > 0) (totals[family] ??= []).push(value);
    history.set(day, totals);
  };

  for (const day of daysBetween(first, dayOf(nowMs))) {
    const season = seasonOf(day);
    if (normalize) record(day);
    if (season == null) continue;
    if (season !== openSeason) { openSeason = season; seasonStart = day; }
    const end = closeInstant(day).getTime(), closed = nowMs >= end;
    const raid = closed ? raidDays.filter((d) => d === day).length * rules.raid : 0;
    const playing = new Set(state.filter((s) => rostered(s, day) && !away(s.id, day)));
    const today = new Map(), last = new Map(), day_ = new Map();
    if (!launched && day >= launch) {
      // Launch: MMR starts from the old level, rescaled to gap units against the roster's median level.
      launched = true;
      const level = (s) => s.legacy.level ?? 0;
      const mid = median(state.filter((s) => rostered(s, day)).map(level));
      for (const s of state) s.mmr = level(s) - mid;
    }
    for (const s of state) {
      if (s.season !== season) { s.season = season; s.lp = 0; s.band = 0; }
      if (launched && s.mmr == null && playing.has(s)) s.mmr = 0;
      today.set(s, 0); last.set(s, 0);
      // Placing: before the player's first work event, their first days from it, and (from launch on) the first days of
      // the season and of 1.0.
      const placing = s.firstWorkDay == null || day < s.firstWorkDay || placingFrom(s.firstWorkDay, day)
        || (launched && (placingFrom(seasonStart, day) || placingFrom(launch, day)));
      day_.set(s, { gain: 0, close: 0, penalty: 0, n: 0, placing, mmr: s.mmr, standing: null });
    }
    // Where each player stands by MMR against by LP, among the day's roster as the day opens.
    if (launched) {
      const mmrs = [...playing].map((s) => s.mmr), lps = [...playing].map((s) => s.lp);
      for (const s of playing) day_.get(s).standing = rankAmong(mmrs, s.mmr) - rankAmong(lps, s.lp);
    }
    const medianNow = () => median([...playing].map((s) => today.get(s)));
    // A line moves LP by m times its change, never below 0, and returns what it actually moved.
    const move = (s, change, line) => {
      if (!change) return 0;
      const { placing, mmr, standing } = day_.get(s);
      const m = multiplier(change, { player: s.id, day, season, lp: s.lp, placing, line, mmr, standing });
      const moved = Math.max(-s.lp, m * change) || 0; // no -0 at the floor
      s.lp += moved;
      return moved;
    };
    const events = (byDay.get(day) ?? []).sort((a, b) => a.t - b.t || a.s.index - b.s.index || a.i - b.i);
    const factors = normalize && dayFactors(history, day, normalize);
    for (const { s, e, t } of events) {
      if (!playing.has(s)) continue;
      const row = day_.get(s);
      let points = Number(e.points) || 0;
      if (factors && e.kind !== 'attendance') points *= factors[familyOf(e)] ?? 1;
      let gain = 0;
      if (e.kind === 'attendance') {
        // Attendance rows are LP deductions, never work points.
        gain = -Math.min(s.lp, Math.max(0, -points)) || 0;
        s.lp += gain; row.penalty += gain;
      } else if (points !== 0) {
        today.set(s, Math.max(0, today.get(s) + points));
        const value = curve(today.get(s) - medianNow(), rules);
        gain = move(s, value - last.get(s), 'event');
        last.set(s, value);
        row.gain += gain; row.n += 1;
      }
      s.scored.push({ ...e, at: new Date(t).toISOString(), day, season, gain, lp: s.lp });
    }
    const finalMedian = medianNow();
    for (const s of state) {
      const row = day_.get(s);
      if (closed && playing.has(s)) row.close = move(s, curve(today.get(s) - finalMedian, rules) - last.get(s), 'close');
      if (closed && launched && playing.has(s)) s.mmr = nextMmr(s.mmr, today.get(s) - finalMedian, rules);
      if (closed && !launched && s.firstWorkDay != null && day >= s.firstWorkDay) nextLevel(s.legacy, today.get(s), rules);
      s.lp += raid;
      const raw = bandIndex(s.lp, rules), before = s.band;
      s.band = raw >= s.band ? raw : Math.min(s.band, bandIndex(s.lp + rules.demotionBuffer, rules));
      s.rows.push({
        day, season, points: today.get(s), median: finalMedian, n: row.n, gain: row.gain, close: row.close, penalty: row.penalty, raid,
        delta: row.gain + row.close + row.penalty, lp: s.lp, band: s.band, atRisk: s.band > raw,
        change: s.band > before ? 'up' : s.band < before ? 'down' : null, placing: row.placing, open: !closed, away: rostered(s, day) && !playing.has(s), mmr: row.mmr,
      });
    }
  }
  return out;
}

// weeks: [{ week, score }] closed weeks, oldest first. days: that player's scoreRoster day rows.
// Each week gets its points, the LP it closed on, and what LP did over it: gain (the event lines), close (the close lines),
// delta (net: the sum of its days' net change) and raid. streak counts weeks in a row at the target or more, for the raid bosses.
export function weekRows(weeks, days, { seasonOf = () => 1, weekOfDay, rules = RULES } = {}) {
  const rows = [];
  let season = null, streak = 0;
  for (const w of weeks) {
    const s = seasonOf(w.week);
    if (s == null) continue;
    if (s !== season) { season = s; streak = 0; }
    const own = days.filter((d) => weekOfDay(d.day) === w.week);
    const closing = days.filter((d) => d.day <= w.week).at(-1) ?? null;
    streak = w.score >= rules.target ? streak + 1 : 0;
    rows.push({
      week: w.week, season: s, score: w.score, zero: w.score <= 0, streak,
      gain: sum(own.map((d) => d.gain)), close: sum(own.map((d) => d.close ?? 0)), penalty: sum(own.map((d) => d.penalty ?? 0)), delta: sum(own.map((d) => d.delta)), raid: sum(own.map((d) => d.raid)),
      lp: closing?.season === s ? closing.lp : 0, band: closing?.season === s ? closing.band : 0,
    });
  }
  return rows;
}

// The top band is Challenger only for #1; anyone else up there shows as Diamond.
export function rankIndex(band, isFirst, rules = RULES) {
  const top = rules.bands.length;
  return band >= top && !isFirst ? top - 1 : Math.min(band, top);
}

// Place is by LP; ties go to the best week of the season (by points), then the name.
// players: [{ name, days, rows }] with this season's day rows and week rows. placing: still in the season's placement days.
export function standings(players, rules = RULES) {
  const scored = players.map((p) => {
    const today = p.days?.at(-1) ?? null;
    const counted = p.rows ?? [];
    return {
      ...p, today, last: p.rows?.at(-1) ?? null,
      rating: today ? today.lp : 0,
      band: today ? today.band : 0,
      atRisk: today ? today.atRisk : false,
      placing: !today || today.placing,
      best: counted.length ? Math.max(...counted.map((r) => r.score)) : 0,
    };
  });
  return scored
    .sort((a, b) => b.rating - a.rating || b.best - a.best || a.name.localeCompare(b.name))
    .map((p, i) => {
      const rank = rankIndex(p.band, i === 0, rules);
      return { ...p, place: i + 1, rank, rankName: rules.ranks[rank], next: nextRank(p.rating, rank, rules) };
    });
}

// What it takes to reach the next rank: the LP gap. A gap of 0 below Challenger means you're
// there on LP but not #1.
export function nextRank(rating, rank, rules = RULES) {
  if (rank >= rules.bands.length) return null;
  const floor = rules.bands[rank];
  return { rank: rank + 1, rankName: rules.ranks[rank + 1], floor, gap: Math.max(0, floor - rating) };
}
