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

// Duels. Every game day each player duels every teammate playing that day; d is their points minus the teammate's. The
// stake of a duel grows with d but flattens (s and p are the admin's scale and par), so one enormous day cannot swing LP
// without limit:
//   stake(d) = s · ln(1 + |d| ÷ p)
// Won (d > 0): +stake · exp(k · Δ). Lost (d < 0): −λ · stake · exp(−k · Δ). Level: 0. Δ = (MMR of the teammate − own MMR)
// ÷ mmrScale, so beating a stronger player pays more and losing to one costs less (the reverse against a weaker one).
// k is duelK (0 while placing or before launch: the stakes are not weighted by MMR), λ is duelLossWeight.
// The day's value is the mean of the player's duels; a player with no teammate that day has nothing to duel (0).
// Hidden: never put the MMR, Δ or the points in a player-facing payload.
export const stake = (d, rules = RULES) => rules.scale * Math.log(1 + Math.abs(d) / rules.par);
// One duel's LP: d the points difference, delta the normalised MMR edge Δ of the teammate, k the MMR weight (duelK).
export function duel(d, { delta = 0, k } = {}, rules = RULES) {
  if (!d) return 0;
  const w = (k ?? rules.duelK) * delta, g = stake(d, rules);
  return d > 0 ? g * Math.exp(w) : -rules.duelLossWeight * g * Math.exp(-w);
}
// MMR: a player's hidden form, a moving average (half-life mmrHalfLife days) of their daily gap to the roster's median,
// carried across seasons. It only weights the duels' stakes.
const nextMmr = (mmr, gap, rules) => mmr + (1 - 2 ** (-1 / rules.mmrHalfLife)) * (gap - mmr);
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

