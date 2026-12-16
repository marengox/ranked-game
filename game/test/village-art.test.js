import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { skyLook } from '../src/home/sky-look.js';
import { createVillageArt } from '../src/village/art/index.js';

const near = (value, expected) => assert.ok(Math.abs(value - expected) < 0.001, `${value} vs ${expected}`);

function street() {
  return {
    homes: [0, 14, 1400].map((x, id) => ({ id, center: { x, z: -11 }, door: { x, z: -6 } })),
    trees: [], fountain: { x: 1, z: 0 },
  };
}

test('district art shares street meshes, lines up the real doorway and releases its resources', () => {
  const district = {
    ...street(),
    trees: [{ kind: 'oak', x: -10, z: 5 }, { kind: 'willow', x: 12, z: 6 }],
  };
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(1, 10, 15);
  const { root, update, dispose } = createVillageArt({ district, reducedMotion: true, camera });
  const scene = new THREE.Scene();
  scene.add(root);
  scene.updateMatrixWorld();
  const houses = root.children.filter(m => m.userData.homeId != null);
  assert.deepEqual(houses.map(m => m.userData.homeId), [0, 1]);
  assert.equal(houses[0].geometry, houses[1].geometry);
  // Measure the solid shell, not the light falling beyond its walls.
  const bounds = new THREE.Box3().setFromBufferAttribute(houses[0].geometry.attributes.position);
  near(bounds.min.x, -177 / 32);
  near(bounds.max.x, 177 / 32);
  near(bounds.max.y, 228 / 32);
  for (const [i, house] of houses.entries()) {
    const { x, z } = district.homes[i].door;
    const deck = new THREE.Raycaster(new THREE.Vector3(x, 1, z), new THREE.Vector3(0, -1, 0));
    const hit = deck.intersectObject(house)[0];
    assert.ok(hit.point.y > 0 && hit.point.y < 0.015);
    // The same deck face darkens toward the house without another draw.
    const { position, color } = house.geometry.attributes;
    const corners = [hit.face.a, hit.face.b, hit.face.c].sort((a, b) => position.getZ(a) - position.getZ(b));
    assert.ok(color.getX(corners[0]) < color.getX(corners[2]));
    const wall = (dx, y) => new THREE.Raycaster(new THREE.Vector3(x + dx, y, z), new THREE.Vector3(0, 0, -1), 0, 1)
      .intersectObject(house).length;
    for (const dx of [-0.99, 0, 0.99]) {
      assert.ok(wall(dx, 1.99));
      assert.ok(wall(dx, 2.01));
    }
    for (const dx of [-1.01, 1.01]) assert.ok(wall(dx, 1));
  }

  const fountain = root.getObjectByName('fountain');
  const basin = new THREE.Box3().setFromObject(fountain);
  near(basin.min.x, 1 - 43.5 / 32);
  near(basin.max.z, 43.5 / 32);
  near(basin.max.y, 83 / 32);
  const medlar = root.getObjectByName('oak');
  const willow = root.getObjectByName('willow');
  const rail = root.getObjectByName('rail');
  near(new THREE.Box3().setFromObject(medlar).max.y, 168 / 32);
  assert.ok(new THREE.Box3().setFromObject(willow).max.y > 3.8);
  assert.ok(new THREE.Box3().setFromObject(rail).max.z < -6.75);
  const resources = new Set();
  root.traverse(m => {
    if (!m.isMesh) return;
    resources.add(m.geometry);
    resources.add(m.material);
    if (m.parent === root) assert.ok(m.castShadow && m.receiveShadow);
    assert.ok(new THREE.Box3().setFromObject(m).max.y > 0);
  });
  const opaque = fountain.material;
  update(1 / 60, { x: 1, z: -1.75 });
  assert.ok(fountain.material.opacity < 1);
  resources.add(fountain.material);
  update(1 / 60, { x: 1, z: 2 });
  assert.equal(fountain.material, opaque);

  camera.position.set(-10, 10, 19);
  update(1 / 60, { x: -10, z: 4 });
  assert.ok(medlar.material.opacity < 1);
  camera.position.set(0, 8, -15);
  update(1 / 60, { x: 0, z: -4 });
  assert.ok(houses[0].material.opacity < 1);
  resources.add(houses[0].material);
  assert.equal(houses[1].material, opaque);
  const sight = new THREE.Raycaster(camera.position.clone(), new THREE.Vector3(0, 0.75, -4).sub(camera.position).normalize());
  assert.equal(sight.intersectObject(root).length, 0);
  camera.position.set(0, 8, 7);
  update(1 / 60, { x: 0, z: -4 });
  assert.equal(houses[0].material, opaque);
  assert.ok(sight.intersectObject(root).length);
  update(1 / 60, { x: 1400, z: -3 });
  const far = root.children.filter(m => m.userData.homeId != null);
  assert.deepEqual(far.map(m => m.userData.homeId), [2]);
  assert.equal(far[0].geometry, houses[0].geometry);

  const released = new Set();
  for (const resource of resources) resource.addEventListener('dispose', () => {
    assert.ok(!released.has(resource));
    released.add(resource);
  });
  dispose();
  dispose();
  assert.equal(released.size, resources.size);
  assert.equal(root.parent, null);
});

