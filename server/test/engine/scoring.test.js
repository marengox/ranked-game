import './helpers.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreEvents, weekRows, rankIndex, standings, bandIndex, nextRank, eventGain, slipPerDay, rankTarget, formOf, nextMmr } from '../../src/engine/scoring.js';
import { RULES } from '../../src/engine/rules.js';
import { addDays, closeInstant, weekOfDay } from '../../src/engine/weeks.js';

// A game day runs from 16:00 Pacific the day before to 16:00 Pacific on its date. hour: hours after the day opened (0 to 24).
const dayStart = (day) => closeInstant(addDays(day, -1)).getTime();
const at = (day, hour = 12) => new Date(dayStart(day) + hour * 3_600_000);
const event = (day, hour, points, extra = {}) => ({ at: at(day, hour), points, ...extra });
const END = (day) => closeInstant(day); // the moment a day closes
const round = (x, places = 2) => Math.round(x * 10 ** places) / 10 ** places;
const N = (n, from = '2026-11-02') => Array.from({ length: n }, (_, i) => addDays(from, i)); // n consecutive days from a Monday
// One event of this many points on each of these days.
const daily = (days, points) => days.map((day) => event(day, 12, points));
// One event of this many points on each day, scored up to the close of the last one.
const scoreDaily = (days, points, options = {}) => scoreEvents(daily(days, points), { now: END(days.at(-1)), ...options });

test('the rules: one par of 15 points a day for everyone, an MMR with daily spike cap and a form, no lanes', () => {
  assert.deepEqual([RULES.scale, RULES.margin, RULES.par, RULES.mmrHalfLife, RULES.mmrDailyCap, RULES.targetScale, RULES.formSpan, RULES.formMin, RULES.formMax, RULES.placement], [20, 0.85, 15, 14, 30, 160, 80, 0.5, 2, 14]);
  assert.ok(!('window' in RULES));
  assert.equal(typeof RULES.par, 'number');
});

test('an event pays its marginal share of the day: 20 × [ln(1 + after ÷ par) − ln(1 + before ÷ par)] (form 1 while placing)', () => {
  const { events, days } = scoreEvents([event('2026-11-10', 3, 8)], { now: END('2026-11-10') });
  assert.equal(round(events[0].gain), 8.55); // a first L PR: 20 × ln(1 + 8 ÷ 15)
  assert.equal(round(eventGain(0, 8)), 8.55);
  assert.equal(round(days[0].gain), 8.55);
  assert.equal(round(days[0].lp), 8.55);
  // any kind of work is worth the same on the one par: a deal is 50 points
  const deal = scoreEvents([event('2026-11-10', 3, 50, { kind: 'outreach' })], { now: END('2026-11-10') });
  assert.equal(round(deal.events[0].gain, 1), 29.3);
  const same = scoreEvents([event('2026-11-10', 3, 50, { kind: 'pr' })], { now: END('2026-11-10') });
  assert.equal(same.events[0].gain, deal.events[0].gain, 'a PR point and an outreach point are the same');
  // a lane option, if a caller still passes one, changes nothing
  assert.deepEqual(scoreEvents([event('2026-11-10', 3, 50)], { lane: 'outreach', now: END('2026-11-10') }), scoreEvents([event('2026-11-10', 3, 50)], { lane: 'engineering', now: END('2026-11-10') }));
});

test('gains inside a day diminish, and are always positive', () => {
  const { events } = scoreEvents([event('2026-11-10', 1, 8), event('2026-11-10', 2, 8), event('2026-11-10', 3, 8), event('2026-11-10', 4, 1)], { now: END('2026-11-10') });
  const gains = events.map((e) => e.gain);
  assert.deepEqual(gains.slice(0, 2).map((g) => round(g, 1)), [8.5, 6]); // a first L PR +8.5, a second +6.0
  assert.ok(gains[0] > gains[1] && gains[1] > gains[2]);
  assert.ok(gains.every((g) => g > 0));
  // the same points in one go or in pieces pay the same total (the curve is on the day's points)
  const once = scoreEvents([event('2026-11-10', 1, 25)], { now: END('2026-11-10') });
  assert.equal(round(once.days[0].gain), round(gains.reduce((a, b) => a + b, 0)));
  // a new day starts the curve again
  const next = scoreEvents([event('2026-11-10', 1, 8), event('2026-11-11', 1, 8)], { now: END('2026-11-11') });
  assert.equal(round(next.events[1].gain), 8.55);
});

