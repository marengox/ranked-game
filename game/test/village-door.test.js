import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createDoorKit } from '../src/village/art/door.js';
import { skyLook } from '../src/home/sky-look.js';

function hit(root, x, y, z = 1, direction = [0, 0, -1]) {
  root.updateMatrixWorld();
  const ray = new THREE.Raycaster(new THREE.Vector3(x, y, z), new THREE.Vector3(...direction));
  return ray.intersectObject(root).find(hit => hit.object.visible);
}

test('both halves of the Wood opening swing inward, revealing a pickable, floored landing', t => {
  const kit = createDoorKit();
  t.after(kit.dispose);
  const { root, open } = kit.make(0);
  const neighbor = kit.make(1);
  assert.ok(root.isGroup);
  for (const side of [-1, 1]) {
    const leaf = hit(root, side * 0.5, 1).object;
    assert.equal(leaf.userData.homeId, 0);
    assert.ok(!leaf.castShadow && !leaf.receiveShadow);
    for (const x of [0.01, 0.99]) {
      for (const y of [0.04, 1.99]) assert.equal(hit(root, side*x, y).object, leaf);
    }
    assert.ok(hit(root, side * 0.5, 1).point.z > 0);
    open(0.5);
    const midway = hit(root, side * 0.5, 1);
    assert.equal(midway.object, leaf);
    assert.ok(midway.point.z < 0 && midway.point.z > -1);
    open(1);
    assert.equal(hit(root, side * 0.9, 1).object, leaf);
    assert.ok(hit(neighbor.root, side * 0.5, 1).point.z > 0);
    for (const x of [0, 0.5]) {
      const back = hit(root, side*x, 1);
      assert.ok(back.point.z < -1 && back.point.z >= -1.5);
      assert.equal(back.object.userData.homeId, 0);
      for (const z of [-0.01, -0.55, -1.1]) {
        const floor = hit(root, side*x, 1, z, [0, -1, 0]);
        assert.ok(floor.point.y > 0 && floor.point.y < 0.05);
        assert.equal(floor.object.userData.homeId, 0);
      }
    }
    open(0.5);
    assert.ok(hit(root, side * 0.5, 1).point.distanceTo(midway.point) < 1e-6);
    open(0);
    assert.equal(hit(root, side * 0.5, 1).object, leaf);
  }
});

test('the doorstep wash follows opening and sky without intercepting clicks', t => {
  const kit = createDoorKit();
  t.after(kit.dispose);
  const { root, open } = kit.make('sparrow');
  const pool = root.children.find(mesh => mesh.material?.transparent);
  assert.ok(!pool.visible);
  open(1);
  assert.ok(pool.visible);
  assert.equal(hit(root, 0, 1, 0.5, [0, -1, 0]), undefined);
  const { material } = pool;
  assert.ok(material.color.r > material.color.b && !material.depthWrite);
  kit.setLook(skyLook());
  const day = material.opacity;
  kit.setLook(skyLook({ phase: 'dusk' }));
  const dusk = material.opacity;
  kit.setLook(skyLook({ phase: 'night' }));
  assert.ok(0 < day && day < dusk && dusk < material.opacity);
  open(0);
  assert.ok(!pool.visible);
});

test('kit shares all render resources between homes and releases them exactly once', () => {
  const kit = createDoorKit();
  function resources(id) {
    const { root } = kit.make(id);
    const out = new Set();
    root.traverse(m => {
      if (m.isMesh) out.add(m.geometry).add(m.material);
    });
    return out;
  }
  const first = resources(1), second = resources(2);
  const disposed = new Set();
  for (const resource of first) {
    assert.ok(second.has(resource));
    resource.addEventListener('dispose', () => {
      assert.ok(!disposed.has(resource));
      disposed.add(resource);
    });
  }
  kit.dispose();
  kit.dispose();
  assert.equal(disposed.size, first.size);
});