test('graded lots face their gates: the landing, hinged leaves, glass and side rail follow the shell', t => {
  const homes = [
    { center: { x: -30, y: 8, z: -20 }, front: { x: 1, z: 0 } },
    { center: { x: 30, y: -4, z: -20 }, front: { x: -1, z: 0 } },
    { center: { x: -30, y: 2, z: 20 }, front: { x: 0, z: -1 } },
    { center: { x: 30, y: 5, z: 20 }, front: { x: 0, z: 1 } },
  ].map(({ center, front }, id) => ({
    id, center, front,
    door: { x: center.x + 5 * front.x, z: center.z + 5 * front.z },
    gate: { x: center.x + 8 * front.x, z: center.z + 8 * front.z },
  }));
  const district = { ...street(), homes };
  const { root, setDoor, dispose } = createVillageArt({ district });
  t.after(dispose);
  root.updateMatrixWorld();
  for (const { id, center, front, door, gate } of homes) {
    const down = new THREE.Vector3(0, -1, 0);
    const deck = new THREE.Raycaster(new THREE.Vector3(door.x, center.y + 1, door.z), down);
    const landing = deck.intersectObject(root)[0];
    assert.equal(landing.object.userData.homeId, id);
    assert.ok(landing.point.y > center.y && landing.point.y < center.y + 0.015);

    const inward = new THREE.Vector3(-front.x, 0, -front.z);
    function pick(across, height) {
      const eye = new THREE.Vector3(gate.x + front.z * across, center.y + height, gate.z - front.x * across);
      const hit = new THREE.Raycaster(eye, inward).intersectObject(root)[0];
      assert.equal(hit.object.userData.homeId, id);
      return hit;
    }
    assert.ok(pick(3.55, 1.75).object.material.isMeshPhongMaterial);
    for (const side of [-0.5, 0.5]) {
      const leaf = pick(side, 1);
      assert.ok(leaf.distance > 3.6 && leaf.distance < 4);
    }
    setDoor(id, 1);
    root.updateMatrixWorld();
    for (const side of [-0.5, 0.5]) assert.ok(pick(side, 1).distance > 5);

    const side = new THREE.Vector3(center.x + front.z * 5.7, center.y + 2, center.z - front.x * 5.7)
      .addScaledVector(inward, 0.5);
    const rail = new THREE.Raycaster(side, down).intersectObject(root)[0];
    assert.equal(rail.object.name, 'rail');
    near(rail.point.y, center.y + 1);
  }
});

