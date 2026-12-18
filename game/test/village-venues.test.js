import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createHarbour } from '../src/village/art/harbour.js';
import { createVenues } from '../src/village/art/venues.js';

const shops = ['guild', 'tavern', 'stable', 'library', 'market', 'forge'];
function venue(kind, x = 0, front = { x: 0, z: 1 }, village = 0) {
  return {
    id: village ? `${kind}-${village}` : kind, kind, village, front,
    x: x + front.x * 1.5, y: 1, z: front.z * 1.5, center: { x, y: 1, z: 0 },
  };
}

function meshes(root, id) {
  const result = [];
  root.traverse(m => {
    if (m.isMesh && m.userData.interactionId === id) result.push(m);
  });
  return result;
}

test('the six workshops and large halls face the lane, fit the collision boxes and have clickable facades', t => {
  const fronts = [{ x: 0, z: 1 }, { x: 1, z: 0 }, { x: 0, z: -1 }, { x: -1, z: 0 }];
  const hallFootprints = { guild: [12, 10], tavern: [10, 8], library: [10, 8] };
  const venues = shops.map((kind, i) => {
    const front = fronts[i % 4];
    const fp = hallFootprints[kind];
    const x = i * 20;
    const dist = fp ? fp[1] / 2 + 1.5 : 1.5;
    return {
      ...venue(kind, x, front),
      x: x + front.x * dist,
      z: front.z * dist,
      ...(fp ? { enterable: true, hallKind: kind, footprint: fp } : {}),
    };
  });
  const { root, dispose } = createVenues({ district: { venues } });
  t.after(dispose);
  root.updateMatrixWorld();
  const roofs = new Set();
  for (const { id, kind, center, front, x, y, z, footprint } of venues) {
    const parts = meshes(root, id);
    assert.ok(parts.length && parts.length <= 3, id);
    const triangles = parts.reduce((n, m) => n + m.geometry.index.count / 3, 0);
    const maxTris = footprint ? 26000 : 8000;
    assert.ok(triangles <= maxTris, `${id} uses ${triangles} triangles (max ${maxTris})`);
    const bounds = new THREE.Box3();
    for (const mesh of parts) {
      const { geometry, material } = mesh;
      assert.ok(material.isMeshLambertMaterial && material.vertexColors && material.fog);
      assert.ok(!geometry.userData.hullGeometry);
      const p = new THREE.Vector3();
      const { position } = geometry.attributes;
      for (let i = 0; i < position.count; i++) {
        p.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld).sub(center);
        bounds.expandByPoint(p);
        if (!footprint) {
          const u = Math.abs(front.z * p.x - front.x * p.z), v = front.x * p.x + front.z * p.z;
          if (v > 0.001 && p.y < 1.75) {
            assert.ok(u >= 1.624 && v >= 1.499 && v <= 1.876, `${id} intrudes into the entry: ${u},${v}`);
          }
        }
      }
    }
    const [w, d] = footprint ?? [4, 4];
    const hx = front.z !== 0 ? w / 2 : d / 2;
    const hz = front.z !== 0 ? d / 2 : w / 2;
    assert.ok(bounds.min.x >= -hx - 0.001 && bounds.max.x <= hx + 0.001, `${id} x bounds`);
    assert.ok(bounds.min.z >= -hz - 0.001 && bounds.max.z <= hz + 0.001, `${id} z bounds`);
    const maxY = footprint ? 14 : 10;
    assert.ok(bounds.min.y === 0 && bounds.max.y > 2.6 && bounds.max.y <= maxY, `${id} y bounds (${bounds.max.y})`);
    roofs.add(bounds.max.y);
    const ray = new THREE.Raycaster(new THREE.Vector3(x, y + 0.78, z),
      new THREE.Vector3(-front.x, 0, -front.z), 0, footprint ? 5 : 3);
    const hit = ray.intersectObject(root)[0];
    assert.equal(hit?.object.userData.interactionId, id);
    assert.ok(hit.distance >= 1.4, `${id} hit distance ${hit.distance}`);
  }
  assert.ok(roofs.size >= 4, 'varied roofline');
});

