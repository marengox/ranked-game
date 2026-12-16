import * as THREE from 'three';
import { VOXEL } from '../../voxel/contract.js';
import { toGeometry } from '../../voxel/engine.js';
import bent from './sward/bent.js';
import oat from './sward/oat.js';
import daisy from './sward/daisy.js';
import berry from './sward/berry.js';
import gorse from './sward/gorse.js';

const SHRUB_REACH = 64, PAD = 4;

// Nitocris's sward. Each species shares one opaque draw, including the
// outer fringe: shrink towards the rooted pivot instead of blending alpha.
export function createSward({ district, camera }) {
  const root = new THREE.Group();
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  const batches = new Map();
  function batch(model, full, reach) {
    const part = model.build().parts.detail;
    const geometry = toGeometry(THREE, part.grid, {
      origin: part.pivot, scale: VOXEL, ao: false, outline: false, eps: 0,
    });
    // Even a solid patch has at most one plant in each intersecting cell.
    const mesh = new THREE.InstancedMesh(geometry, material, (2 * reach + 1) ** 2);
    mesh.name = model.id;
    mesh.count = 0;
    mesh.visible = false;
    mesh.frustumCulled = false; // moving window, no static bounding sphere
    mesh.receiveShadow = true;
    mesh.raycast = () => {};
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    root.add(mesh);
    // Bound all quarter turns and the tallest variation about the root.
    const { center, radius } = geometry.boundingSphere;
    batches.set(model.id, { mesh, full, reach, radius: (center.length() + radius) * 1.18 });
  }
  for (const tuft of [bent, oat, daisy]) batch(tuft, 32, 48);
  for (const shrub of [berry, gorse]) batch(shrub, 48, SHRUB_REACH);

  const view = new THREE.Matrix4(), previous = new THREE.Matrix4();
  const frustum = new THREE.Frustum(), sphere = new THREE.Sphere();
  const matrix = new THREE.Matrix4(), scale = new THREE.Vector3(), tint = new THREE.Color();
  let plants, centerX, centerZ, lastX, lastZ;
  function update({ x, z }) {
    view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (x === lastX && z === lastZ && previous.equals(view)) return;
    lastX = x;
    lastZ = z;
    previous.copy(view);
    frustum.setFromProjectionMatrix(view);
    if (!plants || Math.abs(x - centerX) >= PAD || Math.abs(z - centerZ) >= PAD) {
      centerX = x;
      centerZ = z;
      const r = SHRUB_REACH + PAD;
      plants = district.woods.plantsIn(x - r, z - r, x + r, z + r);
    }

    for (const mesh of root.children) mesh.count = 0;
    for (const p of plants) {
      const { mesh, full, reach, radius } = batches.get(p.kind);
      const d2 = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d2 >= reach * reach) continue;
      sphere.center.set(p.x, p.y, p.z);
      sphere.radius = radius;
      if (!frustum.intersectsSphere(sphere)) continue;
      const size = 1 - THREE.MathUtils.smoothstep(Math.sqrt(d2), full, reach);
      const v = p.variation;
      matrix.makeRotationY(Math.floor(v * 4) * Math.PI / 2);
      matrix.scale(scale.set(size, size * (0.82 + 0.36 * (v * 7 % 1)), size));
      matrix.setPosition(p.x, p.y, p.z);
      const warmth = v * 31 % 1;
      tint.setRGB(0.84 + 0.3 * warmth, 0.9 + 0.15 * warmth, 1.08 - 0.3 * warmth);
      mesh.setMatrixAt(mesh.count, matrix);
      mesh.setColorAt(mesh.count++, tint);
    }
    for (const mesh of root.children) {
      mesh.visible = mesh.count > 0;
      if (!mesh.visible) continue;
      for (const attribute of [mesh.instanceMatrix, mesh.instanceColor]) {
        attribute.clearUpdateRanges();
        attribute.addUpdateRange(0, mesh.count * attribute.itemSize);
        attribute.needsUpdate = true;
      }
    }
  }

  function dispose() {
    root.removeFromParent();
    for (const mesh of root.children) {
      mesh.dispose();
      mesh.geometry.dispose();
    }
    root.clear();
    batches.clear();
    plants = null;
    material.dispose();
  }
  return { root, update, dispose };
}