test('a front view keeps the open house solid while the walker crosses the threshold', t => {
  // Start with Dev's west-facing demo lot and repeat the same crossing at every heading.
  const homes = [
    { x: -1, z: 0 }, { x: 1, z: 0 }, { x: 0, z: -1 }, { x: 0, z: 1 },
  ].map((front, id) => ({ id, front, center: { x: 9 + 24 * id, y: 0.25, z: 22 } }));
  const district = { ...street(), homes, height: () => 0.25 };
  const camera = new THREE.PerspectiveCamera();
  const { root, update, setDoor, dispose } = createVillageArt({ district, camera });
  t.after(dispose);
  for (const { id, center, front } of homes) {
    const house = root.children.find(m => m.userData.homeId === id);
    function frame(depth, open, eye = 11.73, across = 0) {
      const x = center.x + depth * front.x + across * front.z;
      const z = center.z + depth * front.z - across * front.x;
      camera.position.set(x + front.x * eye, center.y + 8.52, z + front.z * eye);
      setDoor(id, open);
      update(0, { x, z });
    }

    // The first return frame starts 1.45 cells past the landing.
    for (const depth of [3.55, 4.15]) {
      frame(depth, 1);
      assert.equal(house.material.opacity, 1);
      assert.ok(house.children.every(m => m.visible));
      assert.equal(root.userData.canPickHome(id), true);
    }
    // A closed door, a rear view, the adjacent wall and a walker behind the house.
    for (const args of [[3.55, 0], [3.55, 1, -11.73], [3.55, 1, 11.73, 2], [-6, 1]]) {
      frame(...args);
      assert.ok(house.material.opacity < 1);
      assert.equal(root.userData.canPickHome(id), false);
    }
  }
});

test('the east-facing wall and roof cut away at their graded height without swallowing the porch', t => {
  const home = { id: 3, center: { x: 20, y: 8, z: 10 }, front: { x: 1, z: 0 } };
  const district = { ...street(), homes: [home], height: () => 8 };
  const camera = new THREE.PerspectiveCamera();
  const { root, update, dispose } = createVillageArt({ district, camera });
  t.after(dispose);
  root.updateMatrixWorld();
  const house = root.getObjectByName('wood');
  const { canPickHome } = root.userData;
  camera.position.set(25, 10, 18);
  update(0, { x: 25, z: 2 });
  assert.equal(house.material.opacity, 1);
  assert.equal(canPickHome(home.id), true);
  camera.position.set(24, 10, 18);
  update(0, { x: 24, z: 2 });
  assert.ok(house.material.opacity < 1);
  assert.equal(canPickHome(home.id), false);
  camera.position.set(24.5, 10, 18);
  update(0, { x: 24.5, z: 2 });
  assert.equal(house.material.opacity, 1);
  camera.position.set(24.5, 15, 18);
  update(0, { x: 24.5, z: 2 });
  assert.ok(house.material.opacity < 1);
  const ray = new THREE.Raycaster(new THREE.Vector3(28, 9, 10), new THREE.Vector3(-1, 0, 0));
  assert.equal(ray.intersectObject(root).length, 0);
  assert.equal(canPickHome(home.id), false);
  camera.position.set(34, 13, 10);
  update(0, { x: 25, z: 10 });
  assert.equal(ray.intersectObject(root)[0].object.userData.homeId, home.id);
  assert.equal(canPickHome(home.id), true);
});

test('stream from spawn and along Z beyond fog and camera reach, including raised street trees', t => {
  const district = {
    ...street(), spawn: { x: 0, z: 500 }, height: () => 9,
    homes: [500, 640, -500].map((z, id) => ({ id, center: { x: 12, y: 9, z } })),
    trees: [{ x: 0, y: 9, z: 503, kind: 'oak' }, { x: 0, y: 9, z: -497, kind: 'willow' }],
  };
  const camera = new THREE.PerspectiveCamera();
  const { root, update, dispose } = createVillageArt({ district, camera });
  t.after(dispose);
  const addresses = () => root.children.filter(m => m.name === 'wood').map(m => m.userData.homeId);
  assert.deepEqual(addresses(), [0, 1]);
  assert.equal(root.userData.canPickHome(2), false);
  assert.equal(root.getObjectByName('willow'), undefined);
  for (const [z, name] of [[500, 'oak'], [-500, 'willow']]) {
    camera.position.set(0, 15, z + 15);
    update(0, { x: 0, z });
    const tree = root.getObjectByName(name);
    near(tree.getWorldPosition(new THREE.Vector3()).y, 9);
    assert.ok(tree.material.opacity < 1);
    camera.position.set(0, 15, z - 15);
    update(0, { x: 0, z });
    assert.equal(tree.material.opacity, 1);
  }
  assert.deepEqual(addresses(), [2]);
  assert.equal(root.userData.canPickHome(0), false);
  assert.equal(root.userData.canPickHome(2), true);
  assert.equal(root.getObjectByName('oak'), undefined);
});

