import './helpers.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreRoster, curve, weekRows, rankIndex, standings, bandIndex, nextRank } from '../../src/engine/scoring.js';
import { DEFAULT_RULES, RULES, setRules } from '../../src/engine/rules.js';
import { addDays, closeInstant, weekOfDay } from '../../src/engine/weeks.js';

// A game day runs from 16:00 Pacific the day before to 16:00 Pacific on its date. hour: hours after the day opened (0 to 24).
const dayStart = (day) => closeInstant(addDays(day, -1)).getTime();
const at = (day, hour = 12) => new Date(dayStart(day) + hour * 3_600_000);
const event = (day, hour, points, extra = {}) => ({ at: at(day, hour), points, ...extra });
const END = (day) => closeInstant(day); // the moment a day closes
const round = (x, places = 2) => Math.round(x * 10 ** places) / 10 ** places;
const N = (n, from = '2026-11-02') => Array.from({ length: n }, (_, i) => addDays(from, i)); // n consecutive days from a Monday
// The curve with the default s and p: f(gap) = s · sign(gap) · ln(1 + |gap| ÷ p).
const f = (gap) => RULES.scale * Math.sign(gap) * Math.log(1 + Math.abs(gap) / RULES.par);
// A match: { id: events } scored together as one roster. Returns { id: { days, events } }.
const play = (roster, options = {}) => scoreRoster(Object.entries(roster).map(([id, events]) => ({ id, events })), options);
const DAY = '2026-11-10'; // a Tuesday

test('the rules: s and p shape the curve; the slip, the pull and the in-day curve are gone', () => {
  assert.deepEqual([RULES.scale, RULES.par, RULES.placement], [20, 15, 14]);
  for (const gone of ['margin', 'mmrDailyCap', 'targetScale', 'formSpan', 'formMin', 'formMax']) assert.ok(!(gone in RULES), gone);
  // Rules saved under the old model still carry its parameters (and the deal cooldown): they are dropped on load.
  const before = RULES;
  setRules({ ...DEFAULT_RULES, margin: 0.5, formSpan: 40, dealCooldownDays: 30 });
  for (const gone of ['margin', 'formSpan', 'dealCooldownDays']) assert.ok(!(gone in RULES), gone);
  setRules(before);
});

test('the curve: s · sign(gap) · ln(1 + |gap| ÷ p), symmetric, and admin values reshape it', () => {
  assert.equal(curve(0), 0);
  assert.equal(round(curve(15)), round(20 * Math.LN2));
  assert.equal(curve(-8), -curve(8));
  assert.ok(curve(40) - curve(30) < curve(10) - curve(0), 'one enormous day cannot swing LP without limit');
  assert.equal(round(curve(10, { ...RULES, scale: 40, par: 5 })), round(40 * Math.log(3)));
});

test('the median counts players on zero: one player working alone gains on the whole gap', () => {
  const { ada, ben, cleo } = play({ ada: [event(DAY, 3, 8)], ben: [], cleo: [] }, { now: END(DAY) });
  assert.equal(round(ada.events[0].gain), round(f(8))); // median of 8, 0, 0 is 0
  assert.equal(round(ada.days[0].lp), round(f(8)));
  assert.equal(ada.days[0].median, 0);
  // the two on zero sit right on the median: nothing to square at the close
  assert.deepEqual([ben.days[0].lp, cleo.days[0].lp], [0, 0]);
  // with two of three working, the median is the lower worker and the idle one is behind it at the close
  const two = play({ ada: [event(DAY, 3, 8)], ben: [event(DAY, 4, 3)], cleo: [] }, { now: END(DAY) });
  assert.equal(two.ada.days[0].median, 3);
  assert.equal(round(two.ada.days[0].lp), round(f(5)));
  assert.equal(two.ben.days[0].lp, 0);
  assert.equal(two.cleo.days[0].close, 0, 'behind the median at the close, but LP never goes below 0');
  assert.equal(two.cleo.days[0].lp, 0);
});

test('points add up linearly with no cap: the tenth task is worth what the first was', () => {
  const tasks = Array.from({ length: 10 }, (_, i) => event(DAY, 1 + i, 3));
  const { ada } = play({ ada: tasks, ben: [], cleo: [] }, { now: END(DAY) });
  assert.equal(ada.days[0].points, 30);
  assert.equal(round(ada.days[0].lp), round(f(30)), 'the day is the curve of all its points, with nothing capped');
  // each step is the curve's move between the gaps before and after it
  assert.deepEqual(ada.events.map((e) => round(e.gain, 6)), tasks.map((_, i) => round(f(3 * (i + 1)) - f(3 * i), 6)));
});

