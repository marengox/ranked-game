import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreRoster } from '../../src/engine/scoring.js';
import { readBoard, readPlayerWeek } from '../../src/engine/view.js';
import { testStore } from './helpers.js';

const at = '2026-11-17T18:00:00Z';
// One player's match, with a teammate on 0 to duel.
const scoreMatch = (events, options) => scoreRoster([{ id: 'p', events }, { id: 'idle', events: [] }], options).p;
test('attendance subtracts LP, not work points, and cannot go below zero', () => {
  const work = { at, points: 50, kind: 'social', ref: 'post' };
  const options = { now: '2026-11-17T20:00:00Z' };
  const normal = scoreMatch([work], options);
  const scored = scoreMatch([work, { at: '2026-11-17T19:00:00Z', points: -3, kind: 'attendance', ref: 'standup' }], options);
  assert.equal(scored.days[0].points, normal.days[0].points);
  assert.equal(scored.days[0].gain, normal.days[0].gain);
  assert.equal(scored.days[0].penalty, -3);
  assert.equal(scored.days[0].lp, normal.days[0].lp - 3);
  assert.equal(scored.events[1].gain, -3);
  assert.equal(scored.days[0].delta, scored.days[0].gain + scored.days[0].close - 3);
  const empty = scoreMatch([{ at, points: -10, kind: 'attendance' }], options);
  assert.equal(empty.days[0].lp, 0);
  assert.equal(empty.days[0].points, 0);
  assert.equal(empty.events[0].gain, 0);
});

test('attendance does not distort the next event\'s line or reward positive attendance rows', () => {
  const events = [{ at, points: 8, kind: 'pr' }, { at: '2026-11-17T19:00:00Z', points: 8, kind: 'pr' }];
  const opts = { now: '2026-11-17T20:00:00Z' };
  const base = scoreMatch(events, opts);
  const scored = scoreMatch([events[0], { at: '2026-11-17T18:30:00Z', kind: 'attendance', points: -3 }, events[1]], opts);
  assert.equal(scored.events[2].gain, base.events[1].gain);
  assert.equal(scored.days[0].points, 16);
  assert.equal(scoreMatch([{ at, kind: 'attendance', points: 100 }], opts).days[0].lp, 0);
});

test('attendance refunds restore only LP actually lost, on the resolution day', () => {
  const scored = scoreMatch([
    { at, points: 8, kind: 'social' },
    { at, points: -25, kind: 'attendance', ref: 'late' },
    { at: '2026-11-18T18:00:00Z', points: 0, kind: 'attendance-refund', ref: 'late' },
  ], { now: '2026-11-18T19:00:00Z' });
  assert.deepEqual(scored.days.map((d) => [d.lp, d.points, d.penalty]), [[0, 8, -8], [8, 0, 8]]);
});

test('real ledger: attendance is visible with evidence but excluded from weekly work scores', async (t) => {
  const { store, clock } = await testStore(t, '2026-11-17T20:00:00Z');
  await store.award({ player: 'cleo', eventAt: at, points: 50, kind: 'social', ref: 'post', note: JSON.stringify({ title: 'Northwind launch', url: 'https://x.com/cleo/status/1', reason: 'Product demo', source: 'x' }) });
  await store.award({ player: 'cleo', eventAt: '2026-11-17T19:00:00Z', points: -3, kind: 'attendance', ref: 'standup', note: JSON.stringify({ title: 'Daily standup', outcome: 'late', reason: 'Joined 5 minutes late', url: 'https://calendar.google.com/' }) });
  const board = await readBoard(store, clock.at);
  const cleo = board.players.find((p) => p.id === 'cleo');
  assert.equal(cleo.today.penalty, -3);
  assert.equal(cleo.events[0].lp, -3);
  assert.equal(cleo.events[0].title, 'Daily standup');
  assert.equal((await store.weeklyScores()).find((r) => r.player === 'cleo').score, 50);
  const week = await readPlayerWeek(store, 'cleo', board.openWeek, clock.at);
  const attendance = week.items.find((i) => i.kind === 'attendance');
  assert.equal(attendance.type, 'Late');
  assert.equal(attendance.points, 0);
  assert.equal(attendance.penalty, -3);
  assert.equal(attendance.lp, -3);
  assert.equal(attendance.reason, 'Joined 5 minutes late');
  await store.award({ player: 'cleo', eventAt: clock.at, points: 0, kind: 'attendance-refund', ref: 'standup' });
  const updated = (await readBoard(store, clock.at)).players.find((p) => p.id === 'cleo');
  assert.equal(updated.today.penalty, 0);
  assert.equal(updated.events[0].lp, 3);
  const corrected = await readPlayerWeek(store, 'cleo', board.openWeek, clock.at);
  const refund = corrected.items.find((i) => i.type === 'Refund');
  assert.deepEqual([refund.kind, refund.lp, refund.points], ['attendance', 3, 0]);
  assert.equal((await store.weeklyScores()).find((r) => r.player === 'cleo').score, 50);
  assert.equal(week.items.find((i) => i.kind === 'social').url, 'https://x.com/cleo/status/1');
});
