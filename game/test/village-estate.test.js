import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createDistrict } from '../src/world/district.js';
import { createVillageArt } from '../src/village/art/index.js';

const stages = ['wood', 'iron', 'bronze', 'silver', 'gold', 'platinum', 'diamond', 'challenger'];
const house = (art, id) => art.root.children.find(mesh => mesh.userData.homeId === id);
const windowOf = home => home.children.find(m => m.material?.isMeshPhongMaterial);
const bounds = home => new THREE.Box3().setFromBufferAttribute(home.geometry.attributes.position);

function pick(home, x, y, z = 8, direction = [0, 0, -1]) {
  home.updateWorldMatrix(true, true);
  const origin = new THREE.Vector3(x, y, z).applyMatrix4(home.matrixWorld);
  const ray = new THREE.Raycaster(origin, new THREE.Vector3(...direction).transformDirection(home.matrixWorld));
  return ray.intersectObject(home)[0];
}

test('built stages change the skyline without moving the graded Gate, deck, glass or hinged leaves', t => {
  const addresses = stages.map((_, stage) => ({ id: stage, slot: stage, stage }));
  const district = createDistrict({ seed: 'demo', addresses });
  const before = structuredClone(district.homes);
  const art = createVillageArt({ district });
  t.after(art.dispose);
  const wood = house(art, 0);
  let peak = 0;
  for (const { id, stage, gate, center, front } of district.homes) {
    const home = house(art, id);
    assert.equal(home.name, stages[stage]);
    assert.equal(home.children.length, wood.children.length);
    assert.equal(home.material, wood.material);
    assert.equal(windowOf(home).material, windowOf(wood).material);
    assert.ok(home.castShadow && home.receiveShadow);
    const { min, max } = bounds(home);
    assert.ok(max.y > peak, `${home.name}: ${max.y} after ${peak}`);
    peak = max.y;
    assert.ok(min.x >= -5.54 && max.x <= 5.54 && min.z >= -4.82 && max.z < 6.01);
    if (stage > 0) {
      // The existing porch awning reaches 101/32. No new wall or turret
      // projects past the collision footprint, even on the highest ranks.
      const { position } = home.geometry.attributes;
      for (let i = 0; i < position.count; i++) {
        if (position.getY(i) <= 3.16) continue;
        assert.ok(Math.abs(position.getX(i)) <= 5.25 && Math.abs(position.getZ(i)) <= 4.25, home.name);
      }
    }
    assert.ok(home.geometry.index.count <= wood.geometry.index.count, home.name);
    assert.ok(home.localToWorld(new THREE.Vector3(0, 0, 8))
      .distanceTo(new THREE.Vector3(gate.x, center.y, gate.z)) < 1e-6);
    assert.ok(district.clear(gate.x, gate.z));
    assert.ok(!district.clear(center.x + front.x * 4, center.z + front.z * 4));
    const deck = pick(home, 0, 1, 5, [0, -1, 0]);
    assert.ok(deck.point.y > center.y && deck.point.y < center.y + 0.015);
    assert.equal(pick(home, 3.55, 1.75).object, windowOf(home));
    for (const x of [-0.5, 0.5]) {
      const leaf = pick(home, x, 1);
      assert.equal(leaf.object.userData.homeId, id);
      assert.ok(leaf.distance > 3.6 && leaf.distance < 4);
    }
    art.setDoor(id, 1);
    for (const x of [-0.5, 0.5]) {
      const landing = pick(home, x, 1);
      assert.equal(landing.object.userData.homeId, id);
      assert.ok(landing.distance > 5 && landing.distance < 5.5);
    }
  }
  assert.ok(peak > 12);
  assert.deepEqual(district.homes, before);
});

function lot(id, slot, stage, x = 20 * slot) {
  return { id, slot, stage, center: { x, z: 0 } };
}