test('on each event LP moves by f(gap now) − f(gap at the previous event), both at the median of that moment', () => {
  // ada scores 8; then ben and cleo score 8 each (the median rises to 8); then ada scores 2 more
  const roster = { ada: [event(DAY, 1, 8), event(DAY, 9, 2)], ben: [event(DAY, 2, 8)], cleo: [event(DAY, 3, 8)] };
  const { ada } = play(roster, { now: at(DAY, 10) });
  assert.equal(round(ada.events[0].gain, 6), round(f(8), 6));
  assert.equal(round(ada.events[1].gain, 6), round(f(10 - 8) - f(8), 6), 'a scoring event can lose LP when the team has caught up');
  assert.equal(round(ada.events[1].lp, 6), round(f(2), 6));
});

test('other players\' events never change a player\'s LP during the day', () => {
  const now = at(DAY, 20);
  const alone = play({ ada: [event(DAY, 1, 8)], ben: [], cleo: [] }, { now }).ada;
  const crowd = play({ ada: [event(DAY, 1, 8)], ben: [event(DAY, 5, 20), event(DAY, 6, 20)], cleo: [event(DAY, 7, 40)] }, { now });
  assert.equal(crowd.ada.days[0].open, true);
  assert.equal(crowd.ada.days[0].lp, alone.days[0].lp);
  assert.equal(crowd.ada.days[0].close, 0, 'no close line until the cutoff');
  assert.equal(crowd.ada.events.length, 1);
});

test('the close line moves the day\'s total to f(gap final)', () => {
  const roster = { ada: [event(DAY, 1, 8)], ben: [event(DAY, 5, 20)], cleo: [event(DAY, 7, 12)] };
  const { ada, ben, cleo } = play(roster, { now: END(DAY) });
  // the final median is 12: ada is 4 behind, ben 8 ahead, cleo on it
  assert.equal(ada.days[0].median, 12);
  assert.equal(round(ben.days[0].gain + ben.days[0].close, 6), round(f(8), 6));
  assert.equal(round(cleo.days[0].gain + cleo.days[0].close, 6), 0);
  // ada was ahead when she scored (+f(8)); the close would take her to f(−4), but LP stops at 0 and the line shows what it took
  assert.equal(round(ada.days[0].gain, 6), round(f(8), 6));
  assert.equal(round(ada.days[0].close, 6), round(-f(8), 6));
  assert.equal(ada.days[0].lp, 0);
  // with LP to spare, the same day ends exactly f(−4) down on where it started
  const banked = play({ ada: [event('2026-11-09', 1, 30), ...roster.ada], ben: roster.ben, cleo: roster.cleo }, { now: END(DAY) }).ada;
  assert.equal(round(banked.days[1].lp - banked.days[0].lp, 6), round(f(-4), 6));
  assert.equal(round(banked.days[1].delta, 6), round(f(-4), 6));
  // the close is visible as of the cutoff, not before
  assert.equal(play(roster, { now: new Date(END(DAY).getTime() - 1) }).ben.days[0].close, 0);
});

test('a player with no events gets one close line, against the final median', () => {
  const { cleo } = play({ ada: [event('2026-11-09', 1, 30), event(DAY, 1, 8)], ben: [event(DAY, 2, 8)], cleo: [event('2026-11-09', 2, 60)] }, { now: END(DAY) });
  const day = cleo.days[1];
  assert.equal(day.n, 0);
  assert.equal(day.gain, 0);
  assert.equal(round(day.close, 6), round(f(-8), 6));
  assert.equal(round(day.lp - cleo.days[0].lp, 6), round(f(-8), 6));
});

test('an event counts toward the game day of its time: a late verdict lands on the day it is decided', () => {
  // the ledger hands the scorer the moment a verdict was decided; the day before has already closed and stays as it was
  const before = play({ ada: [], ben: [event('2026-11-09', 3, 8)] }, { now: END(DAY) });
  const late = play({ ada: [event(DAY, 3, 8, { eventAt: at('2026-11-09', 3).toISOString() })], ben: [event('2026-11-09', 3, 8)] }, { now: END(DAY) });
  assert.deepEqual(late.ben.days[0], before.ben.days[0]);
  assert.equal(late.ada.events[0].day, DAY);
  assert.equal(late.ada.events[0].eventAt, at('2026-11-09', 3).toISOString(), 'the event keeps its own time for display');
  // across the 16:00 Pacific cutoff and DST
  const days = (...times) => play({ a: times.map((t) => ({ at: t, points: 1 })) }, { now: '2026-11-30T00:00:00Z' }).a.events.map((e) => e.day);
  assert.deepEqual(days('2026-11-10T23:59:00Z', '2026-11-11T00:00:00Z', '2026-11-11T00:01:00Z'), ['2026-11-10', '2026-11-10', '2026-11-11']);
  assert.deepEqual(days('2026-07-10T22:59:00Z', '2026-07-10T23:01:00Z'), ['2026-07-10', '2026-07-11']);
});

