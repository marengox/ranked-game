import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { appearanceKey } from '../src/game/appearance.js';
import { createVillageView } from '../src/village/view.js';
import { createVillageInput } from '../src/village/input.js';
import { createReplay } from '../bench/replay.js';
import { createSample } from '../bench/sample.js';

// Exercise the real camera, movement and world geometry; no WebGL or browser timing here.
function start(t, mode) {
  const replay = createReplay(mode);
  const { district, spawn, sky } = replay.village;
  const canvas = new EventTarget(), win = new EventTarget();
  canvas.ownerDocument = { defaultView: win };
  class InputEvent extends Event {
    constructor(type, { cancelable, ...fields }) { super(type, { cancelable }); Object.assign(this, fields); }
  }
  win.PointerEvent = win.WheelEvent = win.KeyboardEvent = InputEvent;
  const view = createVillageView({ canvas, district, spawn, sky });
  view.resize(1600, 900);
  t.after(view.dispose);
  const input = createVillageInput({ canvas, district, spawn, camera: view.camera });
  t.after(input.dispose);
  const drive = replay.begin(canvas);
  for (let i = 0; i < 20; i++) view.update(0.1, spawn);
  return { ...replay, input, view, drive };
}

test('square: all 499 moving snapshots plus self fit the actual overview on foot', t => {
  const { village, peersAt, view, drive, input } = start(t, 'square');
  const { district, players, game, me, spawn } = village;
  const target = new Vector3(spawn.x, district.height(spawn.x, spawn.z), spawn.z);
  assert.ok(Math.abs(view.camera.position.distanceTo(target) - 22) < 0.001, 'same square framing across runs');
  assert.equal(me, 'cleo');
  assert.equal(new Set(players.map(p => p.id)).size, 500);
  assert.deepEqual(district.homes.map(h => h.id), players.map(p => p.id));
  assert.equal(new Set(players.map(p => appearanceKey(game.appearances[p.id]))).size, 500);
  assert.ok(new Set(players.map(p => game.loadouts[p.id].torso)).size > 1);
  let pose = input.update(0), previous = peersAt(0);
  assert.equal(previous.length, 499);
  assert.deepEqual(new Set(previous.map(p => p.id)), new Set(players.filter(p => p.id !== me).map(p => p.id)));
  const point = new Vector3();
  for (let step = 1; step <= 32; step++) {
    drive(pose);
    pose = input.update(0.075);
    view.update(0.075, pose);
    assert.equal(pose.mode, 'walk');
    const peers = peersAt(step * 150);
    for (const [i, p] of peers.entries()) {
      assert.equal(p.id, previous[i].id);
      assert.equal(p.mode, 'walk');
      assert.ok(Math.abs(p.yaw) <= Math.PI);
      assert.ok(Math.hypot(p.x - previous[i].x, p.z - previous[i].z) > 0.01);
    }
    for (const { x, z } of [...peers, pose]) {
      assert.ok(district.clear(x, z), `blocked at ${x},${z}`);
      assert.notEqual(district.ground(x, z), 'water');
      for (const h of [0, 1.6]) {
        point.set(x, district.height(x, z) + h, z).project(view.camera);
        assert.ok(Math.max(Math.abs(point.x), Math.abs(point.y), Math.abs(point.z)) < 1);
      }
    }
    previous = peers;
  }
});

test('roam: real WASD reaches the pier and returns across the bridge without stalling', t => {
  const { input, drive, village, peersAt } = start(t, 'roam');
  assert.equal(village.district.homes.length, 500);
  assert.equal(peersAt(0).length, 8);
  for (let ms = 0; ms < 2400; ms += 150) for (const { x, z } of peersAt(ms)) {
    assert.ok(village.district.clear(x, z));
    assert.notEqual(village.district.ground(x, z), 'water');
  }
  let pose = input.update(0), pier = false, bridge = false;
  for (let step = 0; step < 1200; step++) {
    drive(pose);
    pose = input.update([1 / 120, 1 / 30, 0.1][step % 3]);
    assert.equal(pose.mode, 'walk', `stalled at ${pose.x},${pose.z}`);
    if (pose.z > 51 && pose.x < -12) pier = true;
    if (pier && pose.z < 13 && pose.z > 12 && Math.abs(pose.x) < 1) bridge = true;
    if (bridge && pose.z < 4) return;
  }
  assert.fail(`no round trip; ended at ${pose.x},${pose.z}`);
});

test('sample excludes warm-up, measures intervals (not instantaneous FPS), active and submission ranges', () => {
  const sample = createSample({ warmupMs: 100, durationMs: 40 });
  const frame = (now, number, active = 3) => sample(now, active,
    { frame: number, total: 500, local: 1, peers: 499, detailed: 8, instanced: 492, calls: number + 10, triangles: 1000 },
    { x: number, z: 4, mode: 'walk' });
  assert.equal(frame(100, 1, 99), undefined);
  assert.equal(frame(205, 2, 99), undefined);
  assert.equal(frame(213, 3, 2), undefined);
  assert.equal(frame(221, 4), undefined);
  const run = frame(247, 5, 8);
  assert.equal(run.elapsedMs, 42);
  assert.equal(run.frames, 3);
  assert.equal(run.fps, 3000 / 42);
  assert.equal(run.intervalMs.p50, 8);
  assert.equal(run.intervalMs.p95, 26);
  assert.equal(run.intervalMs.p99, 26);
  assert.equal(run.activeMs.p99, 8);
  assert.equal(run.activeTotalMs, 13);
  assert.equal(run.overBudget, 1);
  assert.equal(run.estimatedMissedSlots, 2);
  assert.equal(run.gapsOverThreeSlots, 1);
  assert.deepEqual(run.render.total, { min: 500, max: 500 });
  assert.deepEqual(run.render.calls, { min: 13, max: 15 });
  assert.equal(run.distance, 3);
  assert.equal(run.staleFrames, 0);
});

test('re-reading the same renderer frame and losing an actor remain visible in the sample', () => {
  const sample = createSample({ warmupMs: 0, durationMs: 17 });
  const stats = { frame: 14, total: 9, local: 1, peers: 8, detailed: 6, instanced: 3, calls: 42, triangles: 240 };
  const pose = { x: 0, z: 0, mode: 'idle' };
  sample(0, 3, stats, pose);
  sample(8, 0, stats, pose);
  const run = sample(17, 3, { ...stats, frame: 15, total: 8, peers: 7, instanced: 2 }, pose);
  assert.equal(run.staleFrames, 1);
  assert.deepEqual(run.render.total, { min: 8, max: 9 });
  assert.equal(run.walkingFrames, 0);
});
