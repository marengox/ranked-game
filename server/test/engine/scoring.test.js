import './helpers.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreRoster, duel, stake, weekRows, rankIndex, standings, bandIndex, nextRank, TEAMMATES, TEAMMATES_TITLE } from '../../src/engine/scoring.js';
import { DEFAULT_RULES, RULES, setRules, checkRules } from '../../src/engine/rules.js';
import { addDays, closeInstant, weekOfDay } from '../../src/engine/weeks.js';

// A game day runs from 16:00 Pacific the day before to 16:00 Pacific on its date. hour: hours after the day opened (0 to 24).
const dayStart = (day) => closeInstant(addDays(day, -1)).getTime();
const at = (day, hour = 12) => new Date(dayStart(day) + hour * 3_600_000);
const event = (day, hour, points, extra = {}) => ({ at: at(day, hour), points, ...extra });
const END = (day) => closeInstant(day); // the moment a day closes
const round = (x, places = 2) => Math.round(x * 10 ** places) / 10 ** places;
const close = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg ?? ''} ${a} vs ${b}`);
const N = (n, from = '2026-11-02') => Array.from({ length: n }, (_, i) => addDays(from, i)); // n consecutive days from a Monday
// One duel with the default rules, unweighted (Δ = 0): won by d > 0 pays g(d) = s · ln(1 + d ÷ p), lost costs λ · g(|d|).
const g = (d) => RULES.scale * Math.log(1 + Math.abs(d) / RULES.par);
const D = (d) => (d > 0 ? g(d) : d < 0 ? -RULES.duelLossWeight * g(d) : 0);
const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
// A player's value against the points of the teammates (unweighted): the mean of their duels.
const V = (mine, others) => mean(others.map((o) => D(mine - o)));
// A match: { id: events } scored together as one roster. Returns { id: { days, events } }.
const play = (roster, options = {}) => scoreRoster(Object.entries(roster).map(([id, events]) => ({ id, events })), options);
const DAY = '2026-11-10'; // a Tuesday
// A player's own event lines, and their teammates' progress lines.
const own = (events) => events.filter((e) => e.kind !== TEAMMATES);
const drifts = (events) => events.filter((e) => e.kind === TEAMMATES);

test('the rules: duels with s, p, a loss weight and an MMR weighting; the multiplier and older models are gone', () => {
  assert.deepEqual([RULES.scale, RULES.par, RULES.duelK, RULES.duelLossWeight, RULES.mmrScale, RULES.mmrHalfLife, RULES.placement], [180, 60, 0.5, 0.5, 60, 28, 14]);
  for (const gone of ['mmrWeight', 'margin', 'mmrDailyCap', 'targetScale', 'formSpan', 'formMin', 'formMax']) assert.ok(!(gone in RULES), gone);
  // Rules saved under older models still carry their parameters (the rank multiplier's weight, the deal cooldown): dropped on load.
  const before = RULES;
  setRules({ ...DEFAULT_RULES, margin: 0.5, formSpan: 40, dealCooldownDays: 30, mmrWeight: 1 });
  for (const gone of ['margin', 'formSpan', 'dealCooldownDays', 'mmrWeight']) assert.ok(!(gone in RULES), gone);
  // Rules saved before the duels show the duels' defaults.
  const { duelK, duelLossWeight, mmrScale, ...old } = DEFAULT_RULES;
  setRules(old);
  assert.deepEqual([RULES.duelK, RULES.duelLossWeight, RULES.mmrScale], [0.5, 0.5, 60]);
  setRules(before);
  // Validation: the new keys are numbers of at least 0, and mmrScale divides.
  assert.equal(checkRules(DEFAULT_RULES), null);
  assert.match(checkRules({ ...DEFAULT_RULES, duelK: -1 }), /duelK/);
  assert.match(checkRules({ ...DEFAULT_RULES, duelLossWeight: 'half' }), /duelLossWeight/);
  assert.match(checkRules(old), /duelK/);
  assert.match(checkRules({ ...DEFAULT_RULES, mmrScale: 0 }), /mmrScale/);
  assert.equal(checkRules({ ...DEFAULT_RULES, duelK: 0, duelLossWeight: 0 }), null, '0 turns the weighting and losses off');
});

test('a duel: won pays s · ln(1 + d ÷ p), lost costs λ times as much, level is 0, with diminishing returns', () => {
  assert.equal(duel(0), 0);
  close(stake(15), 180 * Math.log(1.25));
  close(duel(15), stake(15));
  close(duel(-15), -0.5 * stake(15), 'losses count half');
  assert.ok(duel(40) - duel(30) < duel(10) - duel(0), 'one enormous day cannot swing LP without limit');
  close(duel(10, {}, { ...RULES, scale: 40, par: 5 }), 40 * Math.log(3));
  close(duel(-10, {}, { ...RULES, duelLossWeight: 1 }), -duel(10), 'a loss weight of 1 mirrors the win');
});

test('a duel against a stronger player pays more and costs less; against a weaker one the reverse; k = 0 ignores strength', () => {
  const k = RULES.duelK;
  // Δ = (their MMR − mine) ÷ mmrScale: +1 is a teammate one MMR scale stronger
  close(duel(20, { delta: 1 }), stake(20) * Math.exp(k));
  close(duel(-20, { delta: 1 }), -0.5 * stake(20) * Math.exp(-k));
  close(duel(20, { delta: -1 }), stake(20) * Math.exp(-k));
  close(duel(-20, { delta: -1 }), -0.5 * stake(20) * Math.exp(k));
  assert.ok(duel(20, { delta: 1 }) > duel(20) && duel(20) > duel(20, { delta: -1 }));
  assert.ok(Math.abs(duel(-20, { delta: 1 })) < Math.abs(duel(-20)) && Math.abs(duel(-20)) < Math.abs(duel(-20, { delta: -1 })));
  close(duel(20, { delta: 1, k: 0 }), stake(20));
  close(duel(20, { delta: 1, k: 2 }), stake(20) * Math.exp(2));
  assert.equal(duel(0, { delta: 3 }), 0, 'a draw is 0 whoever it is against');
});

test('every player duels every teammate, those on zero included: the day is the mean of the duels', () => {
  const { ada, ben, cleo } = play({ ada: [event(DAY, 3, 8)], ben: [], cleo: [] }, { now: END(DAY) });
  close(ada.events[0].gain, D(8), 'two duels won by 8');
  close(ada.days[0].lp, D(8));
  // the two on zero each lose one duel by 8 and draw the other, but LP never goes below 0
  assert.deepEqual([ben.days[0].lp, cleo.days[0].lp, ben.days[0].close], [0, 0, 0]);
  // two of three working (a raid the day before lifts everyone clear of the floor): everyone's duels with everyone
  const two = play({ ada: [event(DAY, 3, 8)], ben: [event(DAY, 4, 3)], cleo: [] }, { from: '2026-11-09', raidDays: ['2026-11-09'], now: END(DAY) });
  const net = (p) => p.days[1].lp - p.days[0].lp;
  close(net(two.ada), V(8, [3, 0]));
  close(net(two.ben), V(3, [8, 0]), 'one lost (by 5, at half), one won (by 3)');
  close(net(two.cleo), V(0, [8, 3]));
  assert.ok(net(two.cleo) < 0 && net(two.ada) > net(two.ben));
  // the median is still kept (hidden) for MMR
  assert.equal(two.ada.days[1].median, 3);
});

test('a roster of one has nobody to duel', () => {
  const { ada } = play({ ada: [event(DAY, 1, 30)] }, { now: END(DAY) });
  assert.deepEqual([ada.days[0].gain, ada.days[0].close, ada.days[0].lp], [0, 0, 0]);
});

test('points add up linearly with no cap, and each event line is the change in the duels since the previous one', () => {
  const tasks = Array.from({ length: 10 }, (_, i) => event(DAY, 1 + i, 3));
  const { ada } = play({ ada: tasks, ben: [], cleo: [] }, { now: END(DAY) });
  assert.equal(ada.days[0].points, 30);
  close(ada.days[0].lp, D(30), 'the day is the duels on all its points, with nothing capped');
  ada.events.forEach((e, i) => close(e.gain, D(3 * (i + 1)) - D(3 * i), `event ${i}`));
});

test('event lines and the close line add up to the day\'s final value', () => {
  // ada banks LP the day before, so no line on DAY touches the floor
  const roster = { ada: [event('2026-11-09', 1, 90), event(DAY, 1, 8), event(DAY, 9, 2), event(DAY, 15, 1)], ben: [event('2026-11-09', 1, 30), event(DAY, 2, 6), event(DAY, 20, 20)], cleo: [event(DAY, 3, 4)] };
  const { ada, ben, cleo } = play(roster, { now: END(DAY) });
  for (const [p, mine, others] of [[ada, 11, [26, 4]], [ben, 26, [11, 4]]]) {
    const day = p.days[1], events = p.events.filter((e) => e.day === DAY);
    close(own(events).reduce((a, e) => a + e.gain, 0), day.gain);
    close(drifts(events).reduce((a, e) => a + e.gain, 0), day.drift);
    close(day.gain + day.drift + day.close, V(mine, others));
    close(day.lp - p.days[0].lp, V(mine, others));
  }
  close(cleo.days[1].delta, Math.max(-cleo.days[0].lp, V(4, [11, 26])));
});

test('on each event LP moves to the duels of that moment; what teammates did since is its own line, never the event\'s', () => {
  // ada scores 8; then ben and cleo score 12 each; then ada scores 2 more
  const roster = { ada: [event('2026-11-09', 1, 90), event(DAY, 1, 8), event(DAY, 9, 2)], ben: [event(DAY, 2, 12)], cleo: [event(DAY, 3, 12)] };
  const { ada } = play(roster, { now: at(DAY, 10) });
  const [first, drift, second] = ada.events.filter((e) => e.day === DAY);
  close(first.gain, V(8, [0, 0]));
  assert.deepEqual([drift.kind, drift.title, drift.at, drift.ref], [TEAMMATES, TEAMMATES_TITLE, second.at, second.ref ?? null]);
  close(drift.gain, V(8, [12, 12]) - V(8, [0, 0]), 'teammates caught up: the drop is theirs');
  assert.ok(drift.gain < 0);
  close(second.gain, V(10, [12, 12]) - V(8, [12, 12]), 'the event line is only what the event did');
  assert.ok(second.gain > 0);
  close(drift.lp, first.lp + drift.gain);
  close(second.lp, drift.lp + second.gain);
  close(second.lp - first.lp, V(10, [12, 12]) - V(8, [0, 0]), 'together they move what one line did');
  close(ada.days[1].drift, drift.gain);
  close(ada.days[1].gain, first.gain + second.gain);
});

test('a teammate scoring before a player\'s first event of the day is a teammates\' progress line, not a loss on the event', () => {
  const roster = { ada: [event('2026-11-09', 1, 90), event(DAY, 5, 3)], ben: [event('2026-11-09', 1, 30), event(DAY, 1, 20)], cleo: [event('2026-11-09', 1, 30)] }; // ada banks LP the day before
  const { ada } = play(roster, { now: END(DAY) });
  const [drift, line] = ada.events.filter((e) => e.day === DAY);
  assert.equal(drift.kind, TEAMMATES);
  close(drift.gain, V(0, [20, 0]));
  assert.ok(drift.gain < 0);
  close(line.gain, V(3, [20, 0]) - V(0, [20, 0]));
  assert.ok(line.gain > 0, 'an event with points never shows a loss');
  const day = ada.days[1];
  close(day.drift + day.gain + day.close, V(3, [20, 0]));
  close(day.delta, V(3, [20, 0]));
});

test('no teammates\' progress line when teammates did nothing since the player\'s last event', () => {
  // ben works only after ada's last event: his work reaches ada at the close, as before
  const { ada } = play({ ada: [event(DAY, 1, 8), event(DAY, 3, 4)], ben: [event(DAY, 6, 5)], cleo: [] }, { now: END(DAY) });
  assert.equal(drifts(ada.events).length, 0);
  assert.equal(ada.days[0].drift, 0);
  // and nobody else working at all
  const solo = play({ ada: [event(DAY, 1, 8), event(DAY, 3, 4)], ben: [], cleo: [] }, { now: END(DAY) }).ada;
  assert.equal(drifts(solo.events).length, 0);
  assert.equal(solo.days[0].drift, 0);
});

test('near the floor the two lines move exactly what one line did, never below 0, and the work still shows', () => {
  // ada starts the day on little LP; teammates' work would take more than she has, then her event lifts her
  const roster = { ada: [event(DAY, 1, 1), event(DAY, 9, 6)], ben: [event(DAY, 2, 30)], cleo: [event(DAY, 3, 30)] };
  const { ada } = play(roster, { now: END(DAY) });
  const [first, second, drift] = ada.events;
  // listed first, teammates' progress would take everything and leave her work at 0: the event's line goes first instead
  close(second.gain, V(7, [30, 30]) - V(1, [30, 30]), 'the event line is what the event added');
  assert.ok(second.gain > 0);
  close(second.lp, first.lp + second.gain);
  assert.deepEqual([drift.kind, drift.after], [TEAMMATES, true]);
  close(drift.lp, Math.max(0, first.lp + V(7, [30, 30]) - V(1, [0, 0])), 'LP is where one combined line put it');
  close(drift.gain, drift.lp - second.lp);
  assert.ok(drift.gain < 0 && drift.lp >= 0);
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

test('the close line settles the day at its final duels, as of the cutoff', () => {
  const roster = { ada: [event(DAY, 1, 8)], ben: [event(DAY, 5, 20)], cleo: [event(DAY, 7, 12)] };
  const { ada, ben, cleo } = play(roster, { now: END(DAY) });
  close(ben.days[0].gain + ben.days[0].drift + ben.days[0].close, V(20, [8, 12]));
  close(cleo.days[0].gain + cleo.days[0].drift + cleo.days[0].close, Math.max(0, V(12, [8, 20])) - 0 + Math.min(0, 0));
  // ada was ahead when she scored; the close would take her below 0, but LP stops at 0 and the line shows what it took
  close(ada.days[0].gain, V(8, [0, 0]));
  close(ada.days[0].close, -V(8, [0, 0]));
  assert.equal(ada.days[0].lp, 0);
  // with LP to spare, the same day ends exactly at its duels
  const banked = play({ ada: [event('2026-11-09', 1, 90), ...roster.ada], ben: roster.ben, cleo: roster.cleo }, { now: END(DAY) }).ada;
  close(banked.days[1].lp - banked.days[0].lp, V(8, [20, 12]));
  close(banked.days[1].delta, V(8, [20, 12]));
  // the close is visible as of the cutoff, not before
  assert.equal(play(roster, { now: new Date(END(DAY).getTime() - 1) }).ben.days[0].close, 0);
});

test('a player with no events gets one close line: the duels they lost on zero', () => {
  const { cleo } = play({ ada: [event('2026-11-09', 1, 30), event(DAY, 1, 8)], ben: [event(DAY, 2, 8)], cleo: [event('2026-11-09', 2, 90)] }, { now: END(DAY) });
  const day = cleo.days[1];
  assert.equal(day.n, 0);
  assert.equal(day.gain, 0);
  close(day.close, V(0, [8, 8]));
  close(day.lp - cleo.days[0].lp, V(0, [8, 8]));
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

test('weekends are played: weekend work wins duels, and a day nobody works costs nothing', () => {
  const saturday = '2026-11-07', sunday = '2026-11-08';
  const { ada, ben } = play({ ada: [event('2026-11-06', 1, 30), event(saturday, 2, 5)], ben: [event('2026-11-06', 1, 30)], cleo: [event('2026-11-06', 1, 30)] }, { raidDays: ['2026-11-06'], now: END(sunday) });
  const day = (rows, d) => rows.days.find((r) => r.day === d);
  close(day(ada, saturday).delta, V(5, [0, 0]));
  close(day(ben, saturday).delta, V(0, [5, 0]), 'resting loses only the duel with the one who worked');
  assert.equal(day(ben, sunday).delta, 0);
  assert.equal(day(ada, sunday).delta, 0);
});

test('take-backs and 0-point rows: points never go below 0 and a 0-point row moves nothing', () => {
  const { ada } = play({ ada: [event(DAY, 1, 8), event(DAY, 2, 0), event(DAY, 3, -8), event(DAY, 4, -50)], ben: [], cleo: [] }, { now: at(DAY, 5) });
  assert.deepEqual(ada.events.map((e) => round(e.gain, 6)), [round(D(8), 6), 0, round(-D(8), 6), 0]);
  assert.equal(ada.days[0].points, 0);
});

test('only players on the roster that day are dueled: former players count on the days they played', () => {
  const score = (active) => scoreRoster([
    { id: 'ada', events: [event('2026-11-09', 1, 90), event(DAY, 1, 8)] }, { id: 'ben', events: [event('2026-11-09', 1, 90), event(DAY, 2, 8)] },
    { id: 'gone', active, events: [event('2026-11-09', 1, 8)] }, { id: 'idle', active, events: [] },
  ], { now: END(DAY) });
  const off = score(false);
  assert.equal(off.ada.days.at(-1).delta, 0, 'the idle former players are not dueled: ada only draws with ben');
  assert.equal(off.ada.days.at(-1).median, 8);
  close(off.gone.days[0].delta, Math.max(0, V(8, [90, 90])) || 0);
  assert.equal(off.idle.days.every((d) => d.delta === 0), true, 'and an idle former player has no match');
  close(score(true).ada.days.at(-1).delta, V(8, [8, 0, 0]), 'active players on zero are dueled');
  // the admin's plays-from and plays-until dates bound an active player's days on zero
  const dated = scoreRoster([{ id: 'ada', events: [event(DAY, 1, 8)] }, { id: 'new', from: addDays(DAY, 1), events: [] }, { id: 'left', until: addDays(DAY, -1), events: [] }], { now: END(DAY) });
  assert.equal(dated.ada.days.at(-1).lp, 0, 'alone on the roster: nobody to duel');
  close(scoreRoster([{ id: 'ada', events: [event(DAY, 1, 8)] }, { id: 'new', from: DAY, events: [] }], { now: END(DAY) }).ada.days.at(-1).lp, D(8));
});

test('an away player (PTO) has no duels: out of everyone\'s duels, and no LP change', () => {
  const roster = [{ id: 'ada', events: [event('2026-11-09', 1, 90), event(DAY, 1, 8)] }, { id: 'ben', events: [event('2026-11-09', 1, 90), event(DAY, 2, 3)] }, { id: 'cleo', events: [event('2026-11-09', 1, 30)] }];
  const { ada, ben, cleo } = scoreRoster(roster, { now: END(DAY), away: (player, day) => player === 'cleo' && day === DAY });
  close(ada.days.at(-1).delta, D(5), 'ada duels ben only');
  close(ben.days.at(-1).delta, D(-5));
  assert.equal(cleo.days.at(-1).delta, 0);
  assert.equal(cleo.days.at(-1).away, true);
  assert.equal(cleo.days.at(-1).lp, cleo.days[0].lp);
  // were cleo there on zero, she would be a duel won by both
  const present = scoreRoster(roster, { now: END(DAY) });
  close(present.ada.days.at(-1).delta, V(8, [3, 0]));
});

// ---- MMR ----
// Five players with a season-1 history that orders their MMR ada > ben > cleo > dan > eve (daily gaps +20, +10, 0, −10, −20;
// eve's rows are 0-point work, so she has played).
// Season 2 starts on 2026-11-07 with every LP back at 0. Placement is off, so the duels are weighted at once.
const MMR_RULES = { ...RULES, placement: 0 };
const K = MMR_RULES.duelK;
const seasonTwo = (day) => (day < '2026-11-07' ? 1 : 2);
const history = { ada: 40, ben: 30, cleo: 20, dan: 10, eve: 0 };
const ladder = (extra = {}) => Object.entries(history).map(([id, pts]) => ({ id, events: [...N(5).map((d) => event(d, 1, pts)), ...(extra[id] ?? [])] }));
// The weighted value of `id` on day row index i of `out`: its duels at the given points, with the MMR each day row ran on.
const weighted = (out, id, day, points, k = K) => {
  const row = (p) => out[p].days.find((d) => d.day === day);
  const others = Object.keys(points).filter((p) => p !== id);
  return mean(others.map((o) => duel(points[id] - points[o], { delta: (row(o).mmr - row(id).mmr) / RULES.mmrScale, k })));
};

test('MMR is a moving average of daily gaps to the median with a 28-day half-life', () => {
  // ada is 30 ahead on day one, then everyone is level for 28 days
  const days = N(29);
  const alpha = 1 - 2 ** (-1 / 28);
  const out = play({ ada: [event(days[0], 1, 30), ...days.slice(1).map((d) => event(d, 1, 5))], ben: days.slice(1).map((d) => event(d, 1, 5)), cleo: [] }, { rules: MMR_RULES, now: END(days.at(-1)) });
  // a day row carries the MMR it ran on (from before its close): 0 on the first day, then the first gap's share
  assert.equal(out.ada.days[0].mmr, 0);
  close(out.ada.days[1].mmr, alpha * 30);
  assert.equal(out.ben.days[1].mmr, 0, 'the median of 30, 0 and 0 is 0: ben was on it');
  // twenty-eight level days later it has halved
  const after = play({ ada: [event(days[0], 1, 30), ...days.slice(1).map((d) => event(d, 1, 5))], ben: days.slice(1).map((d) => event(d, 1, 5)), cleo: days.slice(1).map((d) => event(d, 1, 5)) }, { rules: MMR_RULES, now: END(addDays(days.at(-1), 1)) });
  close(after.ada.days.at(-1).mmr, alpha * 30 / 2);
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

test('beating weaker players pays less, beating stronger ones pays more: each duel weighted by exp(k · Δ)', () => {
  // on the first day of season 2 ada (the strongest) and eve (the weakest) each score 10 while the rest stay on 0
  const extra = { ada: [event('2026-11-07', 1, 10)], eve: [event('2026-11-07', 2, 10)] };
  const out = scoreRoster(ladder(extra), { rules: MMR_RULES, seasonOf: seasonTwo, now: END('2026-11-07') });
  const points = { ada: 10, ben: 0, cleo: 0, dan: 0, eve: 10 };
  const [ada, eve] = [out.ada.days.at(-1).delta, out.eve.days.at(-1).delta];
  close(ada, weighted(out, 'ada', '2026-11-07', points));
  close(eve, weighted(out, 'eve', '2026-11-07', points));
  // the same three won duels (by 10) and one draw: unweighted they would pay the same
  const plain = V(10, [0, 0, 0, 10]);
  assert.ok(ada < plain && plain < eve, `${ada} < ${plain} < ${eve}`);
  // k is the admin's: 0 switches the weighting off
  const off = scoreRoster(ladder(extra), { rules: { ...MMR_RULES, duelK: 0 }, seasonOf: seasonTwo, now: END('2026-11-07') });
  close(off.ada.days.at(-1).delta, plain);
  close(off.eve.days.at(-1).delta, plain);
});

test('losing to weaker players costs more, losing to stronger ones costs less: exp(−k · Δ) on the loss weight', () => {
  // a raid lifts everyone to the same LP on day one of season 2; on day two ada and eve do nothing while the rest score 10
  const extra = { ben: [event('2026-11-08', 1, 10)], cleo: [event('2026-11-08', 1, 10)], dan: [event('2026-11-08', 1, 10)] };
  const out = scoreRoster(ladder(extra), { rules: MMR_RULES, seasonOf: seasonTwo, raidDays: ['2026-11-07'], now: END('2026-11-08') });
  const points = { ada: 0, ben: 10, cleo: 10, dan: 10, eve: 0 };
  const [adaDay, eveDay] = [out.ada.days.at(-1), out.eve.days.at(-1)];
  close(adaDay.close, weighted(out, 'ada', '2026-11-08', points));
  close(eveDay.close, weighted(out, 'eve', '2026-11-08', points));
  const plain = V(0, [10, 10, 10, 0]);
  assert.ok(adaDay.close < plain && plain < eveDay.close, 'ada lost to weaker players, eve to stronger ones');
  // the weighting is per duel: ada against dan alone
  const delta = (out.dan.days.at(-1).mmr - adaDay.mmr) / RULES.mmrScale;
  assert.ok(delta < 0);
  close(duel(-10, { delta }), -RULES.duelLossWeight * g(10) * Math.exp(-K * delta));
});

test('a placing day duels unweighted (k = 0) while MMR keeps updating', () => {
  const extra = { ada: [event('2026-11-07', 1, 10)] };
  const { ada } = scoreRoster(ladder(extra), { rules: { ...RULES, placement: 30 }, seasonOf: seasonTwo, now: END('2026-11-07') });
  assert.equal(ada.days.at(-1).placing, true);
  close(ada.events.at(-1).gain, V(10, [0, 0, 0, 0]));
  assert.ok(ada.days.at(-1).mmr > 0);
});

test('an away day (PTO) does not move MMR', () => {
  const days = N(3);
  const roster = [{ id: 'ada', events: [event(days[0], 1, 30)] }, { id: 'ben', events: days.map((d) => event(d, 1, 10)) }, { id: 'cleo', events: [] }];
  const { ada } = scoreRoster(roster, { rules: MMR_RULES, now: END(days[2]), away: (player, day) => player === 'ada' && day === days[1] });
  assert.equal(ada.days[2].mmr, ada.days[1].mmr);
});

test('at launch MMR starts from the old hidden level, rescaled to gap units; before it the duels are unweighted', () => {
  // the old level: the mean of a player's first placement days of points, then a moving average of the day's points, a
  // day counting at most 30. Steady players keep a level equal to their daily points (dan's 50 counts as 30).
  const launch = '2026-11-25';
  const before = N(23); // 2026-11-02 to 2026-11-24
  const steady = { ada: 10, ben: 20, cleo: 0, dan: 50 };
  const roster = Object.entries(steady).map(([id, pts]) => ({ id, events: pts ? before.map((d) => event(d, 1, pts)) : [] }));
  const out = scoreRoster(roster, { launch, now: END(launch) });
  // rescaled to gap units: the level minus the roster's median level (median of 10, 20, 0, 30 is 15)
  const seed = Object.fromEntries(Object.keys(steady).map((id) => [id, out[id].days.find((d) => d.day === launch).mmr]));
  assert.deepEqual(Object.fromEntries(Object.entries(seed).map(([id, v]) => [id, round(v, 6)])), { ada: -5, ben: 5, cleo: -15, dan: 15 });
  assert.ok(out.ada.days.filter((d) => d.day < launch).every((d) => d.mmr == null), 'no MMR before launch');
  // before launch the duels are unweighted, even past placement
  const flat = scoreRoster(roster, { launch, rules: { ...RULES, duelK: 0 }, now: END(before.at(-1)) });
  for (const id of Object.keys(steady)) assert.equal(out[id].days.find((d) => d.day === before.at(-1)).lp, flat[id].days.at(-1).lp);
});

test('attendance penalties are flat and separate: not points, not in the duels, and never below 0', () => {
  const late = (day, hour, points) => event(day, hour, points, { kind: 'attendance' });
  const { ada } = play({ ada: [event(DAY, 1, 8), late(DAY, 2, -0.5), late(DAY, 3, -50), late(DAY, 4, 5)], ben: [], cleo: [] }, { now: END(DAY) });
  const [work, small, big, positive] = ada.events;
  close(work.gain, D(8));
  assert.equal(small.gain, -0.5);
  close(big.gain, -(D(8) - 0.5), 'a penalty takes only what is left');
  assert.equal(positive.gain, 0);
  assert.equal(ada.days[0].points, 8);
  assert.equal(ada.days[0].lp, 0);
  close(ada.days[0].penalty, -D(8));
  assert.equal(ada.days[0].close, 0, 'the close squares the work, not the penalties');
});

test('LP starts each season at 0, and MMR weights the duels once placement is over', () => {
  const seasonOf = (day) => (day < '2026-11-08' ? 1 : 2);
  const out = play({ ada: N(10).map((d) => event(d, 1, 8)), ben: [] }, { rules: MMR_RULES, seasonOf, now: END(N(10).at(-1)) });
  const firstOfTwo = out.ada.days.find((d) => d.season === 2);
  // ada's MMR carried over, above ben's: beating the weaker ben pays less than the plain duel
  close(firstOfTwo.lp, weighted(out, 'ada', firstOfTwo.day, { ada: 8, ben: 0 }));
  assert.ok(firstOfTwo.lp < D(8));
});

// ---- Placement ----
// Placement (rules.placement game days) is the first days of every season, a new player's first days from their first work
// event, and the first days from the launch of 1.0. It is normal play with the duels unweighted (k = 0).

test('placement is the first days of every season, for everyone', () => {
  const rules = { ...RULES, placement: 3 };
  const seasonOf = (day) => (day < '2026-11-08' ? 1 : 2);
  const { ada, ben } = play({ ada: N(10).map((d) => event(d, 1, 8)), ben: [event('2026-11-02', 1, 1)] }, { rules, seasonOf, now: END(N(10).at(-1)) });
  const flags = [true, true, true, false, false, false, true, true, true, false];
  assert.deepEqual(ada.days.map((d) => d.placing), flags);
  assert.deepEqual(ben.days.map((d) => d.placing), flags, 'a veteran places again at the start of every season');
});

test('placement duels unweighted and losses still apply', () => {
  // as in the losses test above: a raid lifts everyone to the same LP on day one of season 2; on day two ada and eve do
  // nothing while the rest score 10. In placement their losses are the plain duels, whoever they lost to.
  const extra = { ben: [event('2026-11-08', 1, 10)], cleo: [event('2026-11-08', 1, 10)], dan: [event('2026-11-08', 1, 10)] };
  const options = { rules: { ...RULES, placement: 3 }, seasonOf: seasonTwo, raidDays: ['2026-11-07'], now: END('2026-11-08') };
  const { ada, eve } = scoreRoster(ladder(extra), options);
  const [adaDay, eveDay] = [ada.days.at(-1), eve.days.at(-1)];
  assert.equal(adaDay.placing, true);
  assert.ok(adaDay.mmr > 0 && eveDay.mmr < 0, 'MMR keeps running through placement');
  const plain = V(0, [10, 10, 10, 0]);
  close(adaDay.close, plain);
  close(eveDay.close, plain);
  close(adaDay.lp, RULES.raid + plain);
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
  // a steady roster plays until launch; from launch on ada scores 40 a day, well above her old level
  const launch = '2026-11-25';
  const before = N(23); // 2026-11-02 to 2026-11-24
  const after = N(16, launch); // 2026-11-25 to 2026-12-10
  const steady = { ada: 10, ben: 20, cleo: 0, dan: 50 };
  const roster = Object.entries(steady).map(([id, pts]) => ({ id, events: [...before.map((d) => event(d, 1, pts)), ...after.map((d) => event(d, 1, id === 'ada' ? 40 : pts))] })); // cleo's rows are 0-point work
  const out = scoreRoster(roster, { launch, now: END(after.at(-1)) });
  const flat = scoreRoster(roster, { launch, rules: { ...RULES, duelK: 0 }, now: END(after.at(-1)) });
  const row = (id, day) => out[id].days.find((d) => d.day === day);
  const end = addDays(launch, RULES.placement); // the first day after placement
  assert.ok(row('dan', addDays(launch, -1)).lp > 0);
  for (const id of Object.keys(steady)) {
    // no reset: launch day starts from the LP the day before closed on
    const first = row(id, launch), prev = row(id, addDays(launch, -1));
    close(first.lp, Math.max(0, prev.lp + first.delta), id);
    // every veteran places for the two weeks from launch, unweighted, and then not
    assert.equal(prev.placing, false, id);
    assert.ok(out[id].days.filter((d) => d.day >= launch && d.day < end).every((d) => d.placing), id);
    assert.equal(row(id, end).placing, false, id);
    for (const d of out[id].days.filter((x) => x.day < end)) assert.equal(d.lp, flat[id].days.find((x) => x.day === d.day).lp, `${id} ${d.day}`);
  }
  // without placement ada's launch day would be weighted by the MMR seeded from the old levels
  const unplaced = scoreRoster(roster, { launch, rules: { ...RULES, placement: 0 }, now: END(launch) });
  const points = { ada: 40, ben: 20, cleo: 0, dan: 50 };
  close(unplaced.ada.days.at(-1).delta, weighted(unplaced, 'ada', launch, points));
  assert.notEqual(round(unplaced.ada.days.at(-1).delta, 6), round(row('ada', launch).delta, 6));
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
  close(rows[2].delta, D(8), 'the net change is events, the close and penalties; the raid shows apart');
  close(rows[2].lp, 3 * D(8) + 2 * RULES.raid);
});

test('promotion is immediate, demotion only once more than 5 LP below the floor', () => {
  // a raid lifts ada into Gold; then days of lost duels walk her back down
  const days = N(30);
  const ben = days.map((d) => event(d, 1, 30)), cleo = days.map((d) => event(d, 1, 30));
  const rows = scoreRoster([{ id: 'ada', events: [] }, { id: 'ben', events: ben }, { id: 'cleo', events: cleo }], { raidDays: [days[0]], now: END(days.at(-1)) }).ada.days;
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

test('the input order does not matter, and the same input scores the same', () => {
  const a = [event(DAY, 2, 8), event(DAY, 5, 3), event('2026-11-11', 1, 1)], b = [event(DAY, 3, 4)];
  const sorted = play({ a, b }, { now: END('2026-11-11') });
  const shuffled = play({ b, a: [a[2], a[1], a[0]] }, { now: END('2026-11-11') });
  assert.deepEqual(shuffled.a.days, sorted.a.days);
  assert.deepEqual(own(shuffled.a.events).map((e) => e.points), [8, 3, 1]);
  assert.deepEqual(shuffled.a.events, sorted.a.events);
  const ledger = syntheticLedger(), now = new Date(Date.parse('2026-11-14T20:00:00Z'));
  assert.deepEqual(play(ledger, { now, from: '2026-10-10' }), play(ledger, { now, from: '2026-10-10' }));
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

test('place goes by LP; nobody scored yet is at 0 and placing', () => {
  const day = (lp, placing = false) => ({ lp, band: bandIndex(lp), atRisk: false, placing });
  const result = standings([{ name: 'A', days: [day(1200)] }, { name: 'B', days: [day(1300)] }, { name: 'C', days: [day(2900)] }, { name: 'D', days: [] }]);
  assert.deepEqual(result.map((p) => p.name), ['C', 'B', 'A', 'D']);
  assert.equal(result[0].rankName, 'Challenger');
  assert.equal(result[3].rating, 0);
  assert.equal(result[3].rankName, 'Wood');
  assert.equal(result[3].placing, true);
  assert.equal(result[0].placing, false);
  assert.equal(standings([{ name: 'E', days: [day(10, true)] }])[0].placing, true);
});

test('the next rank: the LP gap', () => {
  assert.deepEqual(nextRank(1920, 4), { rank: 5, rankName: 'Platinum', floor: 2000, gap: 80 });
  assert.deepEqual(nextRank(200, 0), { rank: 1, rankName: 'Iron', floor: 400, gap: 200 });
  assert.equal(nextRank(2900, 6).gap, 0);
  assert.equal(nextRank(2900, 7), null);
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
const GOLDEN = { shape: [[36, 109], [36, 68], [36, 29]], lp: [583.22, 83.18, 279.65] };
test('golden: a fixed synthetic ledger ends on these LP values under the default rules', () => {
  const now = new Date(Date.parse('2026-11-14T20:00:00Z'));
  const scored = play(syntheticLedger(), { now, from: '2026-10-10' });
  const all = ['steady', 'rising', 'outreach'].map((who) => scored[who]);
  assert.deepEqual(all.map((s) => [s.days.length, own(s.events).length]), GOLDEN.shape);
  assert.deepEqual(all.map((s) => round(s.days.at(-1).lp, 2)), GOLDEN.lp);
});

// An independent check of the same rules: replay the whole roster day by day from first principles (every duel from scratch
// at every event, MMR from the medians at the closes, placement for the season's and each player's first days), against
// the scorer.
function reference(ledger, now) {
  const players = Object.keys(ledger), lp = Object.fromEntries(players.map((p) => [p, 0])), mmr = Object.fromEntries(players.map((p) => [p, 0]));
  const all = players.flatMap((p) => ledger[p].map((e) => ({ p, t: new Date(e.at).getTime(), v: e.points }))).filter((e) => e.t <= now.getTime()).sort((a, b) => a.t - b.t);
  const firstWork = Object.fromEntries(players.map((p) => [p, all.filter((e) => e.p === p).map((e) => e.t).sort((a, b) => a - b)[0]]));
  const firstDay = (p) => (firstWork[p] == null ? null : N(60, '2026-10-01').find((d) => END(d).getTime() > firstWork[p]));
  const alpha = 1 - 2 ** (-1 / RULES.mmrHalfLife);
  const placingUntil = addDays('2026-10-10', RULES.placement);
  const series = Object.fromEntries(players.map((p) => [p, []])), days = Object.fromEntries(players.map((p) => [p, []]));
  for (let day = '2026-10-10'; dayStart(day) < now.getTime(); day = addDays(day, 1)) {
    const end = END(day).getTime(), today = Object.fromEntries(players.map((p) => [p, 0])), last = { ...today }, open = { ...mmr };
    const placing = (p) => day < placingUntil || firstDay(p) == null || day < addDays(firstDay(p), RULES.placement);
    const value = (p) => mean(players.filter((o) => o !== p).map((o) => {
      const d = today[p] - today[o], k = placing(p) ? 0 : RULES.duelK, x = k * (open[o] - open[p]) / RULES.mmrScale;
      return d > 0 ? g(d) * Math.exp(x) : d < 0 ? -RULES.duelLossWeight * g(d) * Math.exp(-x) : 0;
    }));
    for (const e of all.filter((x) => x.t >= dayStart(day) && x.t < end)) {
      today[e.p] = Math.max(0, today[e.p] + e.v);
      const v = value(e.p);
      lp[e.p] = Math.max(0, lp[e.p] + v - last[e.p]); last[e.p] = v;
      if (e.v) series[e.p].push(lp[e.p]);
    }
    if (end <= now.getTime()) {
      for (const p of players) lp[p] = Math.max(0, lp[p] + value(p) - last[p]);
      const v = Object.values(today).sort((a, b) => a - b), m = v.length >> 1, median = v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
      for (const p of players) mmr[p] += alpha * (today[p] - median - mmr[p]);
    }
    for (const p of players) days[p].push(lp[p]);
  }
  return Object.assign(lp, { series, days });
}
// A random roster with take-backs, quiet stretches and big days, so lines hit the floor too.
function randomLedger(seed) {
  const rand = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
  const out = { a: [], b: [], c: [], d: [] };
  for (const day of N(30, '2026-10-10')) {
    for (const who of Object.keys(out)) {
      const count = rand() < 0.3 ? 0 : Math.floor(rand() * 5);
      for (let k = 0; k < count; k++) out[who].push({ at: at(day, 0.5 + rand() * 23), points: rand() < 0.1 ? -Math.ceil(rand() * 8) : [1, 3, 8, 15, 40][Math.floor(rand() * 5)] });
    }
  }
  return out;
}
test('the scorer agrees with a from-scratch replay of the rules', () => {
  const ledger = syntheticLedger(), now = new Date(Date.parse('2026-11-14T20:00:00Z'));
  const scored = play(ledger, { now, from: '2026-10-10' }), plain = reference(ledger, now);
  for (const who of Object.keys(ledger)) assert.ok(Math.abs(scored[who].days.at(-1).lp - plain[who]) < 1e-9, `${who}: ${scored[who].days.at(-1).lp} vs ${plain[who]}`);
});

test('teammates\' progress lines change no LP: the series after every event and every day match the one-line replay', () => {
  const now = new Date(Date.parse('2026-11-08T20:00:00Z'));
  let lines = 0, negative = 0;
  for (const seed of [1, 7, 2026, 31337, 99991]) {
    const ledger = randomLedger(seed), scored = play(ledger, { now, from: '2026-10-10' }), plain = reference(ledger, now);
    for (const who of Object.keys(ledger)) {
      const { events, days } = scored[who];
      // LP after each event: its own line's, or the teammates' line right after it (after: true) at the floor
      const series = events.flatMap((e, i) => (e.kind !== TEAMMATES && e.points ? [events[i + 1]?.after ? events[i + 1].lp : e.lp] : []));
      assert.equal(series.length, plain.series[who].length, `${seed} ${who}`);
      series.forEach((lp, i) => close(lp, plain.series[who][i], `${seed} ${who} event ${i}`));
      assert.equal(days.length, plain.days[who].length);
      days.forEach((d, i) => {
        close(d.lp, plain.days[who][i], `${seed} ${who} ${d.day}`);
        close(d.delta, d.lp - (i ? days[i - 1].lp : 0), `${seed} ${who} ${d.day} delta`);
        close(d.gain + d.drift + d.close + d.penalty, d.delta);
      });
      // each line starts where the previous one ended; an event with points never shows a loss
      let lp = 0, open = null;
      for (const e of events) {
        if (e.day !== open) { open = e.day; const i = days.findIndex((d) => d.day === e.day); lp = i ? days[i - 1].lp : 0; }
        close(e.lp, Math.max(0, lp + e.gain), `${seed} ${who} ${e.at}`);
        assert.ok(e.lp >= 0);
        lp = e.lp;
        if (e.kind === TEAMMATES) { lines += 1; assert.ok(Math.abs(e.gain) > 1e-9); }
        else if (e.points > 0 && e.gain <= 1e-12) negative += 1;
      }
    }
  }
  assert.ok(lines > 100, `teammates' progress lines were exercised (${lines})`);
  assert.equal(negative, 0, 'no event with points shows a loss or nothing, even at the floor');
});
