// PvP on the board: what the ledger turns into (engine/view.js and the replay tool), over a real database.
import test from 'node:test';
import assert from 'node:assert/strict';
import { testStore } from './helpers.js';
import { readBoard, readAgentSummary, publicRules, RECENT_EVENTS, recentEvents } from '../../src/engine/view.js';
import { replay, parseArgs, rulesFrom } from '../../scripts/lp-replay.js';
import { RULES } from '../../src/engine/rules.js';
import { launchDay, loadEngine } from '../../src/engine/config.js';

const merged = (number, at, extra = {}) => ({ repo: 'northwind/bundle', number, player: 'cleo', author: 'cleo-northwind', title: 'PR ' + number, url: 'https://x/' + number, mergedAt: at, isRevert: false, reverts: null, ...extra });
const ruling = (size) => ({ size, summary: 'Does a thing.', reason: 'Because.', promptVersion: 'v1', model: 'm' });
const rule = async (store, number, at, size) => { await store.upsertPr(merged(number, at)); await store.applyRuling('northwind/bundle', number, ruling(size)); };
const player = async (store, now, id) => (await readBoard(store, now)).players.find((p) => p.id === id);
const r2 = (x) => Math.round(x * 100) / 100;

test('LP moves the moment an event is scored, and the board shows it as of the request', async (t) => {
  const { store, clock } = await testStore(t, '2026-11-17T18:00:00Z'); // Tue 10:00 Pacific
  assert.equal((await player(store, clock.at, 'cleo')).rating, 0);
  await rule(store, 1, '2026-11-17T17:00:00Z', 'L');
  const cleo = await player(store, clock.at, 'cleo');
  assert.equal(r2(cleo.rating), 1.3); // 10.4 × ln(1 + 8 ÷ 60): an L, two duels won by 8 with ben and ada on 0
  assert.equal(cleo.today.day, '2026-11-17');
  assert.equal(cleo.today.open, true);
  assert.equal(cleo.today.gain, 1.3);
  assert.equal(cleo.placing, true); // placement starts at a player's first event, even mid-season
  await rule(store, 2, '2026-11-17T17:30:00Z', 'L');
  // the second L: both duels now won by 16
  assert.equal(r2((await player(store, clock.at, 'cleo')).rating), r2(10.4 * Math.log(1 + 16 / 60)));
});

test('the first days of a season are placement, and the board says so; the open day has no close line yet', async (t) => {
  const { store, clock } = await testStore(t, '2026-10-14T18:00:00Z');
  await rule(store, 1, '2026-10-14T17:00:00Z', 'M');
  const cleo = await player(store, clock.at, 'cleo');
  assert.equal(cleo.placing, true);
  assert.equal(cleo.today.placing, true);
  assert.equal(cleo.today.close, 0);
});

test('1.0 opens a placement for everyone, veterans too, from the launch day the admin set', async (t) => {
  const { store, clock } = await testStore(t, '2026-11-10T12:00:00Z', { settings: { 'engine.launchDay': '2026-11-18' } });
  await rule(store, 1, '2026-10-20T18:00:00Z', 'M'); // cleo's first event: her own placement and the season's are long over
  assert.equal((await player(store, clock.at, 'cleo')).placing, false);
  clock.at = new Date('2026-11-24T18:00:00Z');
  const cleo = await player(store, clock.at, 'cleo');
  assert.equal(cleo.placing, true);
  assert.deepEqual(cleo.days.filter((d) => d.day >= '2026-11-16' && d.day <= '2026-11-19').map((d) => d.placing), [false, false, true, true]);
  // two weeks: the last placing day is 2026-12-01
  clock.at = new Date('2026-12-02T18:00:00Z');
  const later = await player(store, clock.at, 'cleo');
  assert.equal(later.days.find((d) => d.day === '2026-12-01').placing, true);
  assert.equal(later.placing, false);
});

test('without a launch day set, 1.0 launches at the first game day after the engine first loads, recorded once', async (t) => {
  const { db } = await testStore(t, '2026-11-17T18:00:00Z', { settings: { 'engine.launchDay': '' } });
  await db.query("DELETE FROM sync_state WHERE key = 'engine:launchDay'"); // as on the first start of 1.0
  await loadEngine(db, { now: new Date('2026-11-17T18:00:00Z') }); // Tue 10:00 Pacific: game day 2026-11-17 is open
  assert.equal(launchDay(), '2026-11-18');
  await loadEngine(db, { now: new Date('2026-12-01T18:00:00Z') });
  assert.equal(launchDay(), '2026-11-18', 'later starts keep the recorded day');
  // the admin's setting wins
  await db.query("UPDATE settings SET value = '\"2026-11-20\"' WHERE key = 'engine.launchDay'");
  await loadEngine(db, { now: new Date('2026-12-01T18:00:00Z') });
  assert.equal(launchDay(), '2026-11-20');
});