test('weekends are played: weekend work gains, and a quiet weekend with a median of 0 costs nothing', () => {
  const saturday = '2026-11-07', sunday = '2026-11-08';
  const { ada, ben } = play({ ada: [event('2026-11-06', 1, 30), event(saturday, 2, 5)], ben: [event('2026-11-06', 1, 30)], cleo: [event('2026-11-06', 1, 30)] }, { now: END(sunday) });
  const day = (rows, d) => rows.days.find((r) => r.day === d);
  assert.equal(round(day(ada, saturday).delta, 6), round(f(5), 6));
  assert.equal(day(ben, saturday).median, 0);
  assert.equal(day(ben, saturday).delta, 0);
  assert.equal(day(ben, sunday).delta, 0);
  assert.equal(day(ben, sunday).lp, day(ben, '2026-11-06').lp);
});

test('take-backs and 0-point rows: points never go below 0 and a 0-point row moves nothing', () => {
  const { ada } = play({ ada: [event(DAY, 1, 8), event(DAY, 2, 0), event(DAY, 3, -8), event(DAY, 4, -50)], ben: [], cleo: [] }, { now: at(DAY, 5) });
  assert.deepEqual(ada.events.map((e) => round(e.gain, 6)), [round(f(8), 6), 0, round(-f(8), 6), 0]);
  assert.equal(ada.days[0].points, 0);
});

test('only players on the roster that day are in the median: former players count on the days they played', () => {
  const score = (active) => scoreRoster([
    { id: 'ada', events: [event(DAY, 1, 8)] }, { id: 'ben', events: [event(DAY, 2, 8)] },
    { id: 'gone', active, events: [event('2026-11-09', 1, 8)] }, { id: 'idle', active, events: [] },
  ], { now: END(DAY) });
  const off = score(false);
  assert.equal(off.ada.days.at(-1).median, 8, 'the idle former players are not zeros in the median');
  assert.equal(off.gone.days[0].median, 0, 'a former player is in the median on a day they played');
  assert.equal(off.idle.days.every((d) => d.delta === 0), true, 'and an idle former player has no match');
  assert.equal(score(true).ada.days.at(-1).median, 4, 'active players on zero are');
  // the admin's plays-from and plays-until dates bound an active player's days on zero
  const dated = scoreRoster([{ id: 'ada', events: [event(DAY, 1, 8)] }, { id: 'new', from: addDays(DAY, 1), events: [] }, { id: 'left', until: addDays(DAY, -1), events: [] }], { now: END(DAY) });
  assert.equal(dated.ada.days.at(-1).median, 8);
  assert.equal(scoreRoster([{ id: 'ada', events: [event(DAY, 1, 8)] }, { id: 'new', from: DAY, events: [] }], { now: END(DAY) }).ada.days.at(-1).median, 4);
});

test('a multiplier hook replaces the MMR multiplier on every LP change', () => {
  const roster = [{ id: 'ada', events: [event(DAY, 1, 8)] }, { id: 'ben', events: [event(DAY, 2, 2)] }, { id: 'cleo', events: [] }];
  const plain = scoreRoster(roster, { now: END(DAY) });
  const calls = [];
  const doubled = scoreRoster(roster, { now: END(DAY), multiplier: (change, context) => { calls.push(context); return 2; } });
  assert.equal(round(doubled.ada.days[0].lp, 6), round(2 * plain.ada.days[0].lp, 6));
  assert.ok(calls.every((c) => c.player && c.day === DAY && 'lp' in c && 'placing' in c && 'mmr' in c && 'standing' in c));
  assert.ok(calls.some((c) => c.line === 'close') && calls.some((c) => c.line === 'event'));
});

// ---- MMR ----
// Five players with a season-1 history that orders their MMR ada > ben > cleo > dan > eve (daily gaps +20, +10, 0, −10, −20;
// eve's rows are 0-point work, so she has played).
// Season 2 starts on 2026-11-07 with every LP back at 0. Placement is off, so the multiplier applies at once.
const MMR_RULES = { ...RULES, placement: 0 };
const C = MMR_RULES.mmrWeight;
const seasonTwo = (day) => (day < '2026-11-07' ? 1 : 2);
const history = { ada: 40, ben: 30, cleo: 20, dan: 10, eve: 0 };
const ladder = (extra = {}) => Object.entries(history).map(([id, pts]) => ({ id, events: [...N(5).map((d) => event(d, 1, pts)), ...(extra[id] ?? [])] }));

