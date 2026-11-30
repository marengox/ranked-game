// The combat stage: the stance clip, the heroes' facing, the ambient fight's rules and the shared plinth layout (docs/ranked-game.md "Combat stage").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { evalClip, ONE_SHOT, LOOPS, isLoop } from '../src/voxel/rig/clips.js';
import { CLIPS } from '../src/voxel/contract.js';
import { createCharacter } from '../src/voxel/character.js';
import { faceYaw, combatMode, rollSeconds, AMBIENT } from '../src/scene/logic.js';
import { combatLayout, PLINTH } from '../src/env/combat.js';

const same = (a, b, eps = 1e-9) => { for (const n of new Set([...Object.keys(a), ...Object.keys(b)])) for (let i = 0; i < 6; i++) assert.ok(Math.abs((a[n]?.[i] ?? 0) - (b[n]?.[i] ?? 0)) < eps, `${n}[${i}]: ${a[n]?.[i]} vs ${b[n]?.[i]}`); };

test('stance: a looping clip, moving, still under reduced motion, different from idle (knees bent, weapon arm up)', () => {
  assert.ok(CLIPS.includes('stance') && LOOPS.includes('stance') && isLoop('stance'));
  const a = evalClip('stance', 1, { player: 'cleo' }), b = evalClip('stance', 2.3, { player: 'cleo' });
  assert.equal(a.done, false);
  for (const p of [a, b]) for (const arr of Object.values(p.bones)) { assert.equal(arr.length, 6); assert.ok(arr.every(Number.isFinite)); }
  assert.notDeepEqual(a.bones, b.bones, 'the weight shifts');
  const r1 = evalClip('stance', 1, { reduced: true }), r2 = evalClip('stance', 9, { reduced: true });
  assert.deepEqual(r1.bones, r2.bones); assert.equal(r1.blink, false);
  const idle = evalClip('idle', 1, {});
  assert.ok(a.bones.hips[4] < idle.bones.hips[4], 'hips lower than idle');
  assert.ok(a.bones.armR[0] < idle.bones.armR[0] - 1.2, 'the weapon arm is raised forward, ready to strike');
  assert.ok(a.bones.armL[0] < idle.bones.armL[0] - 0.8, 'the guard arm is forward');
  assert.ok(Math.abs(a.bones.legR[2] - a.bones.legL[2]) > 0.4, 'the feet are set wide apart');
  assert.ok(a.bones.torso[0] > 0.2, 'leaning into the fight');
});

test('stance: one-shots ride on it and end exactly on it (no pop back to idle)', () => {
  for (const clip of ['attack', 'hit', 'cheer']) for (const clock of [0, 1.7, 4.2]) {
    const rest = evalClip('stance', clock, { player: 'ben' });
    same(evalClip(clip, 0, { player: 'ben', clock, base: 'stance' }).bones, rest.bones, 1e-9);
    same(evalClip(clip, ONE_SHOT[clip], { player: 'ben', clock, base: 'stance' }).bones, rest.bones, 1e-9);
    const mid = evalClip(clip, ONE_SHOT[clip] * 0.5, { player: 'ben', clock, base: 'stance' });
    assert.ok(Object.values(mid.bones).every((arr) => arr.every(Number.isFinite)), clip);
  }
  // reduced motion: the small pose change sits on a still stance
  const r = evalClip('attack', 0.1, { reduced: true, base: 'stance' });
  assert.ok(r.bones.armR[0] < -1.0, 'the stance is under it');
});

test('Character: play(stance) is what one-shots return to; play(idle) puts idle back; a one-shot is not cut short', async () => {
  const ch = createCharacter({ THREE, player: 'cleo', loadout: {}, reducedMotion: false });
  await ch.play('stance');
  assert.equal(ch.state().clip, 'stance');
  const done = ch.play('attack');
  assert.equal(ch.state().clip, 'attack');
  ch.play('idle'); // asks for idle while the swing runs: the swing goes on and then returns to idle
  assert.equal(ch.state().clip, 'attack');
  for (let i = 0; i < 120; i++) ch.update(1 / 60);
  await done;
  assert.equal(ch.state().clip, 'idle');
  ch.play('stance');
  const hit = ch.play('hit');
  for (let i = 0; i < 60; i++) ch.update(1 / 60);
  await hit;
  assert.equal(ch.state().clip, 'stance');
  ch.dispose();
});

