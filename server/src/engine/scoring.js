// Pure scoring (F + MMR): a player's scored events in, LP and ranks out. No I/O here. The rules are in rules.js and
// explained in the design notes.
import { RULES } from './rules.js';
import { addDays, closeInstant, dayOf, daysBetween } from './weeks.js';

// The rank band an LP value sits in: 0 is Wood, bands.length is the top band (Challenger if #1).
export function bandIndex(lp, rules = RULES) {
  const index = rules.bands.findIndex((upper) => lp < upper);
  return index >= 0 ? index : rules.bands.length;
}

const sum = (list) => list.reduce((a, b) => a + b, 0);
const clamp = (x, low, high) => Math.max(low, Math.min(high, x));

// The LP one event pays before form: its marginal share of the day's curve. before / after are the player's points in the
// game day before and after the event. Never negative while after >= before.
export const eventGain = (before, after, rules = RULES) => rules.scale * (Math.log(1 + after / rules.par) - Math.log(1 + before / rules.par));
// The background slip of a whole day, as a positive number of LP, at a hidden MMR.
export const slipPerDay = (mmr, rules = RULES) => rules.scale * Math.log(1 + rules.margin * mmr / rules.par);
// The LP a hidden MMR deserves (the rank target). Hidden: never shown to players.
export const rankTarget = (mmr, rules = RULES) => rules.targetScale * Math.log(1 + mmr / rules.par);
// How much a task's LP is multiplied: above 1 while LP is under the target, below 1 while above it. Hidden. During
// placement there is no MMR yet (null) and the form is 1.
export const formOf = (lp, mmr, rules = RULES) => (mmr == null ? 1 : clamp(1 + (rankTarget(mmr, rules) - lp) / rules.formSpan, rules.formMin, rules.formMax));
// One day of the MMR: an exponential moving average of the day's points with a half-life of mmrHalfLife days.
export const nextMmr = (mmr, points, rules = RULES) => mmr + (1 - Math.exp(-Math.LN2 / rules.mmrHalfLife)) * (points - mmr);