test('a PR judged late lands on the game day it is judged, and the closed day it merged on stays as it was', async (t) => {
  const { store, clock } = await testStore(t, '2026-11-17T12:00:00Z');
  const before = await player(store, clock.at, 'cleo');
  const judgedAt = clock.at;
  clock.at = new Date('2026-11-12T20:00:05Z');
  await store.upsertPr(merged(1, '2026-11-12T20:00:00Z')); // Thu 12:00 Pacific, seen as it merged
  clock.at = judgedAt;
  await store.applyRuling('northwind/bundle', 1, ruling('M')); // judged on Tuesday 04:00 Pacific
  const cleo = await player(store, clock.at, 'cleo');
  assert.deepEqual(cleo.days.find((d) => d.day === '2026-11-12'), before.days.find((d) => d.day === '2026-11-12'));
  assert.equal(cleo.days.find((d) => d.day === '2026-11-17').gain, 0.51); // 10.4 × ln(1 + 3 ÷ 60)
  assert.equal(cleo.events[0].at, '2026-11-17T12:00:00.000Z');
  // within its own open day, a ruling keeps the merge time
  clock.at = new Date('2026-11-17T19:00:00Z');
  await store.upsertPr(merged(2, '2026-11-17T18:00:00Z'));
  await store.applyRuling('northwind/bundle', 2, ruling('S'));
  assert.equal((await player(store, clock.at, 'cleo')).events[0].at, '2026-11-17T18:00:00.000Z');
});

test('the board carries each player\'s recent events, newest first, with no points anywhere', async (t) => {
  const { store, clock } = await testStore(t, '2026-11-18T12:00:00Z');
  // each judged as it merges, so it counts at its own time
  for (const [n, at, size] of [[1, '2026-11-16T18:00:00Z', 'S'], [2, '2026-11-17T18:00:00Z', 'L'], [3, '2026-11-17T19:00:00Z', 'none']]) { clock.at = new Date(at); await rule(store, n, at, size); }
  clock.at = new Date('2026-11-17T20:00:00Z');
  await store.recordAutomatic({ prospect: 'acme.com', stage: 'meeting', at: '2026-11-17T20:00:00Z', source: 'calendar', ref: 'm1', title: 'Intro' });
  clock.at = new Date('2026-11-18T12:00:00Z');
  const board = await readBoard(store, clock.at);
  const cleo = board.players.find((p) => p.id === 'cleo'), ada = board.players.find((p) => p.id === 'ada');
  assert.deepEqual(cleo.events.map((e) => [e.kind, e.ref, e.title, e.size, e.lp]), [['pr', 'northwind/bundle#2', 'PR 2', 'L', 1.3], ['pr', 'northwind/bundle#1', 'PR 1', 'S', 0.17]]); // each with both teammates on 0: 10.4 × ln(1 + 8 ÷ 60), 10.4 × ln(1 + 1 ÷ 60)
  // ada's 5-point meeting lands after cleo's 8 that day: a duel lost to cleo by 3 (at half) and one won against ben by 5.
  // She is on 0 LP, so the meeting's line shows what it added (from a duel lost to cleo by 8) and teammates' progress
  // comes after it, taking her to where the one combined line put her.
  const after = (10.4 * Math.log(1 + 5 / 60) - 0.5 * 10.4 * Math.log(1 + 3 / 60)) / 2, before = -0.5 * 10.4 * Math.log(1 + 8 / 60) / 2;
  assert.deepEqual(ada.events.map((e) => [e.kind, e.title, e.stage, e.lp]), [['teammates', "Teammates' progress", undefined, r2(before)], ['outreach', 'acme.com', 'meeting', r2(after - before)]]);
  assert.ok(cleo.events.every((e, i, all) => !i || e.at <= all[i - 1].at));
  const payload = JSON.stringify(board.players.map((p) => ({ days: p.days, events: p.events, today: p.today })));
  assert.doesNotMatch(payload, /"(points|usual|r|excused)":/);
  assert.ok(board.players.every((p) => !('calibrating' in p) && !('excusedWeek' in p)));
});