test('syncHomes refreshes only changed nearby lots, preserving an active door and the stage cache', t => {
  const homes = [lot('a', 0), lot('b', 1, 0), lot('c', 2, 7), lot('d', 3, 7), lot('e', 100, 7)];
  homes[0].rank = 'Challenger';
  const district = { homes, trees: [], fountain: { x: 0, z: 25 } };
  const art = createVillageArt({ district });
  t.after(art.dispose);
  const a = house(art, 'a'), b = house(art, 'b'), c = house(art, 'c'), d = house(art, 'd');
  assert.equal(a.name, 'wood');
  assert.equal(a.geometry, b.geometry);
  assert.ok(a.geometry !== c.geometry);
  assert.equal(c.geometry, d.geometry);
  assert.equal(house(art, 'e'), undefined);
  art.setDoor('a', 1);
  homes[0] = lot('a', 0, 7);
  homes[1] = { ...homes[1] };
  homes[2] = lot('c', 4, 7);
  homes.splice(3, 1);
  homes.push(lot('f', 3, 0));
  assert.equal(art.syncHomes(), true);
  assert.equal(house(art, 'b'), b);
  assert.equal(house(art, 'a').geometry, c.geometry);
  assert.equal(windowOf(house(art, 'a')).geometry, windowOf(c).geometry);
  assert.ok(pick(house(art, 'a'), 0.5, 1).distance > 5);
  assert.equal(house(art, 'c').position.x, 80);
  assert.equal(house(art, 'f').geometry, b.geometry);
  assert.equal(art.root.userData.canPickHome('d'), false);
  for (const old of [a, c, d]) assert.equal(old.parent, null);
  assert.equal(art.syncHomes(), false);
  homes.reverse();
  assert.equal(art.syncHomes(), false);
  assert.equal(house(art, 'b'), b);
  // A distant change doesn't invalidate the street's cached shadows.
  homes[1] = lot('e', 100, 6);
  assert.equal(art.syncHomes(), false);
  homes[1] = lot('e', 100, 7);
  art.update(0, { x: 2000, z: 5 });
  assert.equal(house(art, 'a'), undefined);
  assert.equal(house(art, 'e').geometry, c.geometry);
  homes[0] = lot('f', 101, 7);
  assert.equal(art.syncHomes(), true);
  assert.equal(house(art, 'f').geometry, c.geometry);
  art.update(0, { x: 0, z: 5 });
  assert.ok(pick(house(art, 'a'), 0.5, 1).distance > 5);
});

test('a real plot move reuses the detached estate; only shutdown releases its shared resources', t => {
  const district = createDistrict({ seed: 'demo', surveySize: 3 });
  const art = createVillageArt({ district });
  t.after(art.dispose);
  const released = new Map();
  function refresh(addresses) {
    assert.equal(district.syncHomes(addresses), true);
    assert.equal(art.syncHomes(), true);
    assert.equal(art.syncHomes(), false);
  }
  function watch(home) {
    home.traverse(mesh => {
      if (!mesh.isMesh) return;
      for (const resource of [mesh.geometry, mesh.material]) {
        if (released.has(resource)) continue;
        released.set(resource, 0);
        resource.addEventListener('dispose', () => released.set(resource, released.get(resource) + 1));
      }
    });
  }

  refresh([{ id: 'ada', slot: 0, stage: 4 }]);
  const first = house(art, 'ada');
  watch(first);
  const former = district.homes[0].center;
  refresh([{ id: 'ada', slot: 0, stage: 7 }]);
  watch(house(art, 'ada'));
  refresh([]);
  assert.equal(art.root.userData.canPickHome('ada'), false);
  assert.equal(district.clear(former.x, former.z), true);

  refresh([{ id: 'ada', slot: 2, stage: 4 }]);
  const moved = house(art, 'ada');
  assert.equal(moved.geometry, first.geometry);
  assert.equal(windowOf(moved).geometry, windowOf(first).geometry);
  const { center, gate } = district.homes[0];
  assert.ok(moved.localToWorld(new THREE.Vector3(0, 0, 8))
    .distanceTo(new THREE.Vector3(gate.x, center.y, gate.z)) < 1e-6);
  assert.equal(district.clear(center.x, center.z), false);
  assert.equal(pick(moved, 0.5, 1).object.userData.homeId, 'ada');
  for (const count of released.values()) assert.equal(count, 0);
  art.dispose();
  art.dispose();
  for (const count of released.values()) assert.equal(count, 1);
  assert.equal(art.syncHomes(), false);
  assert.equal(art.root.children.length, 0);
});

