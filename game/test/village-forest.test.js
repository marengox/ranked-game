import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { PLAYER_RADIUS } from '../src/home/grid.js';
import { createWoodland } from '../src/world/woodland.js';
import { createForest } from '../src/village/art/forest.js';

const height = (x, z) => (Math.floor(x) + Math.floor(z)) % 13 * 0.25;
const grass = () => 'grass';
const site = (x, z) => ({ y: height(x, z), temperature: 10, moisture: 0.5, depth: 1, soil: 'loam', slope: 0 });
const field = (seed = 'vale', ground = grass) => createWoodland({ seed, site, ground });

test('woodland streams the same groves across negative, split and revisited windows', () => {
  const woods = field();
  const trees = woods.treesIn(-96, -96, 96, 96);
  const parts = [];
  for (const [x0, x1] of [[-96, 4.5], [4.5, 96]]) {
    for (const [z0, z1] of [[-96, -45.5], [-45.5, 96]]) {
      parts.push(...woods.treesIn(x0, z0, x1, z1));
    }
  }
  assert.deepEqual(new Set(parts), new Set(trees));
  assert.equal(parts.length, trees.length);
  assert.ok(trees.length > 400 && trees.length < 1500);
  assert.deepEqual(new Set(trees.map(t => t.kind)), new Set(['fir', 'spruce', 'aspen']));
  for (const t of trees) {
    assert.equal(t.y, height(t.x, t.z));
    assert.ok(t.height >= 5 && t.height <= 12);
  }
  for (const [x, z] of [[-10000, 9999], [3000, -5000]]) {
    assert.ok(woods.treesIn(x, z, x + 128, z + 128).length > 100);
  }
  assert.deepEqual(woods.treesIn(-96, -96, 96, 96), trees);
  assert.notDeepEqual(field('ridge').treesIn(-96, -96, 96, 96), trees);
});

test('only grass grows trees and collision touches trunks plus the player, not whole crowns', () => {
  const materials = ['water', 'rock', 'snow', 'sand', 'plank', 'cobble', 'path', 'grass'];
  let calls = 0;
  function ground(x) {
    calls++;
    return materials[Math.abs(Math.floor(x)) % materials.length];
  }
  const woods = field('glen', ground);
  const trees = woods.treesIn(-96, -96, 96, 96);
  assert.ok(trees.length > 30);
  for (const t of trees) {
    assert.equal(ground(t.x), 'grass');
    const reach = t.radius + PLAYER_RADIUS;
    const before = calls;
    for (const sign of [1, -1]) {
      assert.ok(!woods.clear(t.x + sign * (reach - 0.001), t.z));
      assert.ok(woods.clear(t.x, t.z + sign * (reach + 0.001)));
    }
    assert.equal(calls, before);
  }
  for (const t of field('glen').treesIn(-96, -96, 96, 96)) {
    assert.equal(woods.clear(t.x, t.z), ground(t.x) !== 'grass');
  }
});

test('a reserved pass removes trees and collisions without rerolling adjoining groves', () => {
  const clearing = (x, z) => Math.abs(x - z / 3) < 8;
  const woods = createWoodland({ seed: 'vale', site, ground: grass, clearing });
  const trees = field().treesIn(-96, -96, 96, 96);
  const kept = trees.filter(t => !clearing(t.x, t.z));
  assert.ok(kept.length > 0 && kept.length < trees.length);
  assert.deepEqual(woods.treesIn(-96, -96, 96, 96), kept);
  for (const t of trees) assert.equal(woods.clear(t.x, t.z), clearing(t.x, t.z));
});

