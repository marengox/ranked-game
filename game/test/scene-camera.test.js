import test from 'node:test';
import assert from 'node:assert/strict';
import { springStep, createSpring, GLIDE_OMEGA } from '../src/scene/logic.js';
import { sceneState } from '../src/data/scene-state.js';
import { skyFor } from '../src/game/sky.js';

test('a spring glide reaches its goal in about 0.8 s without overshooting', () => {
  const s = createSpring({ x: 0 });
  s.set({ x: 10 });
  let t = 0, max = 0, last = 0;
  while (!s.settled && t < 5) { s.step(1 / 60); t += 1 / 60; max = Math.max(max, s.value.x); assert.ok(s.value.x >= last - 1e-9, 'monotonic'); last = s.value.x; }
  assert.ok(max <= 10 + 1e-9, 'no overshoot');
  assert.ok(t > 0.6 && t < 2.5, 'settles in about two seconds (the last 0.02% is slow): ' + t);
  assert.equal(s.value.x, 10, 'and lands exactly');
  assert.equal(s.step(0.1), false, 'then nothing moves');
  const at08 = springStep(0, 0, 10, GLIDE_OMEGA, 0.8).x;
  assert.ok(at08 > 9.5 && at08 < 10, '0.8 s in, within 5%: ' + at08);
});

test('the glide does not depend on the frame rate', () => {
  const run = (dt) => { const s = createSpring({ x: 3, y: -1 }); s.set({ x: 9, y: 4 }); for (let t = 0; t < 0.5 - 1e-9; t += dt) s.step(dt); return s.value; };
  const a = run(1 / 60), b = run(1 / 10), c = run(0.5);
  for (const k of ['x', 'y']) { assert.ok(Math.abs(a[k] - b[k]) < 1e-6 && Math.abs(a[k] - c[k]) < 1e-6, k); }
});

test('retargeting mid-glide continues from where it is: no jump, no restart, speed kept', () => {
  const s = createSpring({ x: 0 });
  s.set({ x: 10 });
  for (let i = 0; i < 20; i++) s.step(1 / 60);
  const mid = s.value.x, before = mid;
  s.set({ x: -5 }); // another target picked half way
  assert.equal(s.value.x, before, 'setting a goal moves nothing by itself');
  const path = [];
  for (let i = 0; i < 4; i++) { s.step(1 / 60); path.push(s.value.x); }
  assert.ok(path[0] > mid - 1 && path[0] < mid + 1, 'the first frame is a small step from where it was: ' + path[0] + ' vs ' + mid);
  assert.ok(path[0] > mid, 'it carries on in the old direction a little (speed kept) before turning');
  for (let i = 1; i < path.length; i++) assert.ok(Math.abs(path[i] - path[i - 1]) < 0.5, 'smooth steps');
  while (!s.settled) s.step(1 / 60);
  assert.equal(s.value.x, -5);
});

test('snap, stop and partial goals', () => {
  const s = createSpring({ a: 1, b: 2 });
  s.set({ a: 5 }); // b keeps its goal
  s.step(0.2);
  assert.ok(s.value.a > 1 && s.value.b === 2);
  s.stop();
  const frozen = s.value.a;
  assert.equal(s.settled, true, 'stopped: nothing left to do');
  assert.equal(s.step(0.1), false);
  assert.equal(s.value.a, frozen, 'where it was, not at the old goal');
  s.snap({ a: 7, b: 8 });
  assert.deepEqual([s.value.a, s.value.b], [7, 8]);
  s.set({ a: Number.NaN, c: 3 }); // junk is ignored
  assert.equal(s.goal.a, 7); assert.equal(s.goal.c, undefined);
  const eps = createSpring({ k: 100 }, { eps: { k: 0.01 } });
  eps.set({ k: 100.005 });
  assert.equal(eps.settled, true, 'close enough counts');
});

test('the scene state carries the sky and its scheme', () => {
  const s = { theme: 'haunted', ordered: [], boss: null };
  const night = sceneState(s, null, { colorScheme: 'light', sky: skyFor('night', { weather: 'rain', intensity: 0.5 }), me: null, selected: null });
  assert.equal(night.colorScheme, 'dark', 'the sky wins over a stale colorScheme');
  assert.equal(night.sky.weather, 'rain');
  const plain = sceneState(s, null, { colorScheme: 'light' });
  assert.equal(plain.colorScheme, 'light'); assert.equal('sky' in plain, false);
});