test('no event ever lowers LP: a take-back or a 0-point item pays 0, and the day starts over from what is left', () => {
  const { events, days } = scoreEvents([event('2026-11-10', 1, 8), event('2026-11-10', 2, -8), event('2026-11-10', 3, 0), event('2026-11-10', 4, 3), event('2026-11-10', 5, -50)], { now: END('2026-11-10') });
  assert.deepEqual(events.map((e) => round(e.gain)), [8.55, 0, 0, 3.65, 0]); // the 3-point PR is the day's first again after the revert: 20 × ln(1 + 3 ÷ 15)
  assert.ok(events.every((e, i) => e.gain >= 0 && (i === 0 || e.lp >= events[i - 1].lp)));
  assert.equal(days[0].points, 0); // never below 0
});

test('placement: a new player\'s first 14 days have no slip and form 1, then the MMR is the mean of those days', () => {
  const points = [30, 10, 0, 20, 25, 20, 20, 20, 20, 20, 20, 20, 20, 20];
  const days = N(15);
  const events = points.map((p, i) => event(days[i], 12, p)).filter((e) => e.points > 0);
  const { days: rows } = scoreEvents([...events, event(days[14], 12, 20)], { now: END(days[14]) });
  assert.equal(rows.length, 15);
  assert.ok(rows.slice(0, 14).every((r) => r.placing && r.slip === 0 && r.mmr === null));
  const mean = points.reduce((a, b) => a + b, 0) / 14;
  assert.equal(round(rows[14].mmr, 6), round(mean, 6), 'the MMR a player starts on is the mean of the first 14 days, quiet days as 0');
  assert.equal(rows[14].placing, false);
  assert.ok(rows[14].slip < 0);
  assert.equal(round(rows[14].slip, 6), round(-slipPerDay(mean), 6));
  // while placing every task pays its plain marginal share
  assert.equal(round(rows[3].gain, 6), round(eventGain(0, 20), 6));
});

test('placement starts at a player\'s first event: someone who joins mid-season places from then, not from the season start', () => {
  const days = N(30);
  // scored from the season's first day (as the board does), with a first event only on day 10
  const { days: rows } = scoreEvents(daily(days.slice(10), 22), { from: days[0], now: END(days.at(-1)) });
  assert.equal(rows.length, 30);
  assert.ok(rows.slice(0, 10).every((r) => r.placing && r.slip === 0 && r.n === 0), 'the quiet days before the first event: placing, no slip');
  assert.ok(rows.slice(10, 24).every((r) => r.placing && r.slip === 0), 'then 14 placement days from the first event');
  assert.equal(rows[24].placing, false);
  assert.equal(round(rows[24].mmr, 6), 22, 'the MMR is the mean of the 14 days from the first event, not diluted by the quiet days before');
  assert.ok(rows[24].slip < 0);
});

test('a steady slip once placement is over: 20 × ln(1 + 0.85 × MMR ÷ par) a day, at the MMR; daily MMR input caps spikes', () => {
  const { days: rows } = scoreDaily(N(20), 15);
  assert.ok(rows.slice(0, 14).every((r) => r.placing && r.slip === 0));
  assert.ok(rows.slice(14).every((r) => !r.placing && r.slip < 0));
  assert.equal(round(rows[13].lp), round(14 * eventGain(0, 15)));
  assert.equal(round(slipPerDay(15), 2), 12.3); // 20 × ln(1.85)
  assert.equal(round(rows[14].slip, 2), -12.3);
  assert.equal(rows[14].mmr, 15, 'a player at exactly 15 a day sits on an MMR of 15');
  assert.equal(round(rankTarget(15), 1), 110.9); // 160 × ln 2
  const spiked = scoreDaily(N(15), 50).days;
  assert.equal(spiked[14].mmr, 30, 'a 50-point deal spike pays full LP on the day but caps daily MMR input at 30');
});