test('upper lights follow the sky, and each weather vane stands on the ridge', t => {
  const homes = stages.map((_, i) => lot(i, i, i, i*14));
  const district = { homes, trees: [], fountain: { x: 0, z: 25 } };
  const art = createVillageArt({ district });
  t.after(art.dispose);
  const glass = windowOf(house(art, 0)).material;
  assert.equal(glass.emissiveIntensity, 0);
  art.update(0, { x: 0, z: 7 }, { night: 1 });
  assert.equal(glass.emissiveIntensity, 1);
  assert.ok(glass.color.r > glass.color.b);
  for (const { id } of homes.slice(1)) {
    const home = house(art, id);
    const window = windowOf(home);
    const [x, y] = id < 3 ? [11.5, 43.5] : [2.5, 57.5];
    assert.equal(pick(home, x/8, y/8).object, window);
    assert.equal(window.material, glass);
    // Keep each lit quad on its reveal, not floating free in a cut-out.
    const { position, normal } = window.geometry.attributes;
    for (let i = 0; i < position.count; i += 4) {
      if (position.getY(i) < 3) continue;
      const centre = new THREE.Vector3().fromBufferAttribute(position, i)
        .lerp(new THREE.Vector3().fromBufferAttribute(position, i + 3), 0.5);
      const inward = new THREE.Vector3().fromBufferAttribute(normal, i).negate();
      window.localToWorld(centre);
      const ray = new THREE.Raycaster(centre, inward.transformDirection(window.matrixWorld), 0, 0.01);
      assert.ok(ray.intersectObject(home, false).length, `${home.name} pane ${i/4}`);
    }
    if (id === 7) {
      for (const side of [-1, 1]) assert.equal(pick(home, side*7, 89/8, -3/8, [-side, 0, 0]).object, window);
    }
    // Gold and Platinum: from the side, the brass stem meets the ridge
    // along its full height. A single missing course leaves the bird aloft.
    if (id === 4 || id === 5) {
      for (let h=70.5; h<77; h++) {
        const hit = pick(home, -6, h/8, 3, [1, 0, 0]);
        assert.ok(hit && Math.abs(hit.distance - 5.875) < 0.01, `${home.name} vane at ${h}`);
      }
    }
  }
  art.root.traverse(object => assert.ok(!object.isLight));
});

test('a high crossing of the crown fades the entire Home, but not the air beside its spire', t => {
  const district = { homes: [lot('castle', 0, 7)], trees: [], fountain: { x: 0, z: 25 } };
  const camera = new THREE.PerspectiveCamera();
  const art = createVillageArt({ district, camera });
  t.after(art.dispose);
  const home = house(art, 'castle');
  // Look across from a high bank. The main battlements stop below
  // 11.5; only the central lantern room reaches the first sightline.
  function cross(x, eyeHeight) {
    district.height = () => eyeHeight - 0.75;
    camera.position.set(x, eyeHeight, -10);
    art.update(0, { x, z: 10 });
  }
  camera.position.set(0, 8, 18);
  art.setDoor('castle', 1);
  art.update(0, { x: 0, z: 3.55 });
  assert.equal(art.root.userData.canPickHome('castle'), true);
  assert.equal(home.material.opacity, 1);
  art.setDoor(null);
  cross(0, 11.5);
  assert.ok(home.material.opacity < 1);
  assert.equal(windowOf(home).visible, false);
  assert.equal(art.root.userData.canPickHome('castle'), false);
  assert.equal(pick(home, 0, 1), undefined);
  cross(0, 13.75);
  assert.equal(art.root.userData.canPickHome('castle'), false);
  cross(3.5, 13.75);
  assert.equal(home.material.opacity, 1);
  assert.equal(windowOf(home).visible, true);
  assert.equal(art.root.userData.canPickHome('castle'), true);
  assert.equal(pick(home, 0, 1).object.userData.homeId, 'castle');
});
