import * as THREE from 'three';
import { MAX_ORBIT } from '../visibility.js';
import { toGeometry } from '../../voxel/engine.js';
import { rowan } from './canopy/rowan.js';
import { aspen } from './canopy/aspen.js';
import { oak } from './canopy/oak.js';
import { alder } from './canopy/alder.js';
import { beech } from './canopy/beech.js';
import { spire } from './canopy/spire.js';
import { larch } from './canopy/larch.js';
import { fork } from './canopy/fork.js';
import { blue } from './canopy/blue.js';
import { rime } from './canopy/rime.js';

// Keep Nitocris's species intact out to the haze. The rings only decide
// which instances participate in the local shadow map and cutaway.
const canopy = { rowan, aspen, oak, alder, beech, spire, larch, fork, blue, rime };
const legacy = { fir: 'spire', spruce: 'blue', aspen: 'aspen' };
const VOXEL = 1 / 8;
const SHADOW = 36, CUTAWAY = MAX_ORBIT + 4, REACH = 96, PAD = 8;

export function createForest({ district, camera }) {
  const root = new THREE.Group();
  const opaque = new THREE.MeshLambertMaterial({ vertexColors: true });
  const faded = new THREE.MeshLambertMaterial({
    vertexColors: true, transparent: true, opacity: 0.16, depthWrite: false,
  });
  const species = new Map(), geometries = new Set();
  function batch(kind, detail, radius, geo, material) {
    // At most one tree in each four-cell plot touching the window.
    const capacity = (radius / 2 + 2) ** 2;
    const mesh = new THREE.InstancedMesh(geo, material, capacity);
    mesh.name = kind + '-' + detail;
    mesh.frustumCulled = false; // culled per tree before batching
    mesh.castShadow = mesh.receiveShadow = radius !== REACH;
    mesh.raycast = () => false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.count = 0;
    mesh.visible = false;
    root.add(mesh);
    geometries.add(geo);
    return mesh;
  }
  for (const [name, build] of Object.entries(canopy)) {
    const { grid, pivot } = build().parts.tree;
    const geo = toGeometry(THREE, grid, { origin: pivot, scale: VOXEL, outline: false, ao: false, eps: 0 });
    species.set(name, {
      near: batch(name, 'near', SHADOW, geo, opaque),
      cut: batch(name, 'cut', CUTAWAY, geo, faded),
      far: batch(name, 'far', REACH, geo, opaque),
      height: grid.h * VOXEL,
      reach: Math.max(pivot[0], grid.w - pivot[0], pivot[2], grid.d - pivot[2]) / 2,
    });
  }

  const ray = new THREE.Ray(), box = new THREE.Box3(), hit = new THREE.Vector3();
  function obscures(t, distance, w) {
    const base = t.y + t.height * (t.kind === 'aspen' ? 0.42 : 0.18);
    box.min.set(t.x - w, base, t.z - w);
    box.max.set(t.x + w, t.y + t.height, t.z + w);
    if (ray.intersectBox(box, hit) && ray.origin.distanceToSquared(hit) < distance) return true;
    const r = t.radius + 0.25;
    box.min.set(t.x - r, t.y, t.z - r);
    box.max.set(t.x + r, base, t.z + r);
    return ray.intersectBox(box, hit) && ray.origin.distanceToSquared(hit) < distance;
  }

  const view = new THREE.Matrix4(), previous = new THREE.Matrix4(), frustum = new THREE.Frustum();
  const sphere = new THREE.Sphere(), eye = new THREE.Vector3();
  const model = new THREE.Object3D(), tint = new THREE.Color();
  let trees, centerX, centerZ, lastX, lastZ;
  // Lighting, including the blended weather look, comes from the scene.
  function update(pose) {
    const { x, z } = pose;
    camera.getWorldPosition(eye);
    view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (x === lastX && z === lastZ && previous.equals(view)) return;
    lastX = x;
    lastZ = z;
    previous.copy(view);
    frustum.setFromProjectionMatrix(view);
    ray.origin.set(x, district.height(x, z) + 0.75, z);
    const distance = ray.direction.subVectors(eye, ray.origin).lengthSq();
    ray.direction.normalize();

    if (!trees || Math.abs(x - centerX) >= PAD || Math.abs(z - centerZ) >= PAD) {
      centerX = x;
      centerZ = z;
      const r = REACH + PAD;
      trees = district.woods.treesIn(x - r, z - r, x + r, z + r);
    }
    for (const mesh of root.children) mesh.count = 0;
    for (const t of trees) {
      const d2 = (t.x - x) ** 2 + (t.z - z) ** 2;
      if (d2 > REACH ** 2) continue;
      const tree = species.get(t.species ?? legacy[t.kind]);
      const width = t.radius * tree.reach;
      const local = d2 <= SHADOW ** 2;
      if (!local) {
        // Offscreen trees still cast nearby. Beyond the shadow map, skip
        // whole crowns outside the view or past clear-day fog (92 + 4).
        if ((t.x - eye.x) ** 2 + (t.z - eye.z) ** 2 > REACH ** 2) continue;
        sphere.center.set(t.x, t.y + t.height * 0.5, t.z);
        sphere.radius = Math.sqrt(t.height ** 2 / 4 + 2 * width ** 2);
        if (!frustum.intersectsSphere(sphere)) continue;
      }
      const cut = d2 <= CUTAWAY ** 2 && obscures(t, distance, width);
      const mesh = cut ? tree.cut : local ? tree.near : tree.far;
      const v = t.variation * 4 % 1;
      tint.setRGB(0.78 + 0.38 * v, 0.85 + 0.25 * v, 1.08 - 0.35 * v);
      const radial = t.radius / (2 * VOXEL); // four voxels across the stem
      model.scale.set(radial, t.height / tree.height, radial);
      model.position.set(t.x, t.y, t.z);
      model.rotation.y = Math.floor(t.variation * 4) * Math.PI / 2;
      model.updateMatrix();
      mesh.setMatrixAt(mesh.count, model.matrix);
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
    for (const mesh of root.children) mesh.dispose();
    root.clear();
    for (const geo of geometries) geo.dispose();
    opaque.dispose();
    faded.dispose();
  }
  return { root, update, dispose };
}
