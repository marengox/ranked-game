// Hand-built boards for the rewards tests: just the parts of the GET /play/api/board payload the game reads,
// shaped like server/src/engine/view.js readBoard (publicPlayer days and weeks, raids.js months). Not a test file.
import { readFileSync } from 'node:fs';

export const RANKS = ['Wood', 'Iron', 'Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Challenger'];
export const BANDS = [45, 70, 90, 110, 140, 165, 195];
// An LP safely inside each band (index = band: 0 Wood .. 7 the top band).
export const MID = [20, 55, 80, 100, 125, 150, 180, 220];
export const SEASON_1 = ['2026-10-16', '2026-10-23', '2026-10-30', '2026-11-06', '2026-11-13', '2026-11-20', '2026-11-27', '2026-12-04', '2026-12-11', '2026-12-18', '2026-12-25'];
export const SEASON_2 = ['2027-01-01', '2027-01-08', '2027-01-15', '2027-01-22', '2027-01-29', '2027-02-05'];
export const NAMES = { ben: 'Ben', cleo: 'Cleo', ada: 'Ada' };

export const demoFixture = () => JSON.parse(readFileSync(new URL('./demo-board.json', import.meta.url), 'utf8'));

export function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) { Object.freeze(value); Object.values(value).forEach(deepFreeze); }
  return value;
}

const DAY = 86_400_000;
export const addDays = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const bandOf = (lp) => { const i = BANDS.findIndex((u) => lp < u); return i < 0 ? BANDS.length : i; };

// One player's closed weeks and their days. spec: one entry per week, in week order: a bare number is the week's points
// (LP stays at 0, Wood); { score, gain, lp, days, band } sets the LP its seven days close on (or `days`: seven LPs).
// gain is the LP the week's events paid (the weekly set piece goes to the most); it defaults to the score.
export function rows(weeks, spec, { season = 1 } = {}) {
  const days = [], out = [];
  spec.forEach((raw, i) => {
    const s = typeof raw === 'number' ? { score: raw } : raw;
    const week = weeks[i];
    const lps = s.days ?? Array(7).fill(s.lp ?? 0);
    lps.forEach((lp, k) => {
      days.push({ day: addDays(week, k - 6), season, gain: (s.gain ?? s.score ?? 0) / 7, slip: 0, delta: 0, raid: 0, lp, band: s.band ?? bandOf(lp), placing: false, open: false });
    });
    const close = days.at(-1);
    out.push({ week, season, label: i + 1, score: s.score ?? 0, gain: s.gain ?? s.score ?? 0, zero: !s.score, streak: 0, delta: 0, raid: 0, lp: close.lp, band: close.band });
  });
  return { days, weeks: out };
}

// board({ ben: [...], cleo: [...], ada: [...] }, { weeks, bosses, seasons, openWeek, ... })
export function board(spec, { weeks = SEASON_1, season = 1, bosses = [], seasons, openWeek, lastClosed, demo = false } = {}) {
  const players = Object.keys(spec).map((id) => ({ id, name: NAMES[id] ?? id, ...rows(weeks, spec[id], { season }) }));
  const closed = Math.max(...players.map((p) => p.weeks.length));
  const end = season === 1 ? '2026-12-31' : '2027-03-31';
  return {
    demo,
    season: { number: season, name: `Season ${season}`, start: weeks[0], end },
    openWeek: openWeek ?? weeks[closed], lastClosed: lastClosed ?? weeks[closed - 1] ?? null,
    rules: { ranks: RANKS, bands: BANDS, raid: 110 },
    players, bosses,
    seasons: seasons ?? [{ number: season, name: `Season ${season}`, start: weeks[0], end, live: true, players: [] }],
  };
}

// A month's raid goals as server/src/engine/raids.js monthGoals returns them.
export const goal = (text, extra = {}) => ({ goal: text, status: 'open', metric: null, target: null, direction: null, value: null, reason: null, judged: true, hitWeek: null, state: 'live', ...extra });
export const won = (text, hitWeek) => goal(text, { state: 'beaten', hitWeek });
// A month entry as seasonRaids returns it. state: 'live' (the current month), 'done' (over), 'upcoming', 'none'.
export const month = (iso, goals, state = 'done') => ({ month: iso, state: goals.length || state !== 'done' ? state : 'none', goals, beaten: goals.filter((g) => g.state === 'beaten').length, total: goals.length, daysLeft: null });