test('the rules: MMR has a 14-day half-life and an admin weight c', () => {
  assert.equal(RULES.mmrHalfLife, 14);
  assert.equal(RULES.mmrWeight, 1);
});

test('MMR is a moving average of daily gaps with a 14-day half-life', () => {
  // ada is 30 ahead on day one, then everyone is level for 14 days
  const days = N(15);
  const out = play({ ada: [event(days[0], 1, 30), ...days.slice(1).map((d) => event(d, 1, 5))], ben: days.slice(1).map((d) => event(d, 1, 5)), cleo: [] }, { rules: MMR_RULES, now: END(days.at(-1)) });
  const alpha = 1 - 2 ** (-1 / 14);
  // a day row carries the MMR it ran on (from before its close): 0 on the first day, then the first gap's share
  assert.equal(out.ada.days[0].mmr, 0);
  assert.equal(round(out.ada.days[1].mmr, 6), round(alpha * 30, 6));
  assert.equal(out.ben.days[1].mmr, 0, 'the median of 30, 0 and 0 is 0: ben was on it');
  // fourteen level days later it has halved
  const after = play({ ada: [event(days[0], 1, 30), ...days.slice(1).map((d) => event(d, 1, 5))], ben: days.slice(1).map((d) => event(d, 1, 5)), cleo: days.slice(1).map((d) => event(d, 1, 5)) }, { rules: MMR_RULES, now: END(addDays(days.at(-1), 1)) });
  assert.equal(round(after.ada.days.at(-1).mmr, 6), round(alpha * 30 / 2, 6));
});

test('MMR carries over a season reset while LP starts again at 0', () => {
  const { ada, eve } = scoreRoster(ladder(), { rules: MMR_RULES, seasonOf: seasonTwo, now: END('2026-11-07') });
  const [last, first] = [ada.days.find((d) => d.day === '2026-11-06'), ada.days.find((d) => d.day === '2026-11-07')];
  assert.ok(last.lp > 0);
  assert.equal(first.season, 2);
  assert.equal(first.lp, 0);
  assert.ok(first.mmr > 0 && first.mmr > last.mmr, 'the MMR the new season runs on is last season\'s, after its final day');
  assert.ok(eve.days.at(-1).mmr < 0);
});

test('under-ranked players gain more and over-ranked players gain less: m = exp(c · (rank by MMR − rank by LP))', () => {
  // on the first day of season 2 every LP is 0 (a tie), so only the MMR ranks differ: ada is top (1), eve bottom (0), the
  // rest tied on LP sit in the middle (0.5). ada and eve each score 10 while the median stays 0.
  const extra = { ada: [event('2026-11-07', 1, 10)], eve: [event('2026-11-07', 2, 10)] };
  const { ada, eve } = scoreRoster(ladder(extra), { rules: MMR_RULES, seasonOf: seasonTwo, now: at('2026-11-07', 3) });
  assert.equal(round(ada.events.at(-1).gain, 6), round(f(10) * Math.exp(C * 0.5), 6));
  assert.equal(round(eve.events.at(-1).gain, 6), round(f(10) * Math.exp(-C * 0.5), 6));
  // c is the admin's: 0 switches MMR off
  const off = scoreRoster(ladder(extra), { rules: { ...MMR_RULES, mmrWeight: 0 }, seasonOf: seasonTwo, now: at('2026-11-07', 3) });
  assert.equal(round(off.ada.events.at(-1).gain, 6), round(f(10), 6));
});

test('under-ranked players lose less and over-ranked players lose more: the inverse multiplier on losses', () => {
  // a raid lifts everyone to the same LP on day one of season 2; on day two ada and eve do nothing while the rest score 10
  const extra = { ben: [event('2026-11-08', 1, 10)], cleo: [event('2026-11-08', 1, 10)], dan: [event('2026-11-08', 1, 10)] };
  const { ada, eve } = scoreRoster(ladder(extra), { rules: MMR_RULES, seasonOf: seasonTwo, raidDays: ['2026-11-07'], now: END('2026-11-08') });
  const [adaDay, eveDay] = [ada.days.at(-1), eve.days.at(-1)];
  assert.equal(adaDay.median, 10);
  assert.equal(round(adaDay.close, 6), round(f(-10) / Math.exp(C * 0.5), 6));
  assert.equal(round(eveDay.close, 6), round(f(-10) / Math.exp(-C * 0.5), 6));
  assert.ok(Math.abs(adaDay.close) < Math.abs(f(-10)) && Math.abs(eveDay.close) > Math.abs(f(-10)));
});

