import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createSward } from '../src/village/art/sward.js';

function field(plants) {
  const camera = new THREE.PerspectiveCamera(47, 1.6, 0.1, 144);
  function face(z, eye = 12) {
    camera.position.set(0, 5, z + eye);
    camera.lookAt(0, 2, z);
    camera.updateMatrixWorld();
  }
  face(0);
  let queries = 0;
  const woods = {
    plantsIn(x0, z0, x1, z1) {
      queries++;
      return plants.filter(p => x0 <= p.x && p.x < x1 && z0 <= p.z && p.z < z1);
    },
  };
  return { ...createSward({ district: { woods }, camera }), face, queries: () => queries };
}

function instances(root) {
  const result = [];
  for (const mesh of root.children) {
    assert.equal(mesh.visible, mesh.count > 0);
    assert.ok(mesh.count <= mesh.instanceMatrix.count);
    for (let i = 0; i < mesh.count; i++) {
      const matrix = new THREE.Matrix4(), color = new THREE.Color();
      mesh.getMatrixAt(i, matrix);
      mesh.getColorAt(i, color);
      const box = new THREE.Box3().setFromBufferAttribute(mesh.geometry.attributes.position).applyMatrix4(matrix);
      result.push({ kind: mesh.name, matrix, color, bottom: box.min.y, height: box.max.y - box.min.y });
    }
  }
  return result;
}

test('tufts and shrubs shrink smoothly onto their own footholds at separate distances', () => {
  const { root, update, dispose, queries, face } = field([
    { kind: 'bent', x: -0.5, z: 0.5, y: -1.25, variation: 0.3 },
    { kind: 'berry', x: 0.5, z: 0.5, y: 2.5, variation: 0.7 },
  ]);
  function heights(distance) {
    face(0.5 + distance);
    // Walk straight away from the shrub so 48 is its exact radial threshold.
    update({ x: 0.5, z: 0.5 + distance });
    const heights = {};
    for (const plant of instances(root)) {
      assert.equal(plant.bottom, plant.kind === 'bent' ? -1.25 : 2.5);
      heights[plant.kind] = plant.height;
    }
    return heights;
  }
  const near = heights(0);
  assert.ok(near.bent > 0.25 && near.bent < 0.42);
  assert.ok(near.berry > 0.7 && near.berry < 1.05);
  assert.deepEqual(heights(1), near);
  assert.equal(queries(), 1);
  for (const d of [12, 17, 29, 31]) assert.deepEqual(heights(d), near, 'plant shrank at ' + d);
  const mid = heights(40), edge = heights(47);
  assert.ok(near.bent > mid.bent && mid.bent > edge.bent && edge.bent > 0);
  assert.deepEqual(heights(48), { berry: near.berry });
  const shrubMid = heights(56), shrubEdge = heights(63);
  assert.ok(near.berry > shrubMid.berry && shrubMid.berry > shrubEdge.berry && shrubEdge.berry > 0);
  assert.deepEqual(heights(65), {});
  dispose();
});

test('the padded window includes approaching plants before the next query', () => {
  const { root, update, dispose, queries } = field([
    { kind: 'gorse', x: -0.5, z: -65.5, y: 1, variation: 0.5 },
    { kind: 'oat', x: -2, z: -49.5, y: 0, variation: 0.1 },
  ]);
  update({ x: 0, z: 0 });
  assert.deepEqual(instances(root), []);
  update({ x: 0, z: -3 });
  assert.deepEqual(new Set(instances(root).map(p => p.kind)), new Set(['gorse', 'oat']));
  assert.equal(queries(), 1);
  dispose();
});

test('orbiting in place picks up the opposite bank at full scale without replanting', t => {
  const { root, update, queries, face, dispose } = field([
    { kind: 'daisy', x: 1, y: 0, z: -29, variation: 0.3 },
    { kind: 'gorse', x: 1, y: 0, z: 45, variation: 0.7 },
  ]);
  t.after(dispose);
  for (const eye of [12, -12, -21, 5]) {
    face(0, eye);
    update({ x: 0, z: 0 });
    const plants = instances(root);
    assert.deepEqual(plants.map(p => p.kind), [eye > 0 ? 'daisy' : 'gorse']);
    assert.equal(new THREE.Vector3().setFromMatrixScale(plants[0].matrix).x, 1);
  }
  assert.equal(queries(), 1);
});

test('a full meadow batches five voxel species, stays idle and comes back unchanged', t => {
  // Eleven plants (two shrubs) per fifty cells.
  const kinds = ['bent', 'bent', 'bent', 'bent', 'bent', 'oat', 'oat', 'daisy', 'daisy', 'berry', 'gorse'];
  const plants = [];
  for (let x = -68; x < 68; x++) for (let z = -68; z < 68; z++) {
    const kind = kinds[(17 * x + 9 * z + 2000) % 50];
    if (kind) plants.push({ kind, x: x + 0.5, z: z + 0.5, y: z / 4, variation: (x + 68) / 136 });
  }
  const { root, update, dispose, queries } = field(plants);
  const scene = new THREE.Scene();
  scene.add(root);
  update({ x: 0, z: 0 });
  assert.equal(root.children.length, 5);
  const initial = instances(root);
  assert.deepEqual(new Set(initial.map(p => p.kind)), new Set(kinds));
  const grass = initial.filter(p => p.kind === 'bent');
  assert.ok(new Set(grass.map(p => p.color.getHex())).size > 4);
  assert.ok(new Set(grass.map(p => p.height)).size > 4);
  assert.ok(grass.some(p => Math.abs(p.matrix.elements[2]) > 0.5));
  let triangles = 0;
  for (const mesh of root.children) {
    assert.ok(mesh.isInstancedMesh && mesh.geometry.attributes.color);
    assert.ok(!mesh.castShadow && !mesh.material.transparent);
    triangles += mesh.count * mesh.geometry.index.count / 3;
  }
  t.diagnostic(`${initial.length} plants, ${root.children.length} draws, ${triangles} triangles`);
  assert.ok(initial.length > 400 && initial.length < 900 && triangles < 190000);
  const uploads = () => root.children.map(m => [m.instanceMatrix.version, m.instanceColor.version]);
  const before = uploads();
  update({ x: 0, z: 0 });
  assert.deepEqual(uploads(), before);
  assert.equal(queries(), 1);
  update({ x: 500, z: 0 });
  assert.deepEqual(instances(root), []);
  update({ x: 0, z: -500 });
  assert.deepEqual(instances(root), []);
  update({ x: 0, z: 0 });
  assert.deepEqual(instances(root), initial);

  const resources = new Set(root.children.flatMap(m => [m, m.geometry, m.material]));
  for (const item of resources) item.addEventListener('dispose', () => resources.delete(item));
  dispose();
  assert.equal(resources.size, 0);
  assert.equal(scene.children.length, 0);
  assert.equal(root.children.length, 0);
});