test('the recent events are the last ' + RECENT_EVENTS + ' of the season', async (t) => {
  const { store, clock } = await testStore(t, '2026-11-18T12:00:00Z');
  for (let n = 1; n <= RECENT_EVENTS + 5; n++) await rule(store, n, new Date(Date.parse('2026-10-20T18:00:00Z') + n * 3_600_000 * 8).toISOString(), 'S');
  const cleo = await player(store, clock.at, 'cleo');
  assert.equal(cleo.events.length, RECENT_EVENTS);
  assert.equal(cleo.events[0].ref, 'northwind/bundle#' + (RECENT_EVENTS + 5));
});

test('a week\'s change is the sum of its days\' net change, and its gain is what events paid', async (t) => {
  const { store, clock } = await testStore(t, '2026-11-18T12:00:00Z');
  for (const [n, day] of [[1, '2026-11-09'], [2, '2026-11-10'], [3, '2026-11-12']]) { clock.at = new Date(day + 'T19:00:00Z'); await rule(store, n, day + 'T18:00:00Z', 'M'); }
  clock.at = new Date('2026-11-18T12:00:00Z');
  const cleo = await player(store, clock.at, 'cleo');
  const week = cleo.weeks.find((w) => w.week === '2026-11-13');
  const days = cleo.days.filter((d) => d.day >= '2026-11-07' && d.day <= '2026-11-13');
  assert.equal(days.length, 7);
  // the week's figures are rounded from the exact sums, the days' each on their own: they agree to a cent or so
  assert.ok(Math.abs(week.delta - days.reduce((s, d) => s + d.delta, 0)) <= 0.015);
  assert.ok(Math.abs(week.gain - days.reduce((s, d) => s + d.gain, 0)) <= 0.015);
  assert.equal(week.gain, r2(3 * 10.4 * Math.log(1 + 3 / 60)), 'three M days, each won by 3 against both teammates on 0');
  assert.equal(week.score, 9); // the week's points stay: they are the week's score, and the raid bosses count good weeks
  assert.equal(week.lp, cleo.days.find((d) => d.day === '2026-11-13').lp);
});

test('the agent summary keeps its shape: standings with LP, weekly change and points', async (t) => {
  const { store, clock } = await testStore(t, '2026-11-18T12:00:00Z');
  await rule(store, 1, '2026-11-17T18:00:00Z', 'L');
  clock.at = new Date('2026-11-21T12:00:00Z');
  const summary = await readAgentSummary(store, clock.at);
  assert.deepEqual(Object.keys(summary.standings[0]).sort(), ['awayDays', 'excused', 'lp', 'name', 'place', 'placing', 'rank', 'weekChange', 'weekPoints']);
  const cleo = summary.standings.find((s) => s.name === 'Cleo');
  assert.equal(cleo.weekPoints, 8);
  assert.equal(typeof cleo.weekChange, 'number');
  assert.equal(cleo.excused, false);
  assert.equal(cleo.place, 1);
});

test('the public rules carry the parameters players may see, and nothing hidden or of the old models', () => {
  const rules = publicRules();
  assert.deepEqual([rules.scale, rules.placement], [10.4, 14]);
  for (const gone of ['blocks', 'cap', 'earlyDays', 'earlyFactor', 'window', 'par', 'margin', 'mmrHalfLife', 'mmrWeight', 'mmrScale', 'duelK', 'duelLossWeight', 'targetScale', 'formSpan', 'formMin', 'formMax']) assert.ok(!(gone in rules), gone);
});

test('the board never carries the MMR, the median or the points, on a player or a day; a day shows LP lines only', async (t) => {
  const { store, clock } = await testStore(t, '2026-11-18T12:00:00Z');
  for (let n = 1; n <= 20; n++) await rule(store, n, new Date(Date.parse('2026-10-12T18:00:00Z') + n * 86_400_000).toISOString(), 'M');
  const board = await readBoard(store, clock.at);
  assert.doesNotMatch(JSON.stringify({ rules: board.rules, players: board.players }), /mmr|"form"|"par"|"points"|"median"|"usual"|"slip"/i);
  assert.deepEqual(Object.keys(board.players[0].days.at(-1)).sort(), ['band', 'close', 'day', 'delta', 'drift', 'gain', 'lp', 'open', 'penalty', 'placing', 'raid', 'season']);
});

