// Pure scoring (Pure Points Race): the roster's scored events in, every player's LP and ranks out. No I/O here.
// Every scored piece of work adds its points directly to LP (1 point = 1 LP). No duels, no MMR, no placement, no
// day-close adjustments. Attendance rows deduct flat LP; raid wins add raid LP at the day's close. LP starts each
// season at 0 and never goes below 0.
import { RULES } from './rules.js';
import { closeInstant, dayOf, daysBetween } from './weeks.js';

// The rank band an LP value sits in: 0 is Wood, bands.length is the top band (Challenger if #1).
export function bandIndex(lp, rules = RULES) {
  const index = rules.bands.findIndex((upper) => lp < upper);
  return index >= 0 ? index : rules.bands.length;
}

const sum = (list) => list.reduce((a, b) => a + b, 0);

// Kept exported for backwards-compatibility with any callers reading historical event kinds.
export const TEAMMATES = 'teammates';
export const TEAMMATES_TITLE = "Teammates' progress";

// Score a roster of players across seasons.
// players: [{ id, events, active = true, from, until }]
//   events: [{ at, points, kind?, ...anything }]
// Options:
//   seasonOf    (day) => season number, or null for a day outside every season (nothing happens on it)
//   raidDays    the days a raid win pays on (one entry per win), at the day's close
//   from        the first day to score (default: the day of the first event)
//   now         the instant to score up to: later events are ignored, and the open day is marked open
//   away        (player, day) => true when the player is on PTO that day (no LP moves, marked away: true)
// Returns { [id]: { days, events } }.
export function scoreRoster(players, { seasonOf = () => 1, raidDays = [], from, now = new Date(), rules = RULES, away = () => false } = {}) {
  const nowMs = new Date(now).getTime();
  const state = players.map((p, index) => {
    const counted = (p.events ?? []).map((e, i) => ({ e, i, t: new Date(e.at).getTime() }))
      .filter(({ t }) => Number.isFinite(t) && t <= nowMs)
      .sort((a, b) => a.t - b.t || a.i - b.i);
    const days = counted.map(({ t }) => dayOf(t));
    const active = p.active !== false;
    return {
      id: p.id, index, counted, days: new Set(days),
      firstDay: days[0] ?? null,
      joined: p.from ?? (active ? null : days[0] ?? '9999-12-31'),
      left: p.until ?? (active ? null : days.at(-1) ?? ''),
      season: null, lp: 0, band: 0, rows: [], scored: [],
    };
  });
  const firstDays = state.map((s) => s.firstDay).filter(Boolean).sort();
  const first = from ?? firstDays[0];
  const out = Object.fromEntries(state.map((s) => [s.id, { days: s.rows, events: s.scored }]));
  if (!first) return out;

  const byDay = new Map();
  for (const s of state) {
    for (const x of s.counted) {
      const day = dayOf(x.t);
      if (!byDay.has(day)) byDay.set(day, []);
      byDay.get(day).push({ s, ...x });
    }
  }
  const rostered = (s, day) => s.days.has(day) || ((s.joined == null || s.joined <= day) && (s.left == null || day <= s.left));
  const move = (s, change) => {
    if (!change) return 0;
    const moved = Math.max(-s.lp, change) || 0;
    s.lp += moved;
    return moved;
  };

  for (const day of daysBetween(first, dayOf(nowMs))) {
    const season = seasonOf(day);
    if (season == null) continue;
    const end = closeInstant(day).getTime(), closed = nowMs >= end;
    const raid = closed ? raidDays.filter((d) => d === day).length * rules.raid : 0;
    const playing = new Set(state.filter((s) => rostered(s, day) && !away(s.id, day)));
    const day_ = new Map();

    for (const s of state) {
      if (s.season !== season) { s.season = season; s.lp = 0; s.band = 0; }
      day_.set(s, { points: 0, gain: 0, penalty: 0, n: 0 });
    }

    const events = (byDay.get(day) ?? []).sort((a, b) => a.t - b.t || a.s.index - b.s.index || a.i - b.i);
    for (const { s, e, t } of events) {
      if (!playing.has(s)) continue;
      const row = day_.get(s), points = Number(e.points) || 0;
      let gain = 0;
      if (e.kind === 'attendance-refund') {
        // Restore the actual loss after the LP floor, without carrying LP across seasons.
        const original = s.scored.find((x) => x.kind === 'attendance' && x.ref === e.ref && x.season === season);
        gain = -(original?.gain ?? 0) || 0;
        s.lp += gain;
        row.penalty += gain;
      } else if (e.kind === 'attendance') {
        gain = -Math.min(s.lp, Math.max(0, -points)) || 0;
        s.lp += gain;
        row.penalty += gain;
      } else if (points !== 0) {
        row.points = Math.max(0, row.points + points);
        gain = move(s, points);
        row.gain += gain;
        row.n += 1;
      }
      s.scored.push({ ...e, at: new Date(t).toISOString(), day, season, gain, lp: s.lp });
    }

    for (const s of state) {
      const row = day_.get(s);
      s.lp += raid;
      const raw = bandIndex(s.lp, rules), before = s.band;
      s.band = raw >= s.band ? raw : Math.min(s.band, bandIndex(s.lp + rules.demotionBuffer, rules));
      s.rows.push({
        day, season, points: row.points, n: row.n,
        gain: row.gain, drift: 0, close: 0, penalty: row.penalty, raid,
        delta: row.gain + row.penalty, lp: s.lp, band: s.band, atRisk: s.band > raw,
        change: s.band > before ? 'up' : s.band < before ? 'down' : null,
        placing: false, open: !closed, away: rostered(s, day) && !playing.has(s),
      });
    }
  }
  return out;
}

// weeks: [{ week, score }] closed weeks, oldest first. days: that player's scoreRoster day rows.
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
      gain: sum(own.map((d) => d.gain)), drift: 0, close: 0,
      penalty: sum(own.map((d) => d.penalty ?? 0)), delta: sum(own.map((d) => d.delta)), raid: sum(own.map((d) => d.raid)),
      lp: closing?.season === s ? closing.lp : 0, band: closing?.season === s ? closing.band : 0,
    });
  }
  return rows;
}

// Challenger (top band) is held only by #1.
export function rankIndex(band, isFirst, rules = RULES) {
  const top = rules.bands.length;
  return band >= top && !isFirst ? top - 1 : Math.min(band, top);
}

// One season's standings, best first.
export function standings(players, rules = RULES) {
  const sorted = players.map((p) => {
    const today = p.days?.at(-1) ?? null;
    const last = p.rows?.at(-1) ?? null;
    const rating = today ? today.lp : 0;
    const band = today ? today.band : 0;
    const best = p.rows?.length ? Math.max(...p.rows.map((r) => r.score)) : 0;
    return {
      ...p, rating, band, atRisk: Boolean(today?.atRisk),
      placing: false, today, last, best,
    };
  }).sort((a, b) => b.rating - a.rating || a.name.localeCompare(b.name));

  return sorted.map((p, i) => {
    const rank = rankIndex(p.band, i === 0, rules);
    return { ...p, place: i + 1, rank, rankName: rules.ranks[rank], next: nextRank(p.rating, rank, rules) };
  });
}

// The next rank above `rank` and the LP needed to reach it (0 when only first place is missing; null at Challenger).
export function nextRank(lp, rank, rules = RULES) {
  if (rank >= rules.bands.length) return null;
  const floor = rules.bands[rank];
  return { rank: rank + 1, rankName: rules.ranks[rank + 1], floor, gap: Math.max(0, Math.round((floor - lp) * 10) / 10) };
}
