import test from 'node:test';
import assert from 'node:assert/strict';
import { phaseWeights, weatherTargets, mixTree, KEYS, ORDER, clamp01 } from '../src/env/meadow/skystate.js';
import { KEYS as VKEYS } from '../src/env/volcano/skystate.js';

test('phase weights sum to 1 and follow the daylight', () => {
  for (const k of [0, 1]) for (let d = 0; d <= 1.0001; d += 0.05) {
    const w = phaseWeights(d, k), sum = w.night + w.dawn + w.day + w.dusk;
    assert.ok(Math.abs(sum - 1) < 1e-9, 'sum at ' + d);
  }
  assert.equal(phaseWeights(0, 0).night, 1);
  assert.equal(phaseWeights(1, 0).day, 1);
  assert.ok(phaseWeights(0.4, 0).dawn > 0.9 && phaseWeights(0.4, 1).dusk > 0.9, 'twilight peaks at daylight 0.4');
});

test('weather targets: clear is empty, each kind drives its own channel, intensity scales it', () => {
  assert.deepEqual(weatherTargets('clear', 1), { cloud: 0, rain: 0, snow: 0, fog: 0, storm: 0 });
  assert.ok(weatherTargets('rain', 1).rain > weatherTargets('rain', 0.2).rain);
  assert.ok(weatherTargets('snow', 0.8).snow > 0 && weatherTargets('snow', 0.8).rain === 0);
  assert.ok(weatherTargets('fog', 0.8).fog > 0);
  const st = weatherTargets('storm', 0.9);
  assert.ok(st.storm > 0 && st.rain > 0.5 && st.cloud > 0.8);
  assert.deepEqual(weatherTargets('nonsense', 0.5), weatherTargets('clear', 0.5), 'unknown kinds are clear');
});

test('mixTree blends nested keyframes by weight', () => {
  assert.equal(mixTree([[0, 10], [10, 0]], [0.5, 0.5]).join(), '5,5');
  assert.equal(mixTree([1, 3], [0.25, 0.75]), 2.5);
});

test('every look has the same shape in all four phases (meadow and volcano)', () => {
  for (const set of [KEYS, VKEYS]) {
    const shape = (o) => JSON.stringify(o, (k, v) => (typeof v === 'number' ? 0 : v));
    for (const p of ORDER) assert.equal(shape(set[p]), shape(set.night), p);
  }
  for (const p of ORDER) for (const c of KEYS[p].sky.flat()) assert.ok(c >= 0 && c <= 1 && clamp01(c) === c);
});