test('forest keeps all ten crowns, colours and planted heights out to the haze', context => {
  // Occupied extents in eighths of a cell, relative to the planted stem.
  const art = [
    ['rowan', 'aspen', -16, 16, 39, -13, 14],
    ['aspen', 'aspen', -12, 14, 62, -11, 11],
    ['oak', 'aspen', -23, 23, 49, -21, 21],
    ['alder', 'aspen', -15, 18, 44, -14, 15],
    ['beech', 'aspen', -20, 20, 54, -16, 16],
    ['spire', 'fir', -14, 13, 80, -13, 13],
    ['larch', 'fir', -18, 18, 61, -14, 13],
    ['fork', 'spruce', -17, 19, 54, -13, 13],
    ['blue', 'spruce', -18, 17, 71, -18, 17],
    ['rime', 'fir', -13, 12, 49, -10, 11],
  ];
  const trees = [4, 20, 50, 66].flatMap(distance => art.map(([species, kind, , , h], i) => ({
    x: i % 5 * 4 - 8, z: -distance - Math.floor(i / 5) * 4, y: i / 4,
    kind, species, radius: 0.22, height: h / 8 * 0.9, variation: 0,
  })));
  // Only the wide arm of this oak crosses the sightline, beyond nine stem radii.
  const oak = trees.find(tree => tree.species === 'oak');
  trees.push({ ...oak, x: 2.25, z: 6 });
  const camera = new THREE.PerspectiveCamera(47, 1.75, 0.1, 144);
  camera.position.set(0, 5, 12);
  camera.lookAt(0, 3, 0);
  const district = { woods: { treesIn: () => trees }, height: () => 0 };
  const { root, update, dispose } = createForest({ district, camera });
  update({ x: 0, z: 0 });
  const visible = root.children.filter(m => m.visible);
  const model = new THREE.Matrix4(), seen = new Set();
  const shapes = new Map(), tints = new Map();
  let triangles = 0;
  for (const mesh of visible) {
    const cost = mesh.geometry.index.count / 3;
    triangles += cost * mesh.count;
    assert.ok(!mesh.geometry.userData.hullGeometry);
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, model);
      const [x, y, z] = model.elements.slice(12, 15);
      const t = trees.find(tree => tree.x === x && tree.z === z);
      assert.ok(t && !seen.has(t));
      assert.equal(mesh.material.transparent, z === 6);
      seen.add(t);
      const bounds = new THREE.Box3().setFromBufferAttribute(mesh.geometry.attributes.position).applyMatrix4(model);
      assert.equal(y, t.y);
      assert.equal(bounds.min.y, y);
      assert.ok(Math.abs(bounds.max.y - y - t.height) < 0.001, t.species);
      const [, , left, right, , back, front] = art.find(([name]) => name === t.species);
      const unit = t.radius / 2;
      assert.ok(Math.abs(bounds.min.x - x - left * unit) < 0.001, t.species);
      assert.ok(Math.abs(bounds.max.x - x - right * unit) < 0.001, t.species);
      assert.ok(Math.abs(bounds.min.z - z - back * unit) < 0.001, t.species);
      assert.ok(Math.abs(bounds.max.z - z - front * unit) < 0.001, t.species);
      const color = new THREE.Color();
      mesh.getColorAt(i, color);
      if (shapes.has(t.species)) {
        assert.ok(mesh.geometry === shapes.get(t.species), `${t.species} changed shape at ${z}`);
        assert.deepEqual(color, tints.get(t.species));
      }
      shapes.set(t.species, mesh.geometry);
      tints.set(t.species, color);
      assert.equal(mesh.castShadow, z > -36, 'only the local trees cast');
    }
  }
  assert.equal(seen.size, trees.length);
  assert.equal(new Set(shapes.values()).size, art.length);
  context.diagnostic(`All species: ${seen.size} trees, ${visible.length} draws, ${triangles} triangles`);
  assert.ok(visible.length <= 21 && triangles < 38000);
  dispose();
});

test('forest shares legacy models, roots them on terrain and cuts only the camera segment', () => {
  const camera = new THREE.PerspectiveCamera(47, 1.6, 0.1, 144);
  const position = { x: -4.5, z: 30.5 };
  const trunk = { ...position, kind: 'spruce', y: 2.25, radius: 0.22, height: 8, variation: 0.1 };
  const trees = [4, -4, 16, -25, -70].map(dz => ({ ...trunk, z: trunk.z + dz }));
  const district = { woods: { treesIn: () => trees }, height: () => trunk.y };
  const forest = createForest({ district, camera });
  const scene = new THREE.Scene();
  scene.add(forest.root);
  function face(offset) {
    camera.position.set(position.x, 8, position.z + offset);
    camera.lookAt(position.x, 3, position.z);
    forest.update(position);
    return forest.root.children.filter(m => m.visible);
  }
  const visible = face(10);
  assert.equal(visible.length, 3); // Local casters, cutaway and unshadowed distance.
  assert.ok(visible.every(m => m.isInstancedMesh && m.geometry.attributes.color));
  assert.equal(visible.reduce((n, m) => n + m.count, 0), trees.length);
  const cut = visible.find(m => m.material.transparent);
  assert.equal(cut.count, 1);
  const model = new THREE.Matrix4();
  cut.getMatrixAt(0, model);
  assert.equal(model.elements[14], trunk.z + 4);
  const bounds = new THREE.Box3().setFromBufferAttribute(cut.geometry.attributes.position).applyMatrix4(model);
  assert.equal(bounds.min.y, trunk.y);
  assert.ok(Math.abs(bounds.max.y - trunk.y - trunk.height) < 0.001);
  assert.ok(visible.some(m => m.castShadow && !m.material.transparent && m.geometry === cut.geometry));
  const far = visible.find(m => !m.castShadow);
  assert.ok(far.geometry === cut.geometry);
  face(-10);
  assert.equal(far.count, 0, 'behind the camera without walking');
  cut.getMatrixAt(0, model);
  assert.equal(model.elements[14], trunk.z - 4);
  trees.push({ ...trunk, z: trunk.z + 30 });
  face(33);
  assert.equal(cut.count, 3, 'also fade the crown near the eye at the widest orbit');

  const resources = new Set(forest.root.children.flatMap(m => [m, m.geometry, m.material]));
  for (const item of resources) item.addEventListener('dispose', () => resources.delete(item));
  forest.dispose();
  assert.equal(resources.size, 0);
  assert.equal(scene.children.length, 0);
});

