import * as THREE from 'three';
import { createStreetWindow } from '../visibility.js';
import { VOXEL } from '../../voxel/contract.js';
import { toGeometry } from '../../voxel/engine.js';
import { workshop } from './venues/workshops.js';
import { fishingRack } from './venues/trades.js';
import { buildHallExterior, HALL_KINDS } from './halls/index.js';
import { fairStall } from './fair.js';
import {
  squareBench, flowerPot, stoneUrn, buntingPost, barrelCluster, buntingRun,
} from './square-flair.js';

const HALL_SET = new Set(HALL_KINDS);

const FLAIR_BUILDERS = {
  'bench': squareBench,
  'flower-pot': flowerPot,
  'stone-urn': stoneUrn,
  'bunting-post': buntingPost,
  'barrel-cluster': barrelCluster,
};

// Bake one set of batches per trade, hall, fair variant, or flair prop,
// and reuse the BufferGeometries across every settlement.
function geometry({ grid, min }, scale) {
  return toGeometry(THREE, grid, {
    scale, origin: min.map(n => -n), outline: false, ao: false, eps: 0,
  });
}

function modelKey(venue) {
  return venue.kind === 'fair' ? 'fair:' + (venue.variant ?? 'bakery') : venue.kind;
}

function build(venue) {
  const { kind, variant } = venue;
  if (kind === 'harbour') return { body: geometry(fishingRack(), VOXEL) };
  if (HALL_SET.has(kind)) {
    const ext = buildHallExterior(kind);
    return {
      body: ext.body,
      canopy: ext.canopy,
      panes: ext.panes,
      isHall: true,
      walls: ext.walls,
      top: ext.top,
      door: ext.door,
      footprint: ext.footprint,
    };
  }
  if (kind === 'fair') {
    const stall = fairStall(variant);
    const scale = stall.scale ?? 2 * VOXEL;
    return {
      body: geometry(stall.frame, scale),
      canopy: geometry(stall.roof, scale),
      panes: geometry(stall.lights, scale),
      isFair: true,
    };
  }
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
  const models = new Map(), flairGeos = new Map();
  const nearby = new Map(), nearbyFlair = new Map();

  function place(venue) {
    const { kind, id, center, front } = venue;
    const key = modelKey(venue);
    if (!models.has(key)) models.set(key, build(venue));
    const model = models.get(key);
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

    const canopy = part(model.canopy, opaque);
    const panes = model.panes ? part(model.panes, glow) : null;
    const top = model.top
      ? model.top.clone().applyMatrix4(house.matrix)
      : new THREE.Box3().setFromObject(canopy);

    if (model.isHall) {
      const [w, d] = venue.footprint ?? model.footprint ?? [10, 8];
      const walls = model.walls?.length
        ? model.walls.map(b => b.clone().applyMatrix4(house.matrix))
        : [bounds(-w / 2, 0, -d / 2, w / 2, 4.5, d / 2)];
      const porch = Array.isArray(model.door?.porch)
        ? bounds(...model.door.porch)
        : null;
      return { house, body, walls, canopy, panes, top, porch };
    }

    if (model.isFair) {
      // 3x3 fair stall: open customer strip z in [1, 1.5] with front corner posts.
      const walls = [
        bounds(-1.5, 0, -1.5, 1.5, 2.2, 0.3),
        bounds(-1.5, 0, 1.15, -1.15, 2.2, 1.5),
        bounds(1.15, 0, 1.15, 1.5, 2.2, 1.5),
      ];
      const porch = bounds(-1.2, 0, 0.2, 1.2, 2.4, 1.6);
      return { house, body, walls, canopy, panes, top, porch, openStall: true };
    }

    // The rear and the two feet are separate: a ray through the open porch
    // should still see the counter. The roof cuts independently of these.
    const walls = [
      bounds(-2, 0, -2, 2, 2.5, 0),
      bounds(-2, 0, 1.5, -1.625, 2.5, 1.875),
      bounds(1.625, 0, 1.5, 2, 2.5, 1.875),
    ];
    const porch = bounds(-1.625, 0, 0, 1.625, 2.5, 2);
    return { house, body, walls, canopy, panes, top, porch, openStall: kind === 'market' };
  }

  function flairEntry(item) {
    if (item.kind === 'bunting-run') {
      const cells = Math.max(1, Math.round((item.cells ?? 4) * 4) / 4);
      const key = 'bunting-run:' + cells;
      if (!flairGeos.has(key)) {
        flairGeos.set(key, { body: geometry(buntingRun(cells), VOXEL), light: null });
      }
      return flairGeos.get(key);
    }
    const builder = FLAIR_BUILDERS[item.kind];
    if (!builder) return null;
    if (!flairGeos.has(item.kind)) {
      const built = builder();
      if (built.body) {
        flairGeos.set(item.kind, {
          body: geometry(built.body, VOXEL),
          light: built.light ? geometry(built.light, VOXEL) : null,
        });
      } else {
        flairGeos.set(item.kind, { body: geometry(built, VOXEL), light: null });
      }
    }
    return flairGeos.get(item.kind);
  }

  function placeFlair(item) {
    const entry = flairEntry(item);
    if (!entry) return null;
    const isRun = item.kind === 'bunting-run';
    if (!entry.light) {
      const mesh = new THREE.Mesh(entry.body, opaque);
      mesh.name = item.id;
      mesh.position.set(item.x, item.y, item.z);
      mesh.rotation.y = item.yaw ?? 0;
      mesh.castShadow = !isRun;
      mesh.receiveShadow = !isRun;
      mesh.updateMatrix();
      mesh.matrixAutoUpdate = false;
      root.add(mesh);
      mesh.updateMatrixWorld();
      return mesh;
    }
    const group = new THREE.Group();
    group.name = item.id;
    group.position.set(item.x, item.y, item.z);
    group.rotation.y = item.yaw ?? 0;
    const bodyMesh = new THREE.Mesh(entry.body, opaque);
    bodyMesh.castShadow = bodyMesh.receiveShadow = true;
    bodyMesh.matrixAutoUpdate = false;
    const lightMesh = new THREE.Mesh(entry.light, glow);
    lightMesh.matrixAutoUpdate = false;
    group.add(bodyMesh, lightMesh);
    group.updateMatrix();
    group.matrixAutoUpdate = false;
    root.add(group);
    group.updateMatrixWorld();
    return group;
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
    for (const item of district.flair ?? []) {
      const { id } = item;
      if (!street.contains(item)) {
        nearbyFlair.get(id)?.removeFromParent();
        nearbyFlair.delete(id);
      } else if (!nearbyFlair.has(id)) {
        const mesh = placeFlair(item);
        if (mesh) nearbyFlair.set(id, mesh);
      }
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
    for (const { body, walls, canopy, top, panes, porch, openStall } of nearby.values()) {
      const hidden = walls.some(blocks);
      fade(body, hidden);
      if (!canopy) continue;
      // From the high orbit the sign hides the bench before it hides the
      // player. Peel it back inside the porch; leave it up at street level.
      // Open stalls (market + fair) also fade their awning whenever the body fades.
      fade(canopy, (openStall && hidden) || blocks(top) || Boolean(porch && eye.y > top.min.y && porch.containsPoint(ray.origin)));
      if (panes) {
        panes.visible = !hidden;
        panes.raycast = hidden ? skip : THREE.Mesh.prototype.raycast;
      }
    }
  }

  let disposed = false;
  function dispose() {
    if (disposed) return;
    disposed = true;
    root.removeFromParent();
    root.clear();
    nearby.clear();
    nearbyFlair.clear();
    for (const model of models.values()) {
      for (const geo of Object.values(model)) {
        if (geo && typeof geo.dispose === 'function') geo.dispose();
      }
    }
    models.clear();
    for (const entry of flairGeos.values()) {
      entry.body?.dispose?.();
      entry.light?.dispose?.();
    }
    flairGeos.clear();
    opaque.dispose();
    cutaway.dispose();
    glow.dispose();
  }
  return { root, update, dispose };
}
