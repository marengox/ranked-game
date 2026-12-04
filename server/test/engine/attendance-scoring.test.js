import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreRoster } from '../../src/engine/scoring.js';
import { readBoard, readPlayerWeek } from '../../src/engine/view.js';
import { testStore } from './helpers.js';

const at = '2026-11-17T18:00:00Z';
// One player's match, with a teammate on 0 so the median moves with them.
const scoreEvents = (events, options) => scoreRoster([{ id: 'p', events }, { id: 'idle', events: [] }], options).p;
test('attendance subtracts LP, not work points, and cannot go below zero', () => {
  const work = { at, points: 50, kind: 'social', ref: 'post' };
  const options = { now: '2026-11-17T20:00:00Z' };
  const normal = scoreEvents([work], options);
  const scored = scoreEvents([work, { at: '2026-11-17T19:00:00Z', points: -10, kind: 'attendance', ref: 'standup' }], options);
  assert.equal(scored.days[0].points, normal.days[0].points);
  assert.equal(scored.days[0].gain, normal.days[0].gain);
  assert.equal(scored.days[0].penalty, -10);
  assert.equal(scored.days[0].lp, normal.days[0].lp - 10);
  assert.equal(scored.events[1].gain, -10);
  assert.equal(scored.days[0].delta, scored.days[0].gain + scored.days[0].close - 10);
  const empty = scoreEvents([{ at, points: -10, kind: 'attendance' }], options);
  assert.equal(empty.days[0].lp, 0);
  assert.equal(empty.days[0].points, 0);
  assert.equal(empty.events[0].gain, 0);
});

test('attendance does not distort the next event\'s line or reward positive attendance rows', () => {
  const events = [{ at, points: 8, kind: 'pr' }, { at: '2026-11-17T19:00:00Z', points: 8, kind: 'pr' }];
  const opts = { now: '2026-11-17T20:00:00Z' };
  const base = scoreEvents(events, opts);
  const scored = scoreEvents([events[0], { at: '2026-11-17T18:30:00Z', kind: 'attendance', points: -3 }, events[1]], opts);
  assert.equal(scored.events[2].gain, base.events[1].gain);
  assert.equal(scored.days[0].points, 16);
  assert.equal(scoreEvents([{ at, kind: 'attendance', points: 100 }], opts).days[0].lp, 0);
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
  assert.equal(week.items.find((i) => i.kind === 'social').url, 'https://x.com/cleo/status/1');
});
