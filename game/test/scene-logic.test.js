import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultAngles, loadoutKey, assignSpots, hpFill, easeInOut } from '../src/scene/logic.js';

test('loadoutKey ignores the aura and is stable across slot order', () => {
  assert.equal(loadoutKey({ head: 'a', aura: 'x', torso: 'b' }), loadoutKey({ torso: 'b', aura: 'y', head: 'a' }));
  assert.notEqual(loadoutKey({ head: 'a' }), loadoutKey({ head: 'b' }));
  assert.notEqual(loadoutKey({ head: null }), loadoutKey({ head: 'x' }));
});

test('assignSpots puts place 1..3 on spots 0..2 and fills gaps for missing or clashing places', () => {
  const spots = ['A', 'B', 'C'];
  const m = assignSpots([{ id: 'g', place: 3 }, { id: 'z', place: 1 }, { id: 'e', place: 2 }], spots);
  assert.deepEqual([m.get('z'), m.get('e'), m.get('g')], ['A', 'B', 'C']);
  const m2 = assignSpots([{ id: 'g', place: 1 }, { id: 'z', place: 1 }, { id: 'e' }], spots);
  assert.equal(m2.get('g'), 'A');
  assert.deepEqual(new Set([m2.get('g'), m2.get('z'), m2.get('e')]), new Set(spots));
});

test('default camera uses stage.camera.polar, falls back to PI/2 - 0.35, azimuth 0, clamped to the limits', () => {
  assert.equal(defaultAngles({}).polar, Math.PI / 2 - 0.35);
  assert.equal(defaultAngles({ polar: 1.0 }).polar, 1.0);
  assert.equal(defaultAngles({ polar: 0.2, minPolar: 0.6, maxPolar: 1.3 }).polar, 0.6);
  assert.equal(defaultAngles({ polar: 2, maxPolar: 1.3 }).polar, 1.3);
  assert.equal(defaultAngles({}).azimuth, 0);
  assert.equal(defaultAngles({ minAzimuth: 0.3, maxAzimuth: 1 }).azimuth, 0.3);
});

test('hpFill clamps and rounds; easeInOut hits its ends', () => {
  assert.equal(hpFill(1.4), 1); assert.equal(hpFill(-1), 0); assert.equal(hpFill(0.3333), 0.33); assert.equal(hpFill(NaN), 1);
  assert.equal(easeInOut(0), 0); assert.equal(easeInOut(1), 1); assert.equal(easeInOut(0.5), 0.5);
});
