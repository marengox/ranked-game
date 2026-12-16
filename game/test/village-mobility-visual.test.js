import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createCharacter } from '../src/voxel/character.js';
import { createVillageActors } from '../src/village/actors.js';
import { createTravelVisual } from '../src/village/travel-visual.js';

function rider(t, reducedMotion = false) {
  const root = new THREE.Group();
  const character = createCharacter({ THREE, player: 'traveller', reducedMotion });
  root.add(character.root);
  t.after(() => character.dispose());
  const visual = createTravelVisual({ root, character, reducedMotion });
  t.after(() => visual.dispose());
  return {
    root, character, visual,
    pose(travel, mode = 'idle', dt = 0) {
      character.update(dt);
      visual.update(dt, { x: 1, z: 2, yaw: 0, travel, mode });
      root.updateMatrixWorld();
    },
  };
}

function resources(root) {
  const assets = new Set();
  root.traverseVisible(node => {
    if (!node.isMesh) return;
    assert.ok(node.material.isMeshLambertMaterial && node.material.fog && node.material.vertexColors);
    assets.add(node.geometry);
    assets.add(node.material);
  });
  return assets;
}

test('a borrowed horse carries the real rider at rest and trots in opposing pairs', t => {
  const { root, character, pose } = rider(t);
  pose('mount');
  const horse = root.getObjectByName('horse');
  const bounds = new THREE.Box3().setFromObject(horse);
  assert.ok(horse.visible && bounds.min.y === 0 && bounds.max.y > 1.5);
  assert.ok(bounds.max.z > 0.95 && bounds.min.z < -0.9);
  assert.ok(character.root.position.y > 0.63 && character.root.position.y < 0.73);
  assert.ok(character.bone('legR').rotation.z < -0.5);
  assert.ok(character.bone('legL').rotation.z > 0.5);
  const hoof = horse.getObjectByName('foreLeft'), other = horse.getObjectByName('foreRight');
  const rest = hoof.matrixWorld.clone();
  pose('mount', 'walk', 0.1);
  assert.ok(!rest.equals(hoof.matrixWorld));
  assert.ok(hoof.rotation.x * other.rotation.x < 0);
  const seat = horse.getObjectByName('saddle').matrixWorld;
  const height = character.root.position.y - seat.elements[13];
  pose('mount', 'walk', 0.04);
  assert.ok(Math.abs(character.root.position.y - seat.elements[13] - height) < 1e-6);
  pose();
  assert.ok(!horse.visible);
  assert.equal(character.root.position.y, 0);
  assert.equal(character.bone('legL').rotation.z, 0);
});

test('the skiff floats around its seated rider; oars and foam move, then strokes replace oars', t => {
  const { root, character, pose } = rider(t);
  pose('boat');
  const skiff = root.getObjectByName('skiff');
  const hull = new THREE.Box3().setFromObject(skiff.getObjectByName('hull'));
  assert.ok(skiff.visible && hull.min.y < 0 && hull.max.y > 0.25 && hull.max.z <= 1.25 && hull.min.z >= -1.25);
  assert.ok(hull.max.x <= 0.625 && hull.min.x >= -0.625);
  assert.ok(character.bone('legL').rotation.x < -1);
  const oar = skiff.getObjectByName('oarLeft'), wake = root.getObjectByName('wake');
  pose('boat', 'walk', 0.03);
  const yaw = oar.rotation.y, foam = wake.children[0].matrixWorld.clone();
  pose('boat', 'walk', 0.1);
  assert.notEqual(yaw, oar.rotation.y);
  assert.ok(!foam.equals(wake.children[0].matrixWorld));
  pose('swim', 'walk', 0.05);
  assert.ok(!skiff.visible && wake.visible);
  const stroke = character.bone('armL').rotation.x;
  assert.ok(character.root.position.y < -0.5);
  assert.ok(character.bone('head').matrixWorld.elements[13] > 0);
  pose('swim', 'walk', 0.1);
  assert.notEqual(stroke, character.bone('armL').rotation.x);
  pose();
  assert.ok(!wake.visible);
  assert.equal(character.root.position.y, 0);
});

