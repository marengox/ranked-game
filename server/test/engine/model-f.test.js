// Pure points race on the board: what the ledger turns into (engine/view.js and the replay tool), over a real database.
import test from 'node:test';
import assert from 'node:assert/strict';
import { testStore } from './helpers.js';
import { readBoard, readAgentSummary, publicRules, RECENT_EVENTS } from '../../src/engine/view.js';
import { replay, parseArgs, rulesFrom } from '../../scripts/lp-replay.js';
import { RULES } from '../../src/engine/rules.js';

const merged = (number, at, extra = {}) => ({ repo: 'northwind/bundle', number, player: 'cleo', author: 'cleo-northwind', title: 'PR ' + number, url: 'https://x/' + number, mergedAt: at, isRevert: false, reverts: null, ...extra });
const ruling = (size) => ({ size, summary: 'Does a thing.', reason: 'Because.', promptVersion: 'v1', model: 'm' });
const rule = async (store, number, at, size) => { await store.upsertPr(merged(number, at)); await store.applyRuling('northwind/bundle', number, ruling(size)); };
const player = async (store, now, id) => (await readBoard(store, now)).players.find((p) => p.id === id);

test('LP moves 1:1 with points the moment an event is scored, with no placement phase', async (t) => {
  const { store, clock } = await testStore(t, '2026-11-17T18:00:00Z'); // Tue 10:00 Pacific
  assert.equal((await player(store, clock.at, 'cleo')).rating, 0);
  await rule(store, 1, '2026-11-17T17:00:00Z', 'L');
  const cleo = await player(store, clock.at, 'cleo');
  assert.equal(cleo.rating, 8);
  assert.equal(cleo.today.day, '2026-11-17');
  assert.equal(cleo.today.open, true);
  assert.equal(cleo.today.gain, 8);
  assert.equal(cleo.today.close, 0);
  assert.equal(cleo.placing, false);
  await rule(store, 2, '2026-11-17T17:30:00Z', 'L');
  assert.equal((await player(store, clock.at, 'cleo')).rating, 16);
});

test('a PR judged late lands on the game day it is judged, and the closed day it merged on stays as it was', async (t) => {
  const { store, clock } = await testStore(t, '2026-11-17T12:00:00Z');
  const before = await player(store, clock.at, 'cleo');
  const judgedAt = clock.at;
  clock.at = new Date('2026-11-12T20:00:05Z');
  await store.upsertPr(merged(1, '2026-11-12T20:00:00Z')); // Thu 12:00 Pacific
  clock.at = judgedAt;
  await store.applyRuling('northwind/bundle', 1, ruling('M')); // judged on Tuesday 04:00 Pacific
  const cleo = await player(store, clock.at, 'cleo');
  assert.deepEqual(cleo.days.find((d) => d.day === '2026-11-12'), before.days.find((d) => d.day === '2026-11-12'));
  assert.equal(cleo.days.find((d) => d.day === '2026-11-17').gain, 3); // testStore legacy M size = 3
  assert.equal(cleo.events[0].at, '2026-11-17T12:00:00.000Z');
  clock.at = new Date('2026-11-17T19:00:00Z');
  await store.upsertPr(merged(2, '2026-11-17T18:00:00Z'));
  await store.applyRuling('northwind/bundle', 2, ruling('S'));
  assert.equal((await player(store, clock.at, 'cleo')).events[0].at, '2026-11-17T18:00:00.000Z');
});