test('faceYaw: turned towards the target in three-quarter view, never more than the cap, never less than the floor', () => {
  const from = { x: 0, z: 0 };
  assert.equal(faceYaw(from, { x: 0, z: 5 }), 0);
  assert.equal(faceYaw(from, { x: 0, z: 5 }, { floor: 0.3 }), 0.3, 'in line with the target it still turns a little');
  assert.ok(Math.abs(faceYaw(from, { x: 5, z: 5 }) - Math.PI / 4) < 1e-9);
  assert.equal(faceYaw(from, { x: 9, z: -1 }, { cap: 0.8 }), 0.8, 'the cap');
  assert.equal(faceYaw(from, { x: -9, z: 0 }, { cap: 0.8 }), -0.8, 'to the other side');
  assert.equal(faceYaw(from, from), 0);
});

test('combatMode: a boss with goals that stands is a fight; idle and beaten are not', () => {
  assert.equal(combatMode(null), 'none');
  assert.equal(combatMode({ remaining: 3 }), 'fight');
  assert.equal(combatMode({ remaining: 1 }), 'fight');
  assert.equal(combatMode({ remaining: 3, idle: true }), 'none');
  assert.equal(combatMode({ remaining: 0 }), 'won');
  assert.equal(combatMode({ remaining: 2, beaten: true }), 'won');
  assert.equal(combatMode({ remaining: 3, idle: true, beaten: true }), 'won');
});

test('ambient timing: rolls stay in their ranges, heroes swing more often than the boss strikes', () => {
  for (const key of ['HERO_EVERY', 'BOSS_EVERY', 'CHEER_EVERY', 'FIRST']) {
    const [lo, hi] = AMBIENT[key];
    assert.equal(rollSeconds(AMBIENT[key], 0), lo); assert.equal(rollSeconds(AMBIENT[key], 1), hi);
    assert.equal(rollSeconds(AMBIENT[key], 2), hi); assert.equal(rollSeconds(AMBIENT[key], -1), lo);
  }
  assert.ok(AMBIENT.HERO_EVERY[1] < AMBIENT.BOSS_EVERY[0]);
  assert.ok(AMBIENT.HERO_EVERY[0] > 1.5, 'a swing (about a second) ends before the next');
});

test('combatLayout (what an environment builds before the game knows where anybody is): three plinths on the ring round the boss, at the heights of their places', () => {
  for (const origin of [{}, { x: -0.95, z: -1.6, boss: 0.7 }, { x: 2, z: 3 }]) {
    const L = combatLayout(origin);
    assert.equal(L.players.length, 3); assert.equal(L.plinths.length, 3);
    L.plinths.forEach((p, i) => { assert.equal(p.n, i + 1); assert.equal(p.h, PLINTH.heights[i]); assert.deepEqual(L.players[i], { x: p.x, y: p.h, z: p.z }); });
    assert.ok(PLINTH.heights[0] > PLINTH.heights[1] && PLINTH.heights[1] > PLINTH.heights[2], 'the height shows the place');
    assert.deepEqual(L.boss, { x: origin.x ?? 0, y: origin.boss ?? 0, z: origin.z ?? 0 }, 'the boss stands at the centre');
    for (const p of L.plinths) assert.ok(Math.abs(Math.hypot(p.x - L.boss.x, p.z - L.boss.z) - p.r) < 1e-9, 'on the ring');
    // every hero faces the boss, wherever it stands
    for (const sp of L.players) { const y = faceYaw(sp, L.boss, { cap: Math.PI }); assert.ok(Math.abs(y) <= Math.PI); assert.ok(Math.abs(Math.sin(y) * Math.hypot(sp.x - L.boss.x, sp.z - L.boss.z) - (L.boss.x - sp.x)) < 1e-9, 'the yaw points at the boss'); }
  }
});