test('a supporting pair stays near the ground and the rower reaches both grips through a stroke', t => {
  const { root, pose, character } = rider(t);
  for (let frame = 0; frame < 30; frame++) {
    pose('mount', 'walk', 1 / 60);
    const contact = name => new THREE.Box3().setFromObject(root.getObjectByName(name), true).min.y;
    assert.ok(Math.abs(Math.min(contact('foreLeft'), contact('foreRight'))) < 1 / 32);
    assert.ok(Math.abs(Math.min(contact('hindLeft'), contact('hindRight'))) < 1 / 32);
  }
  for (let frame = 0; frame < 72; frame++) {
    pose('boat', 'walk', 1 / 60);
    for (const side of [1, -1]) {
      const hand = character.bone(side === 1 ? 'handL' : 'handR');
      const oar = root.getObjectByName(side === 1 ? 'oarLeft' : 'oarRight');
      const fist = hand.localToWorld(new THREE.Vector3(0, -2 / 32, 0));
      const grip = oar.localToWorld(new THREE.Vector3(-side * 9 / 32, 0, 0));
      assert.ok(fist.distanceTo(grip) < 3 / 32, `missed grip by ${fist.distanceTo(grip) * 32} voxels`);
    }
  }
});

test('reduced motion keeps each still pose legible without oscillation', t => {

  const { root, pose, character } = rider(t, true);
  for (const travel of ['boat', 'mount', 'swim']) {
    pose(travel, 'walk');
    const frame = [];
    root.traverseVisible(o => frame.push(o.matrixWorld.clone()));
    pose(travel, 'walk', 0.4);
    root.traverseVisible(o => assert.ok(o.matrixWorld.equals(frame.shift()), o.name));
    assert.equal(frame.length, 0);
    assert.notEqual(character.root.position.y, 0);
  }
});

test('nearby riders share only GPU resources and release them exactly once, never the character', t => {
  const a = rider(t), b = rider(t);
  a.pose('mount');
  b.pose('mount');
  const horse = a.root.getObjectByName('horse');
  const assets = resources(horse), other = resources(b.root.getObjectByName('horse'));
  assert.ok(assets.size > 1 && assets.size <= 10);
  for (const item of assets) assert.ok(other.has(item));
  const disposed = [];
  for (const item of assets) item.addEventListener('dispose', () => disposed.push(item));
  a.pose('mount', 'walk', 0.06);
  assert.equal(b.root.getObjectByName('foreLeft').rotation.x, 0);
  a.visual.dispose();
  assert.equal(disposed.length, 0);
  assert.deepEqual(a.root.children, [a.character.root]);
  assert.equal(a.character.root.position.y, 0);
  b.visual.dispose();
  assert.equal(disposed.length, assets.size);
  assert.equal(new Set(disposed).size, assets.size);
});

// The animation belongs to the actor's one frame loop: even standing still,
// borrowing and giving back travel need no simulated step or extra timer.
test('real local actor receives borrowed travel immediately and settles across the waterline', t => {
  const scene = new THREE.Scene();
  const actors = createVillageActors({
    scene, me: 'traveller', names: new Map(), createTravelVisual,
    district: { height: () => 0, ground: (x, z) => z >= 1 ? 'water' : 'sand' },
  });
  t.after(() => actors.dispose());
  const step = (z, travel) => actors.update(1 / 60, { x: 0, z, yaw: 0, mode: 'idle', travel });
  step(0, 'mount');
  const character = scene.getObjectByName('character');
  assert.ok(scene.getObjectByName('horse').visible);
  assert.ok(character.position.y > 0.6);
  step(0);
  assert.equal(character.position.y, 0);
  step(1, 'swim');
  assert.ok(character.position.y < 0 && character.position.y > -0.5);
  for (let i = 0; i < 15; i++) step(1, 'swim');
  assert.ok(character.position.y < -0.6);
  step(0);
  assert.ok(character.position.y < 0 && character.position.y > -0.6);
  for (let i = 0; i < 15; i++) step(0);
  assert.equal(character.position.y, 0);
  step(1, 'boat');
  assert.ok(scene.getObjectByName('skiff').visible);
  actors.dispose();
  assert.equal(scene.children.length, 0);
});
