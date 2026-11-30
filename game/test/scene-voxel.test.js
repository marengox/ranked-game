import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DIRECTIONS, CLIP_SECONDS, clipK, stateKey, yawOfDirection, directionOfYaw, approachAngle, dragYaw, wrapAngle, aimYaw } from '../src/scene/logic.js';

const oct = Math.PI / 4;
const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, a + ' vs ' + b);

test('clipK: one-shot clips run 0..1 over their length; idle has no progress', () => {
  assert.equal(clipK('hit', 0), 0);
  near(clipK('hit', CLIP_SECONDS.hit / 2), 0.5);
  assert.equal(clipK('defeated', 99), 1);
  assert.equal(clipK('idle', 3), 0);
  assert.equal(clipK('nope', 3), 0);
});

test('stateKey: a missing boss state falls back to the next higher one, then the nearest lower', () => {
  assert.equal(stateKey([3, 2, 1, 0], 1), 1);
  assert.equal(stateKey([3, 0], 2), 3);
  assert.equal(stateKey([3, 0], 1), 3);
  assert.equal(stateKey([3, 0], 0), 0);
  assert.equal(stateKey(['3', '1'], 2), 3);
  assert.equal(stateKey([1], 3), 1); // nothing higher: the nearest lower
  assert.equal(stateKey([], 3), null);
});

test('directions map to yaw in 45 degree steps and back (E faces the viewer\'s right)', () => {
  assert.equal(yawOfDirection('S'), 0);
  near(yawOfDirection('E'), 2 * oct);
  DIRECTIONS.forEach((d) => assert.equal(directionOfYaw(yawOfDirection(d)), d));
  assert.equal(directionOfYaw(0.2), 'S');
  assert.equal(directionOfYaw(-0.2), 'S');
  assert.equal(directionOfYaw(-oct), 'SW');
  assert.equal(directionOfYaw(Math.PI + 0.1), 'N');
});

test('approachAngle takes the short way round and stops on the target', () => {
  near(approachAngle(0, 1, 0.25), 0.25);
  near(approachAngle(0, 1, 5), 1);
  near(approachAngle(Math.PI - 0.1, -Math.PI + 0.1, 0.05), Math.PI - 0.05); // across the +-pi seam, not the long way
  near(approachAngle(0.1, -0.1, 0.05), 0.05);
});

test('dragYaw turns one octant per 38 px, right for a positive drag, and wraps', () => {
  near(dragYaw(0, 38), oct);
  near(dragYaw(0, -19), -oct / 2);
  near(dragYaw(Math.PI - 0.1, 38), wrapAngle(Math.PI - 0.1 + oct));
});

test('aimYaw: a fraction of the turn from facing the camera to facing the boss; 0 when on top of it', () => {
  near(aimYaw({ x: 0, z: 0 }, { x: 0, z: 5 }), 0);
  near(aimYaw({ x: 0, z: 0 }, { x: 5, z: 0 }, 1), Math.PI / 2);
  near(aimYaw({ x: 0, z: 0 }, { x: -5, z: 0 }, 0.5), -Math.PI / 4);
  assert.equal(aimYaw({ x: 1, z: 1 }, { x: 1, z: 1 }), 0);
});