test('fishing rack sits on the pier edge, not on the two-cell approach or berth', t => {
  const harbour = { ...venue('harbour'), x: -13.5, y: 0, z: 52 };
  const { root, dispose } = createVenues({ district: { venues: [harbour] } });
  t.after(dispose);
  root.updateMatrixWorld();
  const box = new THREE.Box3().setFromObject(root);
  assert.ok(box.min.x >= -11.875 && box.max.x <= -11.125);
  assert.ok(box.min.z >= 53.125 && box.max.z <= 53.875);
  assert.ok(box.min.y === 0 && box.max.y > 1.4);
  const pier = createHarbour();
  t.after(pier.dispose);
  pier.root.updateMatrixWorld();
  for (const prop of pier.root.children) {
    assert.ok(!box.intersectsBox(new THREE.Box3().setFromObject(prop)), prop.name);
  }
  const ray = new THREE.Raycaster(new THREE.Vector3(-11.5, 0.45, 52), new THREE.Vector3(0, 0, 1));
  assert.equal(ray.intersectObject(root)[0]?.object.userData.interactionId, 'harbour');
});

test('night lights, local cutaway and picking follow the actual camera-to-walker segment', t => {
  const camera = new THREE.PerspectiveCamera();
  const district = { venues: [venue('forge')], height: () => 1 };
  const { root, update, dispose } = createVenues({ district, camera, reducedMotion: true });
  t.after(dispose);
  root.updateMatrixWorld();
  const pose = { x: 0, z: 1 };
  const parts = meshes(root, 'forge');
  const fromAbove = new THREE.Raycaster(new THREE.Vector3(0, 10, 1), new THREE.Vector3(0, -1, 0));
  const roof = fromAbove.intersectObject(root)[0].object;
  const opaque = roof.material;
  camera.position.set(0, 10, 1);
  update(0, pose, { night: 1 });
  const lamp = parts.find(m => m.material.emissiveIntensity > 0 && m.material.emissive.getHex());
  assert.ok(lamp);
  assert.ok(roof.material.opacity < 0.3);
  assert.equal(fromAbove.intersectObject(root).length, 0);
  camera.position.set(0, 2, -8);
  update(0, pose, { night: 0 });
  assert.equal(lamp.material.emissiveIntensity, 0);
  const behind = new THREE.Raycaster(camera.position, new THREE.Vector3(0, 0, 1), 0, 9);
  assert.equal(behind.intersectObject(root).length, 0);
  camera.position.set(0, 2, 8);
  update(0, pose);
  assert.equal(roof.material, opaque);
  assert.equal(fromAbove.intersectObject(root)[0]?.object, roof);
});

test('an elevated orbit reveals the trade counter on entry, including rotated workshops', t => {
  const camera = new THREE.PerspectiveCamera();
  const shop = venue('market', 40, { x: 1, z: 0 });
  const district = { venues: [shop], height: () => 1 };
  const { root, update, dispose } = createVenues({ district, camera });
  t.after(dispose);
  root.updateMatrixWorld();
  camera.position.set(53, 11, 0);
  const aim = new THREE.Vector3(40, 1.7, 0).sub(camera.position).normalize();
  const sight = new THREE.Raycaster(camera.position.clone(), aim);
  const front = () => sight.intersectObject(root)[0];
  update(0, { x: 44, z: 0 });
  assert.ok(front().point.y > 3, 'sign visible from street');
  update(0, shop);
  assert.equal(front().object.userData.interactionId, 'market');
  assert.ok(front().point.y < 2.6, 'produce and counter exposed from porch');
});


test('only nearby venues attach, repeated workshops share resources and teardown releases each once', () => {
  const venues = [venue('forge'), venue('forge', 400, undefined, 1), venue('forge', 140, undefined, 2)];
  const { root, update, dispose } = createVenues({ district: { venues } });
  new THREE.Scene().add(root);
  const local = meshes(root, 'forge');
  assert.ok(local.length);
  assert.equal(meshes(root, 'forge-1').length, 0);
  assert.equal(meshes(root, 'forge-2').length, local.length, 'also cover wide orbit and the next street refresh');
  update(0, { x: 400, z: 0 });
  assert.equal(meshes(root, 'forge-2').length, 0);
  assert.equal(meshes(root, 'forge').length, 0);
  const distant = meshes(root, 'forge-1');
  assert.equal(distant.length, local.length);
  const resources = new Set(local.flatMap(m => [m.geometry, m.material]));
  for (const mesh of distant) assert.ok(resources.has(mesh.geometry) && resources.has(mesh.material));
  const released = [];
  for (const r of resources) r.addEventListener('dispose', () => released.push(r));
  dispose();
  dispose();
  assert.equal(root.parent, null);
  assert.equal(root.children.length, 0);
  assert.equal(released.length, resources.size);
  assert.deepEqual(new Set(released), resources);
});

test('a district without venues mounts and releases an empty root', () => {
  const { root, update, dispose } = createVenues({ district: {} });
  new THREE.Scene().add(root);
  update(0, { x: 1, z: 2 });
  dispose();
  assert.equal(root.parent, null);
  assert.equal(root.children.length, 0);
});