test('the fountain stays solid beside the camera or just off the walker sightline', t => {
  const district = { ...street(), homes: [] };
  const camera = new THREE.PerspectiveCamera();
  const { root, update, dispose } = createVillageArt({ district, camera });
  t.after(dispose);
  const basin = root.getObjectByName('fountain');
  camera.position.set(3, 2, 0);
  update(0, { x: 3, z: -5 });
  assert.ok(basin.visible);
  camera.position.set(2.1, 8, 12);
  update(0, { x: 2.1, z: -2 });
  assert.equal(basin.material.opacity, 1);
});

test('a single active doorway opens in place across address changes and street culling', t => {
  const district = street();
  const { root, setDoor, update, dispose } = createVillageArt({ district });
  t.after(dispose);
  function depth(id) {
    root.updateMatrixWorld();
    const x = district.homes[id].center.x;
    const ray = new THREE.Raycaster(new THREE.Vector3(x+0.5, 1, -6), new THREE.Vector3(0, 0, -1));
    const hit = ray.intersectObject(root)[0];
    assert.equal(hit.object.userData.homeId, id);
    return hit.distance;
  }
  assert.ok(depth(0) < 1);
  setDoor(0, 0.5);
  const half = depth(0);
  assert.ok(half > 1 && half < 2);
  setDoor(0, 0.5);
  near(depth(0), half);
  setDoor(0, 1);
  assert.ok(depth(0) > 2);
  assert.ok(depth(1) < 1);
  setDoor(1, 1);
  assert.ok(depth(0) < 1);
  assert.ok(depth(1) > 2);
  setDoor(1, 0);
  assert.ok(depth(1) < 1);
  setDoor(2, 1);
  update(0, { x: 1400, z: -3 });
  assert.ok(depth(2) > 2);
  setDoor(null);
  assert.ok(depth(2) < 1);
});

test('daylight glass and evening spill share batches, without a light or pick blocker per pane', t => {
  const district = street();
  const { root, update, dispose } = createVillageArt({ district });
  t.after(dispose);
  root.updateMatrixWorld();
  const pose = { x: 0, z: -3 };
  function pane(x) {
    const ray = new THREE.Raycaster(new THREE.Vector3(x+3.55, 1.75, -5), new THREE.Vector3(0, 0, -1));
    return ray.intersectObject(root)[0].object;
  }
  const first = pane(0), next = pane(14);
  assert.equal(first.userData.homeId, 0);
  assert.equal(next.userData.homeId, 1);
  assert.equal(first.geometry, next.geometry);
  assert.equal(first.material, next.material);
  const glass = first.material;
  assert.ok(glass.color.b > glass.color.r && glass.shininess > 0);
  assert.equal(glass.emissiveIntensity, 0);
  const glow = first.parent.children.find(m => m.material?.transparent);
  assert.ok(!glow.material.visible && !glow.material.depthWrite);
  update(0, pose, skyLook({ phase: 'dusk' }));
  const dusk = glass.emissiveIntensity;
  assert.ok(dusk > 0 && glow.material.visible && glow.material.opacity > 0);
  update(0, pose, skyLook({ phase: 'night' }));
  assert.ok(glass.emissiveIntensity > dusk);
  assert.ok(glass.emissive.r > glass.emissive.b && glass.color.r > glass.color.b);
  assert.equal(pane(0), first);
  root.traverse(m => assert.ok(!m.isLight));
  update(0, pose, skyLook());
  assert.equal(glass.emissiveIntensity, 0);
  assert.ok(!glow.material.visible);
});
