import * as THREE from 'three';
import { createStreetWindow } from '../visibility.js';
import { VOXEL } from '../../voxel/contract.js';
import { toGeometry } from '../../voxel/engine.js';
import { workshop } from './venues/workshops.js';
import { fishingRack } from './venues/trades.js';

// Two character voxels per architectural step. Bake one set of batches per
// trade, including its sign and stock, and reuse them at every settlement.
function geometry({ grid, min }, scale) {
  return toGeometry(THREE, grid, {
    scale, origin: min.map(n => -n), outline: false, ao: false, eps: 0,
  });
}

function build(kind) {
  if (kind === 'harbour') return { body: geometry(fishingRack(), VOXEL) };
  const { frame, roof, lights } = workshop(kind);
  return {
    body: geometry(frame, 2 * VOXEL),
    canopy: geometry(roof, 2 * VOXEL),
    panes: geometry(lights, 2 * VOXEL),
  };
}

const skip = () => false;

export function createVenues({ district, camera }) {
  const root = new THREE.Group();
  const opaque = new THREE.MeshLambertMaterial({ vertexColors: true });
  const glow = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0xff9f35, emissiveIntensity: 0 });
  const cutaway = new THREE.MeshLambertMaterial({
    vertexColors: true, transparent: true, opacity: 0.12, depthWrite: false,
  });
  const models = new Map(), nearby = new Map();

  function place(venue) {
    const { kind, id, center, front } = venue;
    if (!models.has(kind)) models.set(kind, build(kind));
    const model = models.get(kind);
    const house = new THREE.Group();
    house.name = id;
    if (kind === 'harbour') {
      // Starboard corner of Gullhaven, facing the shore. The approach,
      // existing bitts and pennant, and skiff berth all stay free.
      house.position.set(venue.x + 2, venue.y, venue.z + 1.5);
      house.rotation.y = Math.PI;
    } else {
      house.position.copy(center);
      house.rotation.y = Math.atan2(front.x, front.z);
    }
    house.updateMatrix();
    house.matrixAutoUpdate = false;
    root.add(house);
    house.updateMatrixWorld();

    function part(geo, material) {
      const mesh = new THREE.Mesh(geo, material);
      mesh.userData.interactionId = id;
      mesh.castShadow = mesh.receiveShadow = material === opaque;
      mesh.matrixAutoUpdate = false;
      house.add(mesh);
      return mesh;
    }

    const body = part(model.body, opaque);
    const bounds = (x0, y0, z0, x1, y1, z1) => new THREE.Box3(
      new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1),
    ).applyMatrix4(house.matrix);
    if (!model.canopy) return { house, body, walls: [new THREE.Box3().setFromObject(body)] };

    // The rear and the two feet are separate: a ray through the open porch
    // should still see the counter. The roof cuts independently of these.
    const walls = [
      bounds(-2, 0, -2, 2, 2.5, 0),
      bounds(-2, 0, 1.5, -1.625, 2.5, 1.875),
      bounds(1.625, 0, 1.5, 2, 2.5, 1.875),
    ];
    const canopy = part(model.canopy, opaque);
    const panes = part(model.panes, glow);
    const top = new THREE.Box3().setFromObject(canopy);
    const porch = bounds(-1.625, 0, 0, 1.625, 2.5, 2);
    return { house, body, walls, canopy, panes, top, porch };
  }

  const street = createStreetWindow();
  function follow(pose) {
    if (!street.follow(pose)) return;
    for (const venue of district.venues ?? []) {
      const { id } = venue;
      if (!street.contains(venue)) {
        nearby.get(id)?.house.removeFromParent();
        nearby.delete(id);
      } else if (!nearby.has(id)) nearby.set(id, place(venue));
    }
  }
  follow(district.spawn);

  const ray = new THREE.Ray(), hit = new THREE.Vector3(), eye = new THREE.Vector3();
  let lengthSq;
  function blocks(box) {
    return ray.intersectBox(box, hit) && ray.origin.distanceToSquared(hit) <= lengthSq;
  }

  function fade(mesh, hidden) {
    mesh.material = hidden ? cutaway : opaque;
    // Raycaster doesn't check visibility or opacity.
    mesh.raycast = hidden ? skip : THREE.Mesh.prototype.raycast;
  }

  function update(dt, pose, look) {
    follow(pose);
    glow.emissiveIntensity = Math.max(look?.night ?? 0, 0.65 * (look?.twilight ?? 0));
    if (!camera) return;
    ray.origin.set(pose.x, (district.height?.(pose.x, pose.z) ?? 0) + 1, pose.z);
    ray.direction.subVectors(camera.getWorldPosition(eye), ray.origin);
    lengthSq = ray.direction.lengthSq();
    ray.direction.normalize();
    for (const { body, walls, canopy, top, panes, porch } of nearby.values()) {
      const hidden = walls.some(blocks);
      fade(body, hidden);
      if (!canopy) continue;
      // From the high orbit the sign hides the bench before it hides the
      // player. Peel it back inside the porch; leave it up at street level.
      fade(canopy, blocks(top) || (eye.y > top.min.y && porch.containsPoint(ray.origin)));
      panes.visible = !hidden;
      panes.raycast = hidden ? skip : THREE.Mesh.prototype.raycast;
    }
  }

  let disposed = false;
  function dispose() {
    if (disposed) return;
    disposed = true;
    root.removeFromParent();
    root.clear();
    nearby.clear();
    for (const model of models.values()) for (const geo of Object.values(model)) geo.dispose();
    models.clear();
    opaque.dispose();
    cutaway.dispose();
    glow.dispose();
  }
  return { root, update, dispose };
}
