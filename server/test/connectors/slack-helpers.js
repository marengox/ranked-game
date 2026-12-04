// Hand-built boards (the shapes of docs/ranked-game-backend.md "Model F") and a fake Slack poster for the feed's tests.
import { RULES } from '../../src/engine/rules.js';

export const RULES_VIEW = { ranks: [...RULES.ranks], bands: [...RULES.bands], raid: RULES.raid };
export const dayRow = (day, extra = {}) => ({ day, season: 1, lp: 0, band: 0, gain: 0, close: 0, delta: 0, raid: 0, placing: false, open: false, ...extra });
// The sentinels below must never reach a message: points are hidden.
export const POINTS = { score: 7777.5, openScore: 4242.25 };

export function player(id, { name = id[0].toUpperCase() + id.slice(1), place = 1, band = 0, rankName = RULES.ranks[band], rating = 0, events = [], days = [], rank } = {}) {
  return {
    id, name, lane: id === 'ada' ? 'outreach' : 'engineering', rank: rank ?? band, rankName, place, rating, events, days,
    weeks: [{ week: '2026-11-13', score: POINTS.score, gain: 1, delta: 1, raid: 0, lp: rating, band }], openScore: POINTS.openScore, today: days.at(-1) ?? null,
  };
}
export const event = (ref, lp, extra = {}) => ({ at: '2026-11-18T17:00:00.000Z', kind: 'pr', ref, title: `Title of ${ref}`, size: 'M', lp, ...extra });

export function board({ openDay = '2026-11-18', season = { number: 1, name: 'Season 1', start: '2026-10-16', end: '2026-12-31' }, players, bosses = [], raid = null, seasons = null } = {}) {
  const list = players ?? [
    player('cleo', { place: 1, band: 4, rating: 112.4, events: [] }),
    player('ben', { place: 2, band: 3, rating: 80.1 }),
    player('ada', { place: 3, band: 1, rating: 50.2 }),
  ];
  return {
    demo: false, season: { ...season, weekNumber: 5, totalWeeks: 11 }, openWeek: '2026-11-20', openDay, rules: RULES_VIEW,
    players: list, bosses, raid, seasons: seasons ?? [{ number: season.number, name: season.name, start: season.start, end: season.end, live: true, players: [], winner: null, shame: null }],
  };
}

// A poster that remembers what it was asked and can be told to fail.
export function fakePoster({ fail = [] } = {}) {
  const sent = [];
  const script = [...fail];
  let n = 0;
  return {
    sent, dryRun: false,
    async post(message) {
      const next = script.shift();
      if (next) throw Object.assign(new Error(next.message ?? 'Slack error'), next);
      n += 1;
      sent.push(message);
      return { ts: `1700000000.${String(n).padStart(6, '0')}`, channel: 'C0TEST', dry: false };
    },
  };
}
export const NOW = new Date('2026-11-18T20:00:00Z');