test('the form: 1 + (target − LP) ÷ 80, clamped to 0.5 – 2, and it multiplies what a task pays', () => {
  const mmr = 22; // target 110.9
  assert.equal(formOf(0, null), 1, 'no MMR yet: form 1');
  assert.equal(formOf(0, mmr), 2, 'far under the target: capped at 2');
  assert.equal(round(formOf(rankTarget(mmr), mmr), 6), 1);
  assert.equal(round(formOf(rankTarget(mmr) - 40, mmr), 6), 1.5);
  assert.equal(round(formOf(rankTarget(mmr) - 20, mmr), 6), 1.25);
  assert.equal(round(formOf(rankTarget(mmr) + 20, mmr), 6), 0.75);
  assert.equal(round(formOf(rankTarget(mmr) + 40, mmr), 6), 0.5);
  assert.equal(formOf(500, mmr), 0.5, 'far over the target: floored at 0.5');
  // in the scorer: a quick placement, then a season start at LP 0 with a high MMR, pays 2 × the plain share
  const rules = { ...RULES, placement: 1 };
  const seasonOf = (day) => (day < '2026-11-03' ? 1 : 2);
  const high = scoreEvents([event('2026-11-02', 12, 100), event('2026-11-03', 12, 8)], { rules, seasonOf, now: END('2026-11-03') });
  assert.equal(high.events[1].lp, high.events[1].gain, 'LP starts the season at 0');
  assert.equal(round(high.events[1].gain, 6), round(2 * eventGain(0, 8), 6));
  // and an MMR far under a big LP pays half
  const low = scoreEvents([event('2026-11-02', 12, 1), event('2026-11-03', 12, 8)], { rules, raidDays: ['2026-11-02'], now: END('2026-11-03') });
  assert.equal(round(low.events[1].gain, 6), round(0.5 * eventGain(0, 8), 6));
});

test('the MMR starts on the placement mean, then follows the days: an EMA with a 14-day half-life, quiet days as 0', () => {
  const k = 1 - Math.exp(-Math.LN2 / 14);
  assert.equal(round(nextMmr(20, 20)), 20);
  assert.equal(round(nextMmr(20, 0), 6), round(20 * (1 - k), 6));
  let m = 20;
  for (let i = 0; i < 14; i++) m = nextMmr(m, 0);
  assert.equal(round(m, 6), 10, '14 quiet days halve it');
  // through the scorer: 14 placement days of 20, then 14 quiet days
  const { days } = scoreEvents(daily(N(14), 20), { now: END(addDays('2026-11-02', 14 + 14)) });
  assert.equal(days[14].mmr, 20);
  assert.equal(round(days[14 + 14].mmr, 4), 10, 'inactivity decays the MMR');
  assert.ok(days.slice(14).every((r, i, all) => i === 0 || r.mmr < all[i - 1].mmr));
  // consistent under-performance does too: 14 days of 20, then 14 days of 5 points
  const slump = scoreEvents([...daily(N(14), 20), ...daily(N(14, addDays('2026-11-02', 14)), 5)], { now: END(addDays('2026-11-02', 14 + 14)) }).days;
  assert.equal(round(slump[14 + 14].mmr, 4), 12.5, 'halfway from 20 to 5');
});

test('the MMR is carried across seasons and never reset; placement does not run again; LP goes back to 0', () => {
  const seasonOf = (day) => (day < '2026-11-16' ? 1 : 2);
  const { days } = scoreEvents(daily(N(28), 20), { seasonOf, now: END('2026-11-29') });
  const first = days.filter((r) => r.season === 1), second = days.filter((r) => r.season === 2);
  assert.equal(first.length, 14);
  assert.equal(second.length, 14);
  assert.ok(first.every((r) => r.placing), 'the first 14 days ever are placement');
  assert.ok(second.every((r) => !r.placing), 'no placement in season 2');
  assert.ok(second.every((r) => r.slip <= 0));
  assert.ok(second.slice(1).every((r) => r.slip < 0), 'the slip runs from the first day of season 2 (a day-1 slip is capped by the little LP there is)');
  assert.equal(second[0].mmr, 20, 'the MMR comes through the rollover unchanged');
  // LP restarts from 0: the first task of season 2 is paid at form 2 (LP 0, MMR 20 is far under its target)
  assert.equal(round(second[0].gain), round(2 * eventGain(0, 20)));
  assert.ok(first.at(-1).lp > 150);
  assert.ok(second[0].lp < first.at(-1).lp);
  assert.equal(second[0].band, 0);
  // days outside every season do nothing
  const none = scoreEvents(daily(N(3), 20), { seasonOf: () => null, now: END('2026-11-04') });
  assert.deepEqual(none.days, []);
  assert.deepEqual(none.events, []);
});

