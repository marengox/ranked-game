// Pure points race scoring (engine/scoring.js): direct 1:1 LP addition, floor at 0, attendance penalties, raids,
// PTO days, rank bands, demotion buffer, Challenger requiring #1, season resets, and retired duel/MMR rules.
import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreRoster, weekRows, bandIndex, rankIndex, standings, nextRank } from '../../src/engine/scoring.js';
import { DEFAULT_RULES, RULES, checkRules, setRules } from '../../src/engine/rules.js';
import { addDays, closeInstant, weekOfDay } from '../../src/engine/weeks.js';

const DAY = '2026-11-10';
const N = (n, start = '2026-10-10') => Array.from({ length: n }, (_, i) => addDays(start, i));
const at = (day, hours = 12) => new Date(closeInstant(addDays(day, -1)).getTime() + hours * 3_600_000).toISOString();
const END = (day) => new Date(closeInstant(day).getTime() + 60_000);
const MID = (day) => new Date(closeInstant(addDays(day, -1)).getTime() + 12 * 3_600_000);
const event = (day, hours, points, extra = {}) => ({ at: at(day, hours), points, ...extra });
const play = (byPlayer, opts = {}) => scoreRoster(Object.entries(byPlayer).map(([id, events]) => ({ id, events })), opts);

test('the rules: pure points race with retired duel, MMR and placement keys dropped on load', () => {
  assert.deepEqual([RULES.raid, RULES.demotionBuffer, RULES.target], [100, 75, 100]);
  assert.deepEqual(RULES.bands, [400, 800, 1200, 1600, 2000, 2400, 2800]);
  assert.deepEqual(RULES.sizes, { none: 0, S: 2, M: 4, L: 8 });
  assert.deepEqual(RULES.outreach, { outreach: 1, reply: 4, meeting: 8, qualified: 10, deal: 50 });
  assert.deepEqual(RULES.attendance, { graceMinutes: 3, late: 25, absent: 50 });
  for (const gone of ['scale', 'par', 'duelK', 'duelLossWeight', 'mmrScale', 'mmrHalfLife', 'placement', 'mmrWeight', 'margin']) {
    assert.ok(!(gone in RULES), gone);
  }
  const before = RULES;
  setRules({ ...DEFAULT_RULES, scale: 180, par: 60, duelK: 0.5, duelLossWeight: 0.5, mmrScale: 60, mmrHalfLife: 28, placement: 14 });
  for (const gone of ['scale', 'par', 'duelK', 'duelLossWeight', 'mmrScale', 'mmrHalfLife', 'placement']) {
    assert.ok(!(gone in RULES), gone);
  }
  setRules(before);
  assert.equal(checkRules(DEFAULT_RULES), null);
  assert.match(checkRules({ ...DEFAULT_RULES, raid: -1 }), /raid/);
  assert.match(checkRules({ ...DEFAULT_RULES, bands: [400, 300] }), /increasing/);
});

test('every work event adds its exact points straight to LP, independent of teammates', () => {
  const { ada, ben, cleo } = play({
    ada: [event(DAY, 3, 8), event(DAY, 6, 4)],
    ben: [event(DAY, 4, 8), event(DAY, 5, 4)],
    cleo: [],
  }, { now: END(DAY) });
  // Equal work on the same day pays both players in full (no zero-sum cancellation!)
  assert.equal(ada.days[0].lp, 12);
  assert.equal(ben.days[0].lp, 12);
  assert.equal(cleo.days[0].lp, 0);
  assert.deepEqual(ada.events.map((e) => [e.gain, e.lp]), [[8, 8], [4, 12]]);
  assert.equal(ada.days[0].drift, 0);
  assert.equal(ada.days[0].close, 0);
  assert.equal(ada.days[0].placing, false);
});

test('reverts and attendance penalties deduct LP but never take LP below 0', () => {
  const { ada } = play({
    ada: [
      event(DAY, 2, 10),
      event(DAY, 4, -25, { kind: 'attendance' }),
      event(DAY, 6, 8),
      event(DAY, 8, -20), // revert larger than current LP
    ],
  }, { now: END(DAY) });
  assert.deepEqual(ada.events.map((e) => [e.gain, e.lp]), [[10, 10], [-10, 0], [8, 8], [-8, 0]]);
  assert.equal(ada.days[0].penalty, -10);
  assert.equal(ada.days[0].lp, 0);
});

test('an open day has open: true and only counts events up to now; raid pays at close', () => {
  const open = play({ ada: [event(DAY, 3, 8), event(DAY, 15, 4)] }, { now: MID(DAY), raidDays: [DAY] });
  assert.equal(open.ada.days[0].open, true);
  assert.equal(open.ada.days[0].lp, 8);
  assert.equal(open.ada.days[0].raid, 0);
  const closed = play({ ada: [event(DAY, 3, 8), event(DAY, 15, 4)] }, { now: END(DAY), raidDays: [DAY] });
  assert.equal(closed.ada.days[0].open, false);
  assert.equal(closed.ada.days[0].raid, 100);
  assert.equal(closed.ada.days[0].lp, 112);
});