// Each game day is a set of duels: every player against every teammate on that day's roster. players: [{ id, events,
// active = true, from, until }] the whole roster, each with their scored events across seasons ({ at, points, kind?,
// ...anything }; `at` is the instant the event counts at, a Date, a timestamp or an ISO string; any order). points are
// hidden: an input only, the same for every kind of work.
// A game day runs from one company-time cutoff to the next, named by the date it closes on, weekends included. An event
// counts toward the game day of its `at`: the ledger hands in the moment a verdict was decided when it came after its
// own day had closed (view.js), so a closed day never changes.
// The roster on a day (players on zero included): everyone who scored that day, every active player between `from` and
// `until` (the admin's "plays from / until" dates; open-ended when missing), and a former player (active: false) from
// `from` (else their first event) to `until` (else their last event). Dates keep a player who joins or leaves from
// rewriting days already played. An away player (PTO) is off the roster's duels that day.
// A player's value v is the mean of their duels (see duel) against the points of the moment, with the MMR the day runs on
// (each player's, from the closes before it). On each of a player's work events LP moves by v now − v at their previous
// event today, so other players' events never move it. That move is split in two lines: a teammates' progress line (kind
// TEAMMATES) for v just before the event − v at the previous one (what teammates' events since did to the duels; only when
// it moved more than a trace), then the event's own line, v after − v before (never negative for an event with positive
// points). At the cutoff one close line moves the day to v final. LP starts each season at 0 and never goes below 0, so
// near 0 a line can move less than that: the two lines together move exactly what one combined line would. When teammates'
// progress alone would take the player below 0, the event's line is listed first (what the event added) and the teammates'
// line after it (after: true), so work done at the floor never shows as 0.
// Attendance rows are flat LP deductions, never points. A raid win pays at the close of its day.
// Promotion is immediate; you drop a rank only once more than demotionBuffer LP below its floor.
// Options:
//   seasonOf    (day) => season number, or null for a day outside every season (nothing happens on it)
//   raidDays    the days a raid win pays on (one entry per win), at the day's close
//   from        the first day to score (default: the day of the first event)
//   now         the instant to score up to: later events are ignored, and the open day has no close line yet
//   launch      the first day of 1.0 (a day). Before it the duels are not weighted by MMR (k = 0) and the old level is kept
//               instead of an MMR; on it every player's MMR starts from that level rescaled to gap units (their level minus
//               the roster's median level, players without one at 0), LP carries on as it was, and a placement opens for
//               everyone. Without it MMR runs from the first day, each player starting at 0.
//   away        (player, day) => true when the player is not playing that day (a PTO day): no duels, no LP change, and
//               not in the median
// Returns { [id]: { days, events } }.
//   days: one row per game day from `from` to the day `now` falls in, oldest first:
//     { day, season, points, median, n, gain, drift, close, penalty, raid, delta, lp, band, atRisk, change, placing, open, away, mmr }
//     points: the day's points (a take-back lowers it, never below 0). median: the roster's median at the close, or now
//     (what MMR moves on). Both are hidden: never put them in a player-facing payload. n: work events. gain: LP from the
//     player's own event lines. drift: LP from the teammates' progress lines. close: LP from the close line (0 until the
//     cutoff). penalty: LP deducted for attendance (<= 0). raid: a raid win paid at the close. delta: gain + drift + close +
//     penalty, the day's net LP change (raid not included). lp: LP at the
//     day's close, or at `now` for the open day. change: 'up' | 'down' | null, a rank change that day. placing: a
//     placement day, normal play with the duels unweighted (k = 0): before the player's first work event, or one of their
//     first `placement` days counted from it (never again), and from launch on one of the first `placement` days of the
//     season (counted from its first day scored) or of 1.0 (from launch). mmr: the hidden MMR the day ran on, from before
//     its close (null before launch or before the player's first match). MMR moves at each close the player played (not
//     on an away day), carries across seasons, and keeps moving while placing.
//   events: every event that counted, in time order: { ...event, at (ISO), day, season, gain, lp }. gain is the LP the
//     event line moved (0 for a 0-point row); lp: LP right after it. A teammates' progress line comes right before the
//     event it precedes, at the same instant: { kind: TEAMMATES, title: TEAMMATES_TITLE, ref (the event's), at, day,
//     season, gain, lp } (no points); at the 0 floor it comes right after the event instead, with after: true.
// The kind and title of a teammates' progress line, and the smallest move that gets one (smaller ones stay in the event line).
export const TEAMMATES = 'teammates';
export const TEAMMATES_TITLE = "Teammates' progress";
const DRIFT_EPSILON = 1e-9;

