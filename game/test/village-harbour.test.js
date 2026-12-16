import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { PLAYER_RADIUS } from '../src/home/grid.js';
import { createHarbour } from '../src/village/art/harbour.js';
import { createDistrict } from '../src/world/district.js';

test('Gullhaven lands the sculpts on their actual decking and leaves the approach and berth open', t => {
  const district = createDistrict({ seed: 'demo' });
  const { root, dispose } = createHarbour();
  t.after(dispose);
  root.updateMatrixWorld();

  const bounds = [];
  for (const [name, x, z, yaw, surface] of [
    ['pennant', -16.5, 52.5, Math.PI, 'plank'],
    ['bitts', -10.5, 52.5, Math.PI, 'plank'],
    ['fishbox', -17.5, 37.5, 0, 'cobble'],
    ['tilt', -9, 37.5, 0, 'cobble'],
  ]) {
    const mesh = root.getObjectByName(name);
    assert.deepEqual(mesh.position.toArray(), [x, 0, z]);
    assert.equal(mesh.rotation.y, yaw);
    assert.equal(district.clear(x, z), false, name + ' has a physical footprint');
    const box = new THREE.Box3().setFromObject(mesh);
    bounds.push(box);
    assert.equal(box.min.y, 0);
    if (name === 'tilt') assert.equal(box.max.x - box.min.x, 3.125);
    // Include overhangs, not just the anchor or feet.
    for (let i = Math.floor(box.min.x); i < box.max.x; i++) {
      for (let j = Math.floor(box.min.z); j < box.max.z; j++) {
        assert.equal(district.ground(i, j), surface, name);
        assert.equal(district.height(i, j), box.min.y, name);
      }
    }
  }

  // Two full cells from the end of the port road through the head of the pier.
  for (let z = 34; z < 54; z += 0.25) {
    for (let x = -14.5; x <= -12.5; x += 0.25) {
      assert.ok(district.clear(x, z));
      assert.equal(district.height(x, z), 0);
      const foot = new THREE.Vector3(x, 0, z);
      assert.ok(bounds.every(box => box.distanceToPoint(foot) > PLAYER_RADIUS));
    }
  }
  const berth = new THREE.Box3(new THREE.Vector3(-12, -1, 42), new THREE.Vector3(-10, 4, 51));
  assert.ok(bounds.every(box => !box.intersectsBox(berth)));
  for (let z = 42; z < 51; z++) assert.equal(district.ground(-11, z), 'water');
});

test('harbour fits the draw budget with lit, fogged meshes and releases each resource once', () => {
  const { root, dispose } = createHarbour();
  const scene = new THREE.Scene();
  scene.add(root);
  const resources = new Set();
  let draws = 0;
  root.traverse(node => {
    if (!node.isMesh) return;
    assert.ok(node.material.isMeshLambertMaterial && node.material.vertexColors && node.material.fog);
    assert.ok(!node.geometry.userData.hullGeometry);
    resources.add(node.material);
    resources.add(node.geometry);
    draws++;
  });
  assert.ok(draws > 0 && draws < 10);
  const disposed = [];
  for (const resource of resources) resource.addEventListener('dispose', () => disposed.push(resource));
  dispose();
  assert.equal(root.parent, null);
  assert.equal(root.children.length, 0);
  assert.equal(disposed.length, resources.size);
  assert.equal(new Set(disposed).size, resources.size);
});