// events: [{ at, points, ...anything }] one player's scored events across seasons (a Date, a timestamp or an ISO string
// for `at`; any order). points is what the item is worth: hidden, an input only. Everyone is scored the same, whatever
// the kind of work. A game day runs from the week-close time to the same time the next day, named by the date it closes on, weekends
// included. An event counts toward the game day of its `at`.
// Options:
//   seasonOf  (day) => season number, or null for a day outside every season (its events do nothing)
//   raidDays  the days a raid win pays on (one entry per win), at the day's close
//   from      the first day to score (default: the day of the first event). Placement starts at the player's first
//             event, not here: the quiet days before it (someone who joins mid-season) have no slip and count for nothing
//   now       the instant to score up to: the open day's slip is prorated to it, and later events are ignored
// Returns { days, events }.
//   days: one row per game day from `from` to the day `now` falls in, per season, oldest first:
//     { day, season, points, n, gain, slip, penalty, raid, delta, lp, band, atRisk, change, placing, open, mmr }
//     penalty: LP deducted for attendance (<= 0), independent of work points and MMR.
//     points: the day's points (hidden; a take-back lowers it, never below 0). n: events. gain: LP from events (>= 0).
//     slip: LP lost to the background (<= 0; 0 while placing; the floor at 0 can shrink it). raid: a raid win paid at the
//     close. delta: gain + slip + penalty, the day's net LP change (raid not included). lp: LP at the day's close, or at `now` for the
//     open day. change: 'up' | 'down' | null, a rank change that day. placing: before the player's first event, or one of
//     their first `placement` days ever counted from it (never again, in any later season). mmr: the hidden MMR the day ran on (null while
//     placing); internal, for tests and the replay tool, never put it in a player-facing payload.
//   events: every event that counted, in time order: { ...event, at (ISO), day, season, gain, lp }. gain is 0 for a
//     take-back (a negative work-points row) and for 0 points; only attendance events directly subtract LP. lp: LP right after it.
// The hidden MMR is the mean of the first `placement` days, then an exponential moving average of the daily points
// (half-life mmrHalfLife days; quiet days are 0), carried across seasons and never reset. LP starts each season at 0 and
// never goes below 0. A task pays its marginal share of the day's curve times the form (target − LP, clamped); the slip
// runs through each day at the rate of the MMR. A raid win pays at the close of its day, so an open day does not show it
// yet. Promotion is immediate; you drop a rank only once more than demotionBuffer LP below its floor.
export function scoreEvents(events, { seasonOf = () => 1, raidDays = [], from, now = new Date(), rules = RULES } = {}) {
  const nowMs = new Date(now).getTime();
  const counted = events.map((e, i) => ({ e, i, t: new Date(e.at).getTime() })).filter(({ t }) => Number.isFinite(t) && t <= nowMs)
    .sort((a, b) => a.t - b.t || a.i - b.i);
  const firstEvent = counted.length ? dayOf(counted[0].t) : null;
  const firstWork = counted.find(({ e }) => e.kind !== 'attendance');
  const firstWorkDay = firstWork ? dayOf(firstWork.t) : null;
  const first = from ?? firstEvent;
  if (!first) return { days: [], events: [] };
  const byDay = new Map();
  for (const x of counted) { const day = dayOf(x.t); if (!byDay.has(day)) byDay.set(day, []); byDay.get(day).push(x); }
  const rows = [], scored = [];
  let season = null, lp = 0, band = 0, mmr = null, placed = [];
  for (const day of daysBetween(first, dayOf(nowMs))) {
    const s = seasonOf(day);
    if (s == null) continue;
    if (s !== season) { season = s; lp = 0; band = 0; }
    const start = closeInstant(addDays(day, -1)).getTime(), end = closeInstant(day).getTime(), limit = Math.min(end, nowMs);
    const placing = mmr == null;
    const dayMmr = mmr;
    const perMs = placing ? 0 : slipPerDay(dayMmr, rules) / (end - start);
    let t = start, today = 0, gain = 0, slip = 0, penalty = 0, n = 0;
    const drift = (to) => { const lost = Math.min(lp, perMs * (to - t)); lp -= lost; slip -= lost; t = to; };
    for (const { e, t: at } of byDay.get(day) ?? []) {
      drift(at);
      const points = Number(e.points) || 0;
      // Attendance rows are LP deductions, never work points or MMR input.
      if (e.kind === 'attendance') {
        const deduction = Math.min(lp, Math.max(0, -points));
        lp -= deduction; penalty -= deduction;
        scored.push({ ...e, at: new Date(at).toISOString(), day, season, gain: deduction ? -deduction : 0, lp });
        continue;
      }
      const after = Math.max(0, today + points);
      const g = points > 0 ? eventGain(today, after, rules) * formOf(lp, dayMmr, rules) : 0;
      today = after; lp += g; gain += g; n += 1;
      scored.push({ ...e, at: new Date(at).toISOString(), day, season, gain: g, lp });
    }
    drift(limit);
    const closed = nowMs >= end;
    const raid = closed ? raidDays.filter((d) => d === day).length * rules.raid : 0;
    lp += raid;
    const mmrInput = Number.isFinite(rules.mmrDailyCap) && rules.mmrDailyCap > 0 ? Math.min(today, rules.mmrDailyCap) : today;
    if (placing) {
      if (firstWorkDay && day >= firstWorkDay) placed.push(mmrInput);
      if (placed.length >= rules.placement) mmr = sum(placed) / placed.length;
    } else mmr = nextMmr(mmr, mmrInput, rules);
    const raw = bandIndex(lp, rules);
    const before = band;
    band = raw >= band ? raw : Math.min(band, bandIndex(lp + rules.demotionBuffer, rules));
    rows.push({ day, season: s, points: today, n, gain, slip, penalty, raid, delta: gain + slip + penalty, lp, band, atRisk: band > raw, change: band > before ? 'up' : band < before ? 'down' : null, placing, open: !closed, mmr: dayMmr });
  }
  return { days: rows, events: scored };
}

// weeks: [{ week, score }] closed weeks, oldest first. days: that player's scoreEvents day rows.
// Each week gets its points, the LP it closed on, and what LP did over it: gain (from events), delta (net: the sum of
// its days' net change) and raid. streak counts weeks in a row at the target or more, for the raid bosses.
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
      gain: sum(own.map((d) => d.gain)), penalty: sum(own.map((d) => d.penalty ?? 0)), delta: sum(own.map((d) => d.delta)), raid: sum(own.map((d) => d.raid)),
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