test('a placing day runs at m = 1 while MMR keeps updating', () => {
  const extra = { ada: [event('2026-11-07', 1, 10)] };
  const { ada } = scoreRoster(ladder(extra), { rules: { ...RULES, placement: 30 }, seasonOf: seasonTwo, now: END('2026-11-07') });
  assert.equal(ada.days.at(-1).placing, true);
  assert.equal(round(ada.events.at(-1).gain, 6), round(f(10), 6));
  assert.ok(ada.days.at(-1).mmr > 0);
});

test('an away day (PTO) does not move MMR', () => {
  const days = N(3);
  const roster = [{ id: 'ada', events: [event(days[0], 1, 30)] }, { id: 'ben', events: days.map((d) => event(d, 1, 10)) }, { id: 'cleo', events: [] }];
  const { ada } = scoreRoster(roster, { rules: MMR_RULES, now: END(days[2]), away: (player, day) => player === 'ada' && day === days[1] });
  assert.equal(ada.days[2].mmr, ada.days[1].mmr);
});

test('at launch MMR starts from the old hidden level, rescaled to gap units; before it the multiplier is 1', () => {
  // the old level: the mean of a player's first placement days of points, then a 14-day moving average of the day's points,
  // a day counting at most 30. Steady players keep a level equal to their daily points (dan's 50 counts as 30).
  const launch = '2026-11-25';
  const before = N(23); // 2026-11-02 to 2026-11-24
  const steady = { ada: 10, ben: 20, cleo: 0, dan: 50 };
  const roster = Object.entries(steady).map(([id, pts]) => ({ id, events: pts ? before.map((d) => event(d, 1, pts)) : [] }));
  const out = scoreRoster(roster, { launch, now: END(launch) });
  // rescaled to gap units: the level minus the roster's median level (median of 10, 20, 0, 30 is 15)
  const seed = Object.fromEntries(Object.keys(steady).map((id) => [id, out[id].days.find((d) => d.day === launch).mmr]));
  assert.deepEqual(Object.fromEntries(Object.entries(seed).map(([id, v]) => [id, round(v, 6)])), { ada: -5, ben: 5, cleo: -15, dan: 15 });
  assert.ok(out.ada.days.filter((d) => d.day < launch).every((d) => d.mmr == null), 'no MMR before launch');
  // before launch the multiplier is 1, even past placement
  const flat = scoreRoster(roster, { launch, now: END(before.at(-1)), multiplier: () => 1 });
  for (const id of Object.keys(steady)) assert.equal(out[id].days.find((d) => d.day === before.at(-1)).lp, flat[id].days.at(-1).lp);
});

test('an away player (the PTO seam) has no match: out of the median, and no LP change', () => {
  const roster = [{ id: 'ada', events: [event(DAY, 1, 8)] }, { id: 'ben', events: [event(DAY, 2, 8)] }, { id: 'cleo', events: [event('2026-11-09', 1, 30)] }];
  const { ada, cleo } = scoreRoster(roster, { now: END(DAY), away: (player, day) => player === 'cleo' && day === DAY });
  assert.equal(ada.days.at(-1).median, 8);
  assert.equal(cleo.days.at(-1).delta, 0);
  assert.equal(cleo.days.at(-1).lp, cleo.days[0].lp);
});

test('attendance penalties are flat and separate: not points, not in the median, and never below 0', () => {
  const late = (day, hour, points) => event(day, hour, points, { kind: 'attendance' });
  const { ada } = play({ ada: [event(DAY, 1, 8), late(DAY, 2, -3), late(DAY, 3, -50), late(DAY, 4, 5)], ben: [], cleo: [] }, { now: END(DAY) });
  const [work, small, big, positive] = ada.events;
  assert.equal(round(work.gain, 6), round(f(8), 6));
  assert.equal(small.gain, -3);
  assert.equal(round(big.gain, 6), round(-(f(8) - 3), 6), 'a penalty takes only what is left');
  assert.equal(positive.gain, 0);
  assert.equal(ada.days[0].points, 8);
  assert.equal(ada.days[0].lp, 0);
  assert.equal(round(ada.days[0].penalty, 6), round(-f(8), 6));
  assert.equal(ada.days[0].close, 0, 'the close squares the work, not the penalties');
});

test('LP starts each season at 0', () => {
  const seasonOf = (day) => (day < '2026-11-08' ? 1 : 2);
  const { ada } = play({ ada: N(10).map((d) => event(d, 1, 8)), ben: [] }, { rules: MMR_RULES, seasonOf, now: END(N(10).at(-1)) });
  const firstOfTwo = ada.days.find((d) => d.season === 2);
  // the median of 8 and 0 is 4; ada's MMR carried over (above ben's) while both LP restarted at 0, so she is under-ranked
  assert.equal(round(firstOfTwo.lp, 6), round(f(4) * Math.exp(RULES.mmrWeight * 0.5), 6));
});

