import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { THEMES } from '../src/game/world.js';
import { skyForScheme } from '../src/game/sky.js';
import { ringLayout } from '../src/env/combat.js';

// Only the sky and effects need a canvas. Build the actual scene graph and
// raycast the solid voxel surfaces, not the painted shadows or particles.
function canvas() {
  const createImageData = (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) });
  const ctx = {
    createImageData, getImageData: (x, y, w, h) => createImageData(w, h),
    putImageData() {}, drawImage() {}, fillRect() {}, clearRect() {},
    save() {}, restore() {}, beginPath() {}, arc() {}, clip() {},
  };
  return { getContext: () => ctx };
}

for (const theme of Object.keys(THEMES)) {
  test(`${theme}: the boss, moving podium and raid all stand on voxel surfaces`, async t => {
    const { createEnvironment } = await import(`../src/env/${theme}/index.js`);
    const previous = globalThis.document;
    globalThis.document = { createElement: canvas };
    t.after(() => { if (previous) globalThis.document = previous; else delete globalThis.document; });

    const env = createEnvironment({ THREE, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera() });
    const { boss, plinths, raid } = env.stage;
    const solids = [], resources = new Set();
    env.root.traverse(obj => {
      if (!obj.isMesh || !obj.geometry.userData.voxelScale) return;
      solids.push(obj);
      if (obj.isInstancedMesh) resources.add(obj);
      resources.add(obj.geometry);
      for (const m of [obj.material].flat()) resources.add(m);
    });
    for (const r of resources) r.addEventListener('dispose', () => resources.delete(r));

    const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0), 0, 2);
    function checkFeet({ x, y, z }, who) {
      ray.ray.origin.set(x, y + 1.4, z);
      const hit = ray.intersectObjects(solids, false)[0];
      assert.ok(hit, `${who} has no voxel surface underfoot`);
      assert.ok(Math.abs(hit.point.y - y) < 0.001, `${who} stands at ${y}, art is at ${hit.point.y}`);
    }

    try {
      env.setSky(skyForScheme('light'));
      env.update(1 / 60, 1);
      env.root.updateMatrixWorld(true);
      checkFeet(boss, 'boss');
      env.stage.players.forEach((p, i) => checkFeet(p, `rank ${i + 1}`));

      // Move the podium as the scene does when the players' locations arrive.
      // The larger roster reaches the edges (rank 33 used to intersect a churchyard rail).
      const places = Object.fromEntries(Array.from({ length: 36 }, (_, i) => [`player6-${i}`, i + 1]));
      const locations = { 'player6-0': { lon: -180 }, 'player6-1': { lon: -100 }, 'player6-2': { lon: -20 } };
      const ring = ringLayout(locations, places, { x: boss.x, z: boss.z, boss: boss.y, raid });
      plinths.forEach((obj, i) => obj.position.set(ring.players[i].x, 0, ring.players[i].z));
      env.setSky(skyForScheme('dark', { weather: 'snow', intensity: 1 }));
      env.update(1 / 60, 2);
      env.root.updateMatrixWorld(true);
      ring.players.forEach((p, i) => checkFeet(p, `raid rank ${i + 1}`));
    } finally {
      env.dispose();
    }
    assert.equal(resources.size, 0, 'release voxel geometries and materials when leaving for the village');
  });
}