test('the board carries each player\'s recent events, newest first, with direct LP and no teammates drift lines', async (t) => {
  const { store, clock } = await testStore(t, '2026-11-18T12:00:00Z');
  for (const [n, at, size] of [[1, '2026-11-16T18:00:00Z', 'S'], [2, '2026-11-17T18:00:00Z', 'L'], [3, '2026-11-17T19:00:00Z', 'none']]) { clock.at = new Date(at); await rule(store, n, at, size); }
  clock.at = new Date('2026-11-17T20:00:00Z');
  await store.recordAutomatic({ prospect: 'acme.com', stage: 'meeting', at: '2026-11-17T20:00:00Z', source: 'calendar', ref: 'm1', title: 'Intro' });
  clock.at = new Date('2026-11-18T12:00:00Z');
  const board = await readBoard(store, clock.at);
  const cleo = board.players.find((p) => p.id === 'cleo'), ada = board.players.find((p) => p.id === 'ada');
  assert.deepEqual(cleo.events.map((e) => [e.kind, e.ref, e.title, e.size, e.lp]), [['pr', 'northwind/bundle#2', 'PR 2', 'L', 8], ['pr', 'northwind/bundle#1', 'PR 1', 'S', 1]]);
  assert.deepEqual(ada.events.map((e) => [e.kind, e.title, e.stage, e.lp]), [['outreach', 'acme.com', 'meeting', 5]]);
  assert.ok(cleo.events.every((e, i, all) => !i || e.at <= all[i - 1].at));
  const payload = JSON.stringify(board.players.map((p) => ({ days: p.days, events: p.events, today: p.today })));
  assert.doesNotMatch(payload, /"(points|usual|r|excused|mmr)":/);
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
  assert.equal(week.gain, 9);
  assert.equal(week.delta, 9);
  assert.equal(week.score, 9);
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
  assert.equal(cleo.weekChange, 8);
  assert.equal(cleo.excused, false);
  assert.equal(cleo.placing, false);
  assert.equal(cleo.place, 1);
});

test('the public rules carry only pure points race parameters, and none of the retired duel/MMR/placement keys', () => {
  const rules = publicRules();
  assert.equal(rules.demotionBuffer, 75);
  assert.equal(rules.raid, 100);
  for (const gone of ['scale', 'par', 'duelK', 'duelLossWeight', 'mmrHalfLife', 'mmrScale', 'placement', 'margin', 'mmrWeight']) assert.ok(!(gone in rules), gone);
});

test('the board serves outreach stages for any player who has some, not by lane', async (t) => {
  const { store, clock } = await testStore(t, '2026-11-18T12:00:00Z');
  await store.recordAutomatic({ prospect: 'acme.com', stage: 'meeting', at: '2026-11-17T20:00:00Z', source: 'calendar', ref: 'm1', title: 'Intro', player: 'ben' });
  const board = await readBoard(store, clock.at);
  const [ben, cleo, ada] = ['ben', 'cleo', 'ada'].map((id) => board.players.find((p) => p.id === id));
  assert.equal(Object.values(ben.stages).flatMap((w) => Object.keys(w)).join(), 'meeting');
  assert.ok(!('stages' in cleo) && !('stages' in ada), 'players with no outreach carry none');
  assert.equal(ben.events[0].kind, 'outreach', 'and the LP went to Ben');
  assert.equal(ben.rating, 5);
});

test('the replay prints each player\'s LP and a per-day table under pure points race rules', async (t) => {
  const { store } = await testStore(t, '2026-11-10T12:00:00Z');
  for (let n = 1; n <= 20; n++) await rule(store, n, new Date(Date.parse('2026-10-12T18:00:00Z') + n * 86_400_000).toISOString(), 'M');
  const lines = [];
  const now = new Date('2026-11-05T20:00:00Z');
  const base = await replay({ store, now, rules: RULES, days: true, log: (l) => lines.push(l) });
  assert.match(lines[0], /Season 1 as of 2026-11-05T20:00:00\.000Z; pure points race, raid 100, demotion buffer 75/);
  assert.match(lines[1], /^1\. Cleo\s+60\.0 LP/);
  assert.equal(base.find((p) => p.id === 'cleo').lp, 60);
  assert.deepEqual(parseArgs(['--raid', '200', '--demotion-buffer', '50', '--days', '--player', 'ben', '--now', '2026-11-08T23:00:00Z']), { now: '2026-11-08T23:00:00Z', days: true, player: 'ben', set: { raid: 200, demotionBuffer: 50 } });
  assert.throws(() => parseArgs(['--bogus']), /Unknown argument/);
  assert.equal(rulesFrom({ raid: 200 }).raid, 200);
});