test('after a reset a high MMR climbs back faster than a low one: form up to 2×', () => {
  const seasonOf = (day) => (day < '2026-12-07' ? 1 : 2);
  const run = (points) => scoreEvents(daily(N(60), points), { seasonOf, now: END(addDays('2026-11-02', 59)) }).days.filter((r) => r.season === 2);
  const strong = run(60), weak = run(4);
  const form = (rows, i) => rows[i].gain / eventGain(0, rows[i].points); // the form the day's task ran at
  assert.equal(round(form(strong, 0), 6), 2, 'a high MMR re-enters at the full 2×');
  assert.ok(form(weak, 0) < 1.5, 'a low MMR has little to catch up on');
  assert.ok(strong[3].lp / rankTarget(strong[3].mmr) > weak[3].lp / rankTarget(weak[3].mmr), 'relative to its own target, the strong player is back sooner');
});

test('weekends count like any other day', () => {
  const { days: rows } = scoreDaily(N(21), 20); // Mon 2 Nov .. Sun 22 Nov, daily
  const saturday = rows.find((r) => r.day === '2026-11-21'), friday = rows.find((r) => r.day === '2026-11-20'), sunday = rows.find((r) => r.day === '2026-11-22');
  assert.equal(round(saturday.slip, 4), round(friday.slip, 4));
  assert.equal(round(sunday.slip, 4), round(friday.slip, 4));
});

test('LP never goes below 0: the slip stops at what is left', () => {
  // a harsh margin so the slip outruns a small bank: one 8-point day, then the slip takes everything and no more
  const rules = { ...RULES, placement: 1, margin: 30 };
  const { days } = scoreEvents([event('2026-11-02', 12, 8)], { rules, now: END('2026-11-06') });
  assert.equal(round(days[0].lp), 8.55);
  assert.equal(days[1].lp, 0);
  assert.equal(round(days[1].slip), -8.55);
  assert.ok(days.every((r) => r.lp >= 0 && r.slip <= 0));
  assert.ok(days.slice(2).every((r) => r.lp === 0 && r.slip === 0 && r.delta === 0)); // nothing left to lose
  // and an event after the floor pays on top of 0
  const mid = scoreEvents([event('2026-11-02', 12, 8), event('2026-11-03', 12, 8)], { rules, now: END('2026-11-03') });
  assert.ok(mid.events[1].lp > 0 && mid.events[1].lp === mid.events[1].gain);
});

test('now prorates the open day: half a day in, half the slip; later events do not count yet', () => {
  const days = N(15);
  const events = daily(days, 20);
  const open = addDays(days.at(-1), 1);
  const full = scoreEvents(events, { now: END(open) }).days.at(-1);
  const half = scoreEvents(events, { now: at(open, 12) }).days.at(-1);
  assert.equal(half.open, true);
  assert.equal(full.open, false);
  assert.equal(round(half.slip, 6), round(full.slip / 2, 6));
  // an event after now is not scored yet
  const later = scoreEvents([...events, event(open, 20, 8)], { now: at(open, 12) });
  assert.equal(later.events.length, events.length);
  assert.equal(later.days.at(-1).gain, 0);
  // and an event before now pays at once, ahead of the slip that follows it
  const paid = scoreEvents([...events, event(open, 6, 8)], { now: at(open, 12) });
  assert.ok(paid.days.at(-1).gain > 0);
  assert.equal(round(paid.days.at(-1).slip, 6), round(half.slip, 6));
});