test('walking and zooming never swap a visible tree for a different model', t => {
  const camera = new THREE.PerspectiveCamera(47, 1.6, 0.1, 144);
  const tree = { x: 0, z: 0, y: 0, kind: 'fir', species: 'larch', height: 8, radius: 0.22, variation: 0.6 };
  const district = { woods: { treesIn: () => [tree] }, height: () => 0 };
  const forest = createForest({ district, camera });
  t.after(forest.dispose);
  let first;
  for (const z of [8, 17.99, 18.01, 35.99, 36.01, 60]) {
    for (const eye of [4, 13, 21]) {
      camera.position.set(0, 4, z + eye);
      camera.lookAt(0, 4, z);
      forest.update({ x: 0, z });
      const visible = forest.root.children.filter(mesh => mesh.visible);
      assert.equal(visible.length, 1);
      const mesh = visible[0], matrix = new THREE.Matrix4(), color = new THREE.Color();
      mesh.getMatrixAt(0, matrix);
      mesh.getColorAt(0, color);
      first ??= { geometry: mesh.geometry, matrix, color };
      assert.ok(mesh.geometry === first.geometry, `tree changed at ${z} with zoom ${eye}`);
      assert.deepEqual(matrix, first.matrix);
      assert.deepEqual(color, first.color);
    }
  }
});

test('forest replaces both axes of the instance window without accumulating meshes or invisible trunks', context => {
  const woods = field(), district = { woods, height };
  const camera = new THREE.PerspectiveCamera(47, 1.75, 0.1, 144);
  const { root, update, dispose } = createForest({ district, camera });
  const model = new THREE.Matrix4();
  const initial = root.children.length;
  for (const [x, z] of [[0, 60], [3000, 60], [3000, -1600], [0, 60]]) {
    camera.position.set(x, 8, z + 12);
    camera.lookAt(x, height(x, z), z);
    update({ x, z });
    const nearby = woods.treesIn(x - 24, z - 24, x + 24, z + 24);
    assert.ok(nearby.length);
    const seen = new Set();
    let triangles = 0, casters = 0;
    for (const m of root.children) {
      triangles += m.count * m.geometry.index.count / 3;
      if (m.castShadow) casters += m.count * m.geometry.index.count / 3;
      assert.equal(m.visible, m.count > 0);
      assert.ok(m.count <= m.instanceMatrix.count);
      for (let i = 0; i < m.count; i++) {
        m.getMatrixAt(i, model);
        const [tx, y, tz] = model.elements.slice(12, 15);
        assert.equal(y, height(tx, tz));
        assert.ok(!woods.clear(tx, tz));
        assert.ok(Math.hypot(tx - x, tz - z) < 105);
        assert.ok(!seen.has(tx + ':' + tz));
        seen.add(tx + ':' + tz);
      }
    }
    for (const t of nearby) assert.ok(seen.has(t.x + ':' + t.z));
    assert.equal(root.children.length, initial);
    // One model per species, shared by local, distant and cutaway draws.
    const visible = root.children.filter(m => m.visible);
    context.diagnostic(`(${x}, ${z}): ${seen.size} trees, ${visible.length} draws, ${triangles} triangles`);
    assert.ok(initial <= 10 * 3);
    assert.ok(new Set(root.children.map(m => m.geometry)).size <= 10);
    assert.ok(casters < 155000, casters + ' shadow triangles');
    assert.ok(visible.filter(m => !m.material.transparent).length <= 20);
    assert.ok(visible.length <= 21 && triangles < 355000, `${visible.length} draws, ${triangles} triangles`);
  }
  dispose();
});