test('an away day (PTO) skips LP movement and sets away: true', () => {
  const d1 = DAY, d2 = addDays(DAY, 1);
  const { ada, ben } = play({
    ada: [event(d1, 4, 20), event(d2, 4, 10)],
    ben: [event(d1, 4, 5)],
  }, { now: END(d2), away: (id, d) => id === 'ada' && d === d2 });
  assert.equal(ada.days[1].away, true);
  assert.equal(ada.days[1].lp, 20);
  assert.equal(ada.days[1].delta, 0);
  assert.equal(ben.days[1].away, false);
  assert.equal(ben.days[1].lp, 5);
});

test('new seasons reset LP and rank band to 0', () => {
  const days = N(3, DAY);
  const { ada } = play({
    ada: [event(days[0], 4, 500), event(days[2], 4, 10)],
  }, { now: END(days[2]), seasonOf: (d) => (d < days[2] ? 1 : 2) });
  assert.equal(ada.days[0].lp, 500);
  assert.equal(ada.days[0].band, 1);
  assert.equal(ada.days[2].lp, 10);
  assert.equal(ada.days[2].band, 0);
});

test('demotion buffer protects a rank until more than demotionBuffer LP below its floor', () => {
  const d1 = DAY, d2 = addDays(DAY, 1), d3 = addDays(DAY, 2);
  const { ada } = play({
    ada: [
      event(d1, 4, 410), // promotes to Iron (floor 400)
      event(d2, 4, -50, { kind: 'attendance' }), // 360 LP: within 75 buffer -> stays Iron, atRisk: true
      event(d3, 4, -50, { kind: 'attendance' }), // 310 LP: >75 below 400 -> demotes to Wood
    ],
  }, { now: END(d3) });
  assert.deepEqual(ada.days.slice(0, 3).map((d) => [d.lp, d.band, d.atRisk, d.change]), [
    [410, 1, false, 'up'],
    [360, 1, true, null],
    [310, 0, false, 'down'],
  ]);
});

test('weekRows sums each closed week\'s gain, penalty, delta and raid', () => {
  const days = N(14, '2026-11-07');
  const { ada } = play({ ada: [event('2026-11-09', 4, 20), event('2026-11-10', 4, 10), event('2026-11-16', 4, 50)] }, { from: days[0], now: END(days.at(-1)) });
  const weeks = weekRows([{ week: '2026-11-13', score: 30 }, { week: '2026-11-20', score: 50 }], ada.days, { weekOfDay });
  assert.equal(weeks[0].gain, 30);
  assert.equal(weeks[0].lp, 30);
  assert.equal(weeks[1].gain, 50);
  assert.equal(weeks[1].lp, 80);
});

test('bands map LP to ranks, and Challenger requires first place', () => {
  const name = (lp, first) => RULES.ranks[rankIndex(bandIndex(lp), first)];
  assert.equal(name(0, false), 'Wood');
  assert.equal(name(399.9, false), 'Wood');
  assert.equal(name(400, false), 'Iron');
  assert.equal(name(800, false), 'Bronze');
  assert.equal(name(1250, false), 'Silver');
  assert.equal(name(1650, false), 'Gold');
  assert.equal(name(2100, false), 'Platinum');
  assert.equal(name(2799.9, true), 'Diamond');
  assert.equal(name(2800, true), 'Challenger');
  assert.equal(name(2800, false), 'Diamond');
});

test('place goes by LP; placing is always false', () => {
  const day = (lp) => ({ lp, band: bandIndex(lp), atRisk: false, placing: false });
  const result = standings([{ name: 'A', days: [day(1200)] }, { name: 'B', days: [day(1300)] }, { name: 'C', days: [day(2900)] }, { name: 'D', days: [] }]);
  assert.deepEqual(result.map((p) => p.name), ['C', 'B', 'A', 'D']);
  assert.equal(result[0].rankName, 'Challenger');
  assert.equal(result[3].rating, 0);
  assert.equal(result[3].rankName, 'Wood');
  assert.ok(result.every((p) => p.placing === false));
});

test('the next rank: the LP gap', () => {
  assert.deepEqual(nextRank(1920, 4), { rank: 5, rankName: 'Platinum', floor: 2000, gap: 80 });
  assert.deepEqual(nextRank(200, 0), { rank: 1, rankName: 'Iron', floor: 400, gap: 200 });
  assert.equal(nextRank(2900, 6).gap, 0);
  assert.equal(nextRank(2900, 7), null);
});