test('an event counts toward the game day of its own time, across the 16:00 Pacific close and DST', () => {
  const rows = (...times) => scoreEvents(times.map((t) => ({ at: t, points: 1 })), { now: '2026-11-30T00:00:00Z' }).events.map((e) => e.day);
  assert.deepEqual(rows('2026-11-10T23:59:00Z', '2026-11-11T00:00:00Z', '2026-11-11T00:01:00Z'), ['2026-11-10', '2026-11-10', '2026-11-11']); // 15:59, 16:00, 16:01 PST
  assert.deepEqual(rows('2026-07-10T22:59:00Z', '2026-07-10T23:01:00Z'), ['2026-07-10', '2026-07-11']); // PDT: 15:59 and 16:01
  // the day after the clocks go back is 25 hours long, and its slip still sums to the full day at its close
  const rules = { ...RULES, placement: 1 };
  const events = daily(N(4, '2026-10-29'), 20);
  const dst = scoreEvents(events, { rules, now: END('2026-11-02') }).days.find((r) => r.day === '2026-11-01');
  const normal = scoreEvents(events, { rules, now: END('2026-11-02') }).days.find((r) => r.day === '2026-10-31');
  assert.equal(round(dst.slip, 3), round(normal.slip, 3));
  assert.equal((END('2026-11-01') - END('2026-10-31')) / 3_600_000, 25);
});

test('a late-recorded event keeps its own day; the input order does not matter', () => {
  const sorted = scoreEvents([event('2026-11-10', 2, 8), event('2026-11-10', 5, 3), event('2026-11-11', 1, 1)], { now: END('2026-11-11') });
  const shuffled = scoreEvents([event('2026-11-11', 1, 1), event('2026-11-10', 5, 3), event('2026-11-10', 2, 8)], { now: END('2026-11-11') });
  assert.deepEqual(shuffled.days, sorted.days);
  assert.deepEqual(shuffled.events.map((e) => e.points), [8, 3, 1]);
});


test('a raid win pays its flat bonus at the close of its day, on top of everything', () => {
  const days = N(3);
  const open = scoreEvents(daily(days, 8), { raidDays: ['2026-11-04'], now: at('2026-11-04', 12) }).days.at(-1);
  assert.equal(open.raid, 0, 'not until the day closes');
  const { days: rows } = scoreEvents(daily(days, 8), { raidDays: ['2026-11-04', '2026-11-04'], now: END('2026-11-04') });
  assert.equal(rows[2].raid, 2 * RULES.raid, 'a day with two wins pays twice');
  assert.equal(round(rows[2].lp), round(3 * eventGain(0, 8) + 2 * RULES.raid));
  assert.equal(round(rows[2].delta), round(eventGain(0, 8)), 'the net change is events and slip, the raid shows apart');
});

test('promotion is immediate, demotion only once more than 5 LP below the floor', () => {
  // placement 1 day, 20 points a day, then a raid win on day 20 lifts LP far above what the MMR deserves; it slips back down
  const rules = { ...RULES, placement: 1 };
  const days = N(60);
  const { days: rows } = scoreEvents(daily(days, 20), { rules, raidDays: [days[19]], now: END(days.at(-1)) });
  const raid = rows[19];
  assert.ok(raid.band >= 4);
  assert.equal(raid.change, 'up', 'promoted the day LP got there');
  const after = rows.slice(20);
  const drop = after.findIndex((r) => r.change === 'down');
  assert.ok(drop >= 1, 'it takes a day or more to fall below the buffer');
  for (const [i, r] of after.entries()) {
    if (i < drop) assert.equal(r.band, raid.band, 'holds the rank while within 5 LP of its floor');
    if (i < drop) assert.equal(r.atRisk, r.lp < RULES.bands[raid.band - 1]);
  }
  assert.ok(after[drop - 1].lp >= RULES.bands[raid.band - 1] - RULES.demotionBuffer);
  assert.ok(after[drop].lp < RULES.bands[raid.band - 1] - RULES.demotionBuffer);
  assert.equal(after[drop].band, raid.band - 1);
  assert.equal(after[drop].atRisk, false);
});