export function scoreRoster(players, { seasonOf = () => 1, raidDays = [], from, now = new Date(), rules = RULES, launch, away = () => false } = {}) {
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

  for (const day of daysBetween(first, dayOf(nowMs))) {
    const season = seasonOf(day);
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
      day_.set(s, { gain: 0, drift: 0, close: 0, penalty: 0, n: 0, placing, mmr: s.mmr });
    }
    const medianNow = () => median([...playing].map((s) => today.get(s)));
    // The player's value now: the mean of their duels with every teammate playing today, at the points of the moment and
    // the MMR the day opened on (unweighted while placing or before launch).
    const value = (s) => {
      const { placing, mmr } = day_.get(s);
      const k = launched && !placing ? rules.duelK : 0, mine = today.get(s);
      let total = 0, n = 0;
      for (const o of playing) {
        if (o === s) continue;
        n += 1;
        total += duel(mine - today.get(o), { delta: ((day_.get(o).mmr ?? 0) - (mmr ?? 0)) / rules.mmrScale, k }, rules);
      }
      return n ? total / n : 0;
    };
    // A line moves LP by its change, never below 0, and returns what it actually moved.
    const move = (s, change) => {
      if (!change) return 0;
      const moved = Math.max(-s.lp, change) || 0; // no -0 at the floor
      s.lp += moved;
      return moved;
    };
    const events = (byDay.get(day) ?? []).sort((a, b) => a.t - b.t || a.s.index - b.s.index || a.i - b.i);
    for (const { s, e, t } of events) {
      if (!playing.has(s)) continue;
      const row = day_.get(s), points = Number(e.points) || 0;
      let gain = 0;
      if (e.kind === 'attendance') {
        // Attendance rows are LP deductions, never work points.
        gain = -Math.min(s.lp, Math.max(0, -points)) || 0;
        s.lp += gain; row.penalty += gain;
      } else if (points !== 0) {
        // One combined move, as before, split into teammates' progress (before) and the event's own change (after − before).
        const before = value(s);
        today.set(s, Math.max(0, today.get(s) + points));
        const v = value(s), from = s.lp, total = move(s, v - last.get(s));
        const pending = before - last.get(s), own = v - before;
        const teammates = (drift, lp, after) => {
          s.scored.push({ kind: TEAMMATES, title: TEAMMATES_TITLE, ref: e.ref ?? null, at: new Date(t).toISOString(), day, season, gain: drift, lp, ...(after ? { after: true } : {}) });
          row.drift += drift;
        };
        if (Math.abs(pending) <= DRIFT_EPSILON) gain = total;
        else if (own > 0 && from + pending < 0) {
          // Teammates' progress would take the player below 0, so listed first it would take everything and leave the
          // work at 0. The event's line goes first instead, with what the event added, and the teammates' line after it
          // (same instant, after: true) takes the rest: the same total, never below 0, and work at the floor is never 0.
          gain = own;
          row.gain += gain; row.n += 1;
          last.set(s, v);
          s.scored.push({ ...e, at: new Date(t).toISOString(), day, season, gain, lp: from + own });
          if (Math.abs(total - own) > DRIFT_EPSILON) teammates(total - own, s.lp, true);
          continue;
        } else {
          const drift = Math.max(-from, pending) || 0;
          if (Math.abs(drift) > DRIFT_EPSILON) teammates(drift, from + drift, false);
          gain = total - drift;
        }
        last.set(s, v);
        row.gain += gain; row.n += 1;
      }
      s.scored.push({ ...e, at: new Date(t).toISOString(), day, season, gain, lp: s.lp });
    }
    const finalMedian = medianNow();
    for (const s of state) {
      const row = day_.get(s);
      if (closed && playing.has(s)) row.close = move(s, value(s) - last.get(s));
      if (closed && launched && playing.has(s)) s.mmr = nextMmr(s.mmr, today.get(s) - finalMedian, rules);
      if (closed && !launched && s.firstWorkDay != null && day >= s.firstWorkDay) nextLevel(s.legacy, today.get(s), rules);
      s.lp += raid;
      const raw = bandIndex(s.lp, rules), before = s.band;
      s.band = raw >= s.band ? raw : Math.min(s.band, bandIndex(s.lp + rules.demotionBuffer, rules));
      s.rows.push({
        day, season, points: today.get(s), median: finalMedian, n: row.n, gain: row.gain, drift: row.drift, close: row.close, penalty: row.penalty, raid,
        delta: row.gain + row.drift + row.close + row.penalty, lp: s.lp, band: s.band, atRisk: s.band > raw,
        change: s.band > before ? 'up' : s.band < before ? 'down' : null, placing: row.placing, open: !closed, away: rostered(s, day) && !playing.has(s), mmr: row.mmr,
      });
    }
  }
  return out;
}

// weeks: [{ week, score }] closed weeks, oldest first. days: that player's scoreRoster day rows.
// Each week gets its points, the LP it closed on, and what LP did over it: gain (the event lines), drift (the teammates'
// progress lines), close (the close lines),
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
      gain: sum(own.map((d) => d.gain)), drift: sum(own.map((d) => d.drift ?? 0)), close: sum(own.map((d) => d.close ?? 0)), penalty: sum(own.map((d) => d.penalty ?? 0)), delta: sum(own.map((d) => d.delta)), raid: sum(own.map((d) => d.raid)),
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