test('the board serves outreach stages for any player who has some, not by lane', async (t) => {
  const { store, clock } = await testStore(t, '2026-11-18T12:00:00Z');
  await store.recordAutomatic({ prospect: 'acme.com', stage: 'meeting', at: '2026-11-17T20:00:00Z', source: 'calendar', ref: 'm1', title: 'Intro', player: 'ben' });
  const board = await readBoard(store, clock.at);
  const [ben, cleo, ada] = ['ben', 'cleo', 'ada'].map((id) => board.players.find((p) => p.id === id));
  assert.equal(Object.values(ben.stages).flatMap((w) => Object.keys(w)).join(), 'meeting');
  assert.ok(!('stages' in cleo) && !('stages' in ada), 'players with no outreach carry none');
  assert.equal(ben.events[0].kind, 'outreach', 'and the LP went to Ben');
});

// ---- the replay tool ----
test('the replay prints each player\'s LP and a per-day table under chosen parameters', async (t) => {
  const { store } = await testStore(t, '2026-11-10T12:00:00Z'); // during the backfill: every PR keeps its merge time
  for (let n = 1; n <= 20; n++) await rule(store, n, new Date(Date.parse('2026-10-12T18:00:00Z') + n * 86_400_000).toISOString(), 'M');
  const lines = [];
  const now = new Date('2026-11-05T20:00:00Z');
  const base = await replay({ store, now, rules: RULES, days: true, log: (l) => lines.push(l) });
  assert.match(lines[0], /Season 1 as of 2026-11-05T20:00:00.000Z; scale 10.4, par 60, loss 0.5, k 0.5, mmr scale 60, placement 14/);
  assert.match(lines[1], /^1\. Cleo\s+\d/);
  assert.ok(lines.some((l) => /^ {2}2026-10-13 .*placing/.test(l)));
  assert.ok(lines.some((l) => /\* the open day/.test(l)));
  const half = await replay({ store, now, rules: rulesFrom({ scale: RULES.scale / 2 }), log: () => {} }); // half of s halves every line
  assert.equal(r2(half.find((p) => p.id === 'cleo').lp), r2(base.find((p) => p.id === 'cleo').lp / 2));
  // a wider p flattens the duels: the same margins pay less
  const wide = await replay({ store, now, rules: rulesFrom({ par: 240 }), log: () => {} });
  assert.ok(wide.find((p) => p.id === 'cleo').lp < base.find((p) => p.id === 'cleo').lp);
  assert.deepEqual(parseArgs(['--scale', '10', '--par', '30', '--loss', '1', '--k', '0', '--mmr-scale', '30', '--days', '--player', 'ben', '--now', '2026-11-08T23:00:00Z']), { now: '2026-11-08T23:00:00Z', days: true, player: 'ben', set: { scale: 10, par: 30, duelLossWeight: 1, duelK: 0, mmrScale: 30 } });
  assert.throws(() => parseArgs(['--bogus']), /Unknown argument/);
  assert.equal(rulesFrom({ par: 30 }).par, 30);
  assert.equal(RULES.par, 60, 'the rules themselves are not changed');
});

test('the board lists a teammates\' progress line right before the event it precedes, titled for players', () => {
  const events = [
    { at: '2026-11-17T17:00:00.000Z', kind: 'pr', ref: 'a/b#1', points: 8, gain: 2.1 },
    { at: '2026-11-17T19:00:00.000Z', kind: 'teammates', title: "Teammates' progress", ref: 'a/b#2', gain: -0.444 },
    { at: '2026-11-17T19:00:00.000Z', kind: 'pr', ref: 'a/b#2', points: 3, gain: 0.5 },
  ];
  const listed = recentEvents(events);
  assert.deepEqual(listed.map((e) => [e.kind, e.title ?? null, e.lp]), [['pr', null, 0.5], ['teammates', "Teammates' progress", -0.44], ['pr', null, 2.1]]);
  assert.ok(!JSON.stringify(listed).includes('points'));
});

test('a PR first seen after its merge day closed counts on its merge day', async (t) => {
  const { store, clock } = await testStore(t, '2026-11-17T12:00:00Z');
  // a login set late: the PR from Thursday is only read on Tuesday
  await store.upsertPr(merged(1, '2026-11-12T20:00:00Z'));
  await store.applyRuling('northwind/bundle', 1, ruling('M'));
  const cleo = await player(store, clock.at, 'cleo');
  assert.equal(cleo.events[0].at, '2026-11-12T20:00:00.000Z');
  assert.ok(cleo.days.find((d) => d.day === '2026-11-12').gain > 0);
  assert.equal((await store.ledgerRows())[0].history, true);
});