// ---- Placement ----
// Placement (rules.placement game days) is the first days of every season, a new player's first days from their first work
// event, and the first days from the launch of 1.0. It is normal play with the MMR multiplier at exactly 1.

test('placement is the first days of every season, for everyone', () => {
  const rules = { ...RULES, placement: 3 };
  const seasonOf = (day) => (day < '2026-11-08' ? 1 : 2);
  const { ada, ben } = play({ ada: N(10).map((d) => event(d, 1, 8)), ben: [event('2026-11-02', 1, 1)] }, { rules, seasonOf, now: END(N(10).at(-1)) });
  const flags = [true, true, true, false, false, false, true, true, true, false];
  assert.deepEqual(ada.days.map((d) => d.placing), flags);
  assert.deepEqual(ben.days.map((d) => d.placing), flags, 'a veteran places again at the start of every season');
});

test('placement runs at m = 1 and losses still apply', () => {
  // as in the losses test above: a raid lifts everyone to the same LP on day one of season 2; on day two ada and eve do
  // nothing while the rest score 10. In placement their losses are the plain curve, not scaled by their multipliers.
  const extra = { ben: [event('2026-11-08', 1, 10)], cleo: [event('2026-11-08', 1, 10)], dan: [event('2026-11-08', 1, 10)] };
  const options = { rules: { ...RULES, placement: 3 }, seasonOf: seasonTwo, raidDays: ['2026-11-07'], now: END('2026-11-08') };
  const { ada, eve } = scoreRoster(ladder(extra), options);
  const [adaDay, eveDay] = [ada.days.at(-1), eve.days.at(-1)];
  assert.equal(adaDay.placing, true);
  assert.ok(adaDay.mmr > 0 && eveDay.mmr < 0, 'MMR keeps running through placement');
  assert.equal(round(adaDay.close, 6), round(f(-10), 6));
  assert.equal(round(eveDay.close, 6), round(f(-10), 6));
  assert.equal(round(adaDay.lp, 6), round(RULES.raid + f(-10), 6));
  // the multiplier hook is told the day is placing
  const contexts = [];
  scoreRoster(ladder(extra), { ...options, multiplier: (change, c) => { contexts.push(c); return 1; } });
  assert.ok(contexts.some((c) => c.day === '2026-11-08') && contexts.filter((c) => c.day === '2026-11-08').every((c) => c.placing));
});

test('a new player\'s placement starts at their first work event, mid-season, and only once', () => {
  const rules = { ...RULES, placement: 3 };
  // the season starts on 2026-11-02 with ben; ada's first event is on 2026-11-07, after the season's placement
  const { ada, ben } = play({ ada: [event('2026-11-07', 1, 8)], ben: [event('2026-11-02', 1, 1)] }, { rules, now: END('2026-11-12') });
  // days 2026-11-02 .. 2026-11-12: placing before ada has played at all, then her first 3 days from 2026-11-07
  assert.deepEqual(ada.days.map((d) => d.placing), [true, true, true, true, true, true, true, true, false, false, false]);
  assert.deepEqual(ben.days.map((d) => d.placing), [true, true, true, false, false, false, false, false, false, false, false]);
  // a later season opens a season placement, never a second new-player one
  const seasonOf = (day) => (day < '2026-11-11' ? 1 : 2);
  const later = play({ ada: [event('2026-11-07', 1, 8)], ben: [event('2026-11-02', 1, 1)] }, { rules, seasonOf, now: END('2026-11-16') }).ada;
  assert.deepEqual(later.days.filter((d) => d.season === 2).map((d) => d.placing), [true, true, true, false, false, false]);
});