test('a week shows its points, the LP it closed on, what LP did over it (gained, net, raid), and good weeks in a row', () => {
  const dayRows = [
    { day: 'a1', season: 1, gain: 7, delta: 5, raid: 0, lp: 5, band: 0 }, { day: 'a2', season: 1, gain: 1, delta: -2, raid: 0, lp: 3, band: 0 },
    { day: 'b1', season: 1, gain: 12, delta: 10, raid: 110, lp: 123, band: 3 },
  ];
  const weekOf = (day) => ({ a: 'a9', b: 'b9' })[day[0]];
  const rows = weekRows([{ week: 'a9', score: 120 }, { week: 'b9', score: 0 }], dayRows, { weekOfDay: weekOf });
  assert.deepEqual(rows.map((r) => [r.lp, r.gain, r.delta, r.raid, r.streak, r.zero]), [[3, 8, 3, 0, 1, false], [123, 12, 10, 110, 0, true]]);
  assert.ok(rows.every((r) => !('excused' in r)));
});

test('a week of real days: its net change is the sum of its days', () => {
  const { days: rows } = scoreDaily(N(21), 20);
  const weeks = weekRows([{ week: '2026-11-13', score: 140 }, { week: '2026-11-20', score: 140 }], rows, { weekOfDay });
  assert.equal(round(weeks[0].delta), round(rows.filter((r) => weekOfDay(r.day) === '2026-11-13').reduce((s, r) => s + r.delta, 0)));
  assert.equal(round(weeks[1].gain), round(rows.filter((r) => weekOfDay(r.day) === '2026-11-20').reduce((s, r) => s + r.gain, 0)));
  assert.equal(weeks[1].lp, rows.find((r) => r.day === '2026-11-20').lp);
});

test('bands map LP to ranks, and Challenger requires first place', () => {
  const name = (lp, first) => RULES.ranks[rankIndex(bandIndex(lp), first)];
  assert.equal(name(0, false), 'Wood');
  assert.equal(name(44.9, false), 'Wood');
  assert.equal(name(45, false), 'Iron');
  assert.equal(name(70, false), 'Bronze');
  assert.equal(name(95, false), 'Silver');
  assert.equal(name(113, false), 'Gold');
  assert.equal(name(150, false), 'Platinum');
  assert.equal(name(194.9, true), 'Diamond');
  assert.equal(name(200, true), 'Challenger');
  assert.equal(name(200, false), 'Diamond');
});

test('place goes by LP; nobody scored yet is at 0 and placing', () => {
  const day = (lp, placing = false) => ({ lp, band: bandIndex(lp), atRisk: false, placing });
  const result = standings([{ name: 'A', days: [day(120)] }, { name: 'B', days: [day(130)] }, { name: 'C', days: [day(200)] }, { name: 'D', days: [] }]);
  assert.deepEqual(result.map((p) => p.name), ['C', 'B', 'A', 'D']);
  assert.equal(result[0].rankName, 'Challenger');
  assert.equal(result[3].rating, 0);
  assert.equal(result[3].rankName, 'Wood');
  assert.equal(result[3].placing, true);
  assert.equal(result[0].placing, false);
  assert.equal(standings([{ name: 'E', days: [day(10, true)] }])[0].placing, true);
});

test('the next rank: the LP gap', () => {
  assert.deepEqual(nextRank(132, 4), { rank: 5, rankName: 'Platinum', floor: 140, gap: 8 });
  assert.deepEqual(nextRank(20, 0), { rank: 1, rankName: 'Iron', floor: 45, gap: 25 });
  assert.equal(nextRank(200, 6).gap, 0);
  assert.equal(nextRank(200, 7), null);
});


