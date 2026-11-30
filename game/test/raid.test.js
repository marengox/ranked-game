import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bossHealth, goalProgress, heartsLeft, bossWinWeek, AT_MOST_HOLDING } from '../src/game/raid.js';

const g = (extra = {}) => ({ goal: 'x', status: 'open', metric: null, target: null, direction: null, value: null, hitWeek: null, state: 'live', ...extra });

test('a measured "at least" goal progresses by value / target, clamped; beaten when it gets there', () => {
  assert.deepEqual(goalProgress(g({ metric: 'revenue', target: 50000, direction: 'at_least', value: 25000 })), { progress: 0.5, beaten: false, measured: true });
  assert.equal(goalProgress(g({ metric: 'revenue', target: 50000, direction: 'at_least', value: -10 })).progress, 0);
  assert.deepEqual(goalProgress(g({ metric: 'revenue', target: 50000, direction: 'at_least', value: 60000 })), { progress: 1, beaten: true, measured: true });
  assert.equal(goalProgress(g({ metric: 'revenue', target: 50000, direction: 'at_least', value: null })).progress, 0);
});

test('an "at most" goal is only decided when the month is over or it is marked hit', () => {
  const under = g({ metric: 'burn', target: 30000, direction: 'at_most', value: 20000 });
  assert.deepEqual(goalProgress(under), { progress: AT_MOST_HOLDING, beaten: false, measured: true });
  assert.deepEqual(goalProgress(under, { over: true }), { progress: 1, beaten: true, measured: true });
  assert.equal(goalProgress(g({ metric: 'burn', target: 30000, direction: 'at_most', value: 60000 })).progress, 0.5);
  assert.equal(goalProgress({ ...under, status: 'hit' }).beaten, true);
});

test('an unmeasured goal is 0 until it is hit, then 1', () => {
  assert.deepEqual(goalProgress(g()), { progress: 0, beaten: false, measured: false });
  assert.equal(goalProgress(g({ status: 'hit' })).progress, 1);
  assert.equal(goalProgress(g({ hitWeek: '2026-11-20' })).progress, 1);
  assert.equal(goalProgress(g({ state: 'beaten' })).progress, 1);
});

test('HP is 1 - the mean progress; defeated when every goal is beaten; no goals is idle', () => {
  const h = bossHealth([g({ metric: 'revenue', target: 50000, direction: 'at_least', value: 25000 }), g()]);
  assert.equal(h.hp, 0.75); assert.equal(h.progress, 0.25); assert.equal(h.done, 0); assert.equal(h.total, 2); assert.equal(h.beaten, false); assert.equal(h.remaining, 3);
  const half = bossHealth([g({ status: 'hit' }), g()]);
  assert.equal(half.hp, 0.5); assert.equal(half.remaining, 2); assert.equal(half.done, 1);
  const all = bossHealth([g({ status: 'hit' }), g({ state: 'beaten' })]);
  assert.equal(all.beaten, true); assert.equal(all.hp, 0); assert.equal(all.remaining, 0);
  const idle = bossHealth([]);
  assert.equal(idle.idle, true); assert.equal(idle.hp, null); assert.equal(idle.remaining, 3); assert.equal(idle.beaten, false);
});

test('the voxel states map from HP: above 2/3 is 3, above 1/3 is 2, else 1, defeated 0', () => {
  assert.equal(heartsLeft(1), 3); assert.equal(heartsLeft(0.67), 3); assert.equal(heartsLeft(0.6), 2);
  assert.equal(heartsLeft(0.34), 2); assert.equal(heartsLeft(0.3), 1); assert.equal(heartsLeft(0), 1);
  assert.equal(heartsLeft(0, { beaten: true }), 0); assert.equal(heartsLeft(null, { idle: true }), 3);
});

test('bossWinWeek: the latest paid week, or the month\'s last close, or the open week', () => {
  const b = { openWeek: '2026-12-11', lastClosed: '2026-12-04' };
  assert.equal(bossWinWeek({ month: '2026-11-01', goals: [g({ hitWeek: '2026-11-13' }), g({ hitWeek: '2026-11-20' })] }, b), '2026-11-20');
  assert.equal(bossWinWeek({ month: '2026-11-01', goals: [g({ status: 'hit' })] }, b), '2026-11-27');
  assert.equal(bossWinWeek({ month: '2026-12-01', goals: [g({ status: 'hit' })] }, b), '2026-12-11');
});