test('launch keeps every player\'s LP and opens a placement for everyone at the first game day after it', () => {
  // a steady roster plays the old model until launch; from launch on ada scores 40 a day, well above her old level
  const launch = '2026-11-25';
  const before = N(23); // 2026-11-02 to 2026-11-24
  const after = N(16, launch); // 2026-11-25 to 2026-12-10
  const steady = { ada: 10, ben: 20, cleo: 0, dan: 50 };
  const roster = Object.entries(steady).map(([id, pts]) => ({ id, events: [...before.map((d) => event(d, 1, pts)), ...after.map((d) => event(d, 1, id === 'ada' ? 40 : pts))] })); // cleo's rows are 0-point work
  const out = scoreRoster(roster, { launch, now: END(after.at(-1)) });
  const flat = scoreRoster(roster, { launch, now: END(after.at(-1)), multiplier: () => 1 });
  const row = (id, day) => out[id].days.find((d) => d.day === day);
  const end = addDays(launch, RULES.placement); // the first day after placement
  assert.ok(row('dan', addDays(launch, -1)).lp > 0);
  for (const id of Object.keys(steady)) {
    // no reset: launch day starts from the LP the day before closed on
    const first = row(id, launch), prev = row(id, addDays(launch, -1));
    assert.equal(round(first.lp, 6), round(prev.lp + first.delta, 6), id);
    // every veteran places for the two weeks from launch, at m = 1, and then not
    assert.equal(prev.placing, false, id);
    assert.ok(out[id].days.filter((d) => d.day >= launch && d.day < end).every((d) => d.placing), id);
    assert.equal(row(id, end).placing, false, id);
    for (const d of out[id].days.filter((x) => x.day < end)) assert.equal(d.lp, flat[id].days.find((x) => x.day === d.day).lp, `${id} ${d.day}`);
  }
  // without placement ada's launch day would run on her multiplier: at 0 LP with cleo but above her by MMR, she is under-ranked
  const unplaced = scoreRoster(roster, { launch, rules: { ...RULES, placement: 0 }, now: END(launch) }).ada.days.at(-1);
  assert.ok(unplaced.lp > row('ada', launch).lp);
});

test('before launch a new season does not open a placement: that is a 1.0 rule', () => {
  const rules = { ...RULES, placement: 3 };
  const seasonOf = (day) => (day < '2026-11-08' ? 1 : 2);
  const { ben } = play({ ada: N(10).map((d) => event(d, 1, 8)), ben: [event('2026-11-02', 1, 1)] }, { rules, seasonOf, launch: '2026-11-20', now: END(N(10).at(-1)) });
  assert.deepEqual(ben.days.map((d) => d.placing), [true, true, true, false, false, false, false, false, false, false]);
});

test('a raid win pays its flat bonus at the close of its day, apart from the net', () => {
  const roster = { ada: N(3).map((d) => event(d, 1, 8)), ben: [] };
  const open = play(roster, { raidDays: ['2026-11-04'], now: at('2026-11-04', 12) }).ada.days.at(-1);
  assert.equal(open.raid, 0, 'not until the day closes');
  const rows = play(roster, { raidDays: ['2026-11-04', '2026-11-04'], now: END('2026-11-04') }).ada.days;
  assert.equal(rows[2].raid, 2 * RULES.raid, 'a day with two wins pays twice');
  assert.equal(round(rows[2].delta, 6), round(f(4), 6), 'the net change is events, the close and penalties; the raid shows apart');
  assert.equal(round(rows[2].lp, 6), round(3 * f(4) + 2 * RULES.raid, 6)); // the median of 8 and 0 is 4
});

test('promotion is immediate, demotion only once more than 5 LP below the floor', () => {
  // a raid lifts ada into Silver; then days a little behind the median walk her back down
  const days = N(30);
  const ada = days.map((d) => event(d, 1, 1)), ben = days.map((d) => event(d, 1, 2)), cleo = days.map((d) => event(d, 1, 2));
  const rows = play({ ada, ben, cleo }, { raidDays: [days[0]], now: END(days.at(-1)) }).ada.days;
  const raid = rows[0];
  assert.ok(raid.band >= 3);
  assert.equal(raid.change, 'up', 'promoted the day LP got there');
  const after = rows.slice(1);
  const drop = after.findIndex((r) => r.change === 'down');
  assert.ok(drop >= 1, 'it takes a day or more to fall below the buffer');
  for (const r of after.slice(0, drop)) {
    assert.equal(r.band, raid.band, 'holds the rank while within 5 LP of its floor');
    assert.equal(r.atRisk, r.lp < RULES.bands[raid.band - 1]);
  }
  assert.ok(after[drop - 1].lp >= RULES.bands[raid.band - 1] - RULES.demotionBuffer);
  assert.ok(after[drop].lp < RULES.bands[raid.band - 1] - RULES.demotionBuffer);
  assert.equal(after[drop].band, raid.band - 1);
});

test('the input order does not matter', () => {
  const a = [event(DAY, 2, 8), event(DAY, 5, 3), event('2026-11-11', 1, 1)], b = [event(DAY, 3, 4)];
  const sorted = play({ a, b }, { now: END('2026-11-11') });
  const shuffled = play({ b, a: [a[2], a[1], a[0]] }, { now: END('2026-11-11') });
  assert.deepEqual(shuffled.a.days, sorted.a.days);
  assert.deepEqual(shuffled.a.events.map((e) => e.points), [8, 3, 1]);
});