// ---- golden replay: a fixed synthetic ledger, so a rule or parameter change shows up here and has to be a deliberate edit ----
// Three players for a month of Season 1 (a seeded generator, so the ledger never changes): a steady PR player, one who gets better, and an
// outreach lead with bursts. All are scored the same. now: Sat 14 Nov 2026 noon Pacific, 36 days in, so 22 days past placement.
function syntheticLedger() {
  let seed = 20261010;
  const rand = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
  const out = { steady: [], rising: [], outreach: [] };
  for (const [i, day] of N(36, '2026-10-10').entries()) {
    for (const [who, count, sizes] of [['steady', 2 + Math.floor(rand() * 3), [1, 3, 8]], ['rising', 1 + Math.floor((i / 36) * 6 * rand()), [1, 3, 3, 8]], ['outreach', rand() < 0.5 ? 0 : 1 + Math.floor(rand() * 3), [1, 1, 5, 15, 50]]]) {
      for (let k = 0; k < count; k++) out[who].push({ at: at(day, 0.5 + rand() * 23), points: sizes[Math.floor(rand() * sizes.length)] });
    }
  }
  return out;
}
test('golden: a fixed synthetic ledger ends on these LP values under the default rules', () => {
  const ledger = syntheticLedger();
  const now = new Date(Date.parse('2026-11-14T20:00:00Z'));
  const final = (events) => scoreEvents(events, { now, from: '2026-10-10' });
  const steady = final(ledger.steady), rising = final(ledger.rising), outreach = final(ledger.outreach);
  assert.deepEqual([steady, rising, outreach].map((s) => [s.days.length, s.events.length]), GOLDEN.shape);
  assert.deepEqual([steady, rising, outreach].map((s) => round(s.days.at(-1).lp, 2)), GOLDEN.lp);
  assert.deepEqual([steady, rising, outreach].map((s) => round(s.days.at(-1).mmr, 2)), GOLDEN.mmr);
  // the same ledger under other parameters: half the scale halves every gain and the slip, so LP halves too (the target does not move, so
  // the form changes: keep it fixed by halving the target scale and widening nothing else: form = 1 + (T/2 - LP/2) / (span/2) is the same)
  const half = scoreEvents(ledger.steady, { now, from: '2026-10-10', rules: { ...RULES, scale: RULES.scale / 2, targetScale: RULES.targetScale / 2, formSpan: RULES.formSpan / 2 } });
  assert.equal(round(half.days.at(-1).lp, 4), round(steady.days.at(-1).lp / 2, 4));
});

// An independent check of the same rules: a plain simulation in 5-minute steps (no events-in-between maths), against the exact scorer.
function reference(events, now, { from = '2026-10-10' } = {}) {
  const STEP = 300_000;
  const sorted = events.map((e) => ({ t: new Date(e.at).getTime(), v: e.points })).sort((a, b) => a.t - b.t);
  let lp = 0, i = 0, day = from, mmr = null, placed = [];
  for (let start = dayStart(day); start < now.getTime(); ) {
    const end = closeInstant(day).getTime();
    const perStep = mmr == null ? 0 : (slipPerDay(mmr) * STEP) / (end - start);
    let today = 0;
    for (let t = start; t < Math.min(end, now.getTime()); t += STEP) {
      while (i < sorted.length && sorted[i].t < t + STEP && sorted[i].t <= now.getTime()) {
        const after = Math.max(0, today + sorted[i].v);
        if (sorted[i].v > 0) lp += eventGain(today, after) * formOf(lp, mmr);
        today = after; i++;
      }
      lp = Math.max(0, lp - perStep);
    }
    const mmrIn = Math.min(today, RULES.mmrDailyCap);
    if (mmr == null) { placed.push(mmrIn); if (placed.length >= RULES.placement) mmr = placed.reduce((a, b) => a + b, 0) / placed.length; } else mmr = nextMmr(mmr, mmrIn);
    day = addDays(day, 1); start = end;
  }
  return lp;
}
test('the exact scorer agrees with a plain 5-minute simulation of the rules', () => {
  const ledger = syntheticLedger();
  const now = new Date(Date.parse('2026-11-14T20:00:00Z'));
  for (const who of ['steady', 'rising', 'outreach']) {
    const exact = scoreEvents(ledger[who], { now, from: '2026-10-10' }).days.at(-1).lp;
    const plain = reference(ledger[who], now);
    assert.ok(Math.abs(exact - plain) < 0.1, who + ': ' + exact + ' vs ' + plain);
  }
});
const GOLDEN = { shape: [[36, 109], [36, 68], [36, 29]], lp: [107.93, 81.91, 76.89], mmr: [12.95, 7.55, 7.3] };