test('a week shows its points, the LP it closed on, what LP did over it (gained, net, raid), and good weeks in a row', () => {
  const dayRows = [
    { day: 'a1', season: 1, gain: 7, delta: 5, raid: 0, lp: 5, band: 0 }, { day: 'a2', season: 1, gain: 1, delta: -2, raid: 0, lp: 3, band: 0 },
    { day: 'b1', season: 1, gain: 12, delta: 10, raid: 110, lp: 123, band: 3 },
  ];
  const weekOf = (day) => ({ a: 'a9', b: 'b9' })[day[0]];
  const rows = weekRows([{ week: 'a9', score: 120 }, { week: 'b9', score: 0 }], dayRows, { weekOfDay: weekOf });
  assert.deepEqual(rows.map((r) => [r.lp, r.gain, r.delta, r.raid, r.streak, r.zero]), [[3, 8, 3, 0, 1, false], [123, 12, 10, 110, 0, true]]);
});

test('a week of real days: its net change is the sum of its days', () => {
  const days = N(21);
  const rows = play({ ada: days.map((d) => event(d, 1, 20)), ben: days.filter((_, i) => i % 2).map((d) => event(d, 1, 30)), cleo: [] }, { now: END(days.at(-1)) }).ada.days;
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
// outreach lead with bursts. now: Sat 14 Nov 2026 noon Pacific, 36 days in.
function syntheticLedger() {
  let seed = 20261010;
  const rand = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
  const out = { steady: [], rising: [], outreach: [] };
  for (const [i, day] of N(36, '2026-10-10').entries()) {
    for (const [who, count, sizes] of [['steady', 2 + Math.floor(rand() * 3), [1, 3, 8]], ['rising', 1 + Math.floor((i / 36) * 6 * rand()), [1, 3, 3, 8]], ['outreach', rand() < 0.5 ? 0 : 1 + Math.floor(rand() * 3), [1, 1, 5, 15, 40]]]) {
      for (let k = 0; k < count; k++) out[who].push({ at: at(day, 0.5 + rand() * 23), points: sizes[Math.floor(rand() * sizes.length)] });
    }
  }
  return out;
}
const GOLDEN = { shape: [[36, 109], [36, 68], [36, 29]], lp: [164.55, 24.52, 56.66] };
test('golden: a fixed synthetic ledger ends on these LP values under the default rules', () => {
  const now = new Date(Date.parse('2026-11-14T20:00:00Z'));
  const scored = play(syntheticLedger(), { now, from: '2026-10-10' });
  const all = ['steady', 'rising', 'outreach'].map((who) => scored[who]);
  assert.deepEqual(all.map((s) => [s.days.length, s.events.length]), GOLDEN.shape);
  assert.deepEqual(all.map((s) => round(s.days.at(-1).lp, 2)), GOLDEN.lp);
});

// An independent check of the same rules: replay the whole roster day by day from first principles (the median from scratch
// at every event), against the scorer.
function reference(ledger, now) {
  const players = Object.keys(ledger), lp = Object.fromEntries(players.map((p) => [p, 0]));
  const all = players.flatMap((p) => ledger[p].map((e) => ({ p, t: new Date(e.at).getTime(), v: e.points }))).filter((e) => e.t <= now.getTime()).sort((a, b) => a.t - b.t);
  for (let day = '2026-10-10'; dayStart(day) < now.getTime(); day = addDays(day, 1)) {
    const end = END(day).getTime(), today = Object.fromEntries(players.map((p) => [p, 0])), last = { ...today };
    const median = () => { const v = Object.values(today).sort((a, b) => a - b), m = v.length >> 1; return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2; };
    for (const e of all.filter((x) => x.t >= dayStart(day) && x.t < end)) {
      today[e.p] = Math.max(0, today[e.p] + e.v);
      const now_ = f(today[e.p] - median());
      lp[e.p] = Math.max(0, lp[e.p] + now_ - last[e.p]); last[e.p] = now_;
    }
    if (end <= now.getTime()) for (const p of players) lp[p] = Math.max(0, lp[p] + f(today[p] - median()) - last[p]);
  }
  return lp;
}
test('the scorer agrees with a from-scratch replay of the rules', () => {
  const ledger = syntheticLedger(), now = new Date(Date.parse('2026-11-14T20:00:00Z'));
  const scored = play(ledger, { now, from: '2026-10-10' }), plain = reference(ledger, now);
  for (const who of Object.keys(ledger)) assert.ok(Math.abs(scored[who].days.at(-1).lp - plain[who]) < 1e-9, `${who}: ${scored[who].days.at(-1).lp} vs ${plain[who]}`);
});
