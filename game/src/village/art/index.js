import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createStreetWindow } from '../visibility.js';
import { VOXEL } from '../../voxel/contract.js';
import { toGeometry } from '../../voxel/engine.js';
import { fountain } from './fountain.js';
import { createEstates } from './estate.js';
import { createDoorKit } from './door.js';
import { fieldRail } from './rail.js';
import { medlar } from './medlar.js';
import { willow } from './willow.js';
import { trestleGeometry } from './trestle.js';

// Mesh thin sections as they're drawn, then batch the whole exterior. No grids,
// individual draw calls for details, or separate hulls survive construction.
// The scene's shadow map lets us skip AO splits on the shingles and leaves.
function geometry(draw) {
  const parts = [];
  draw(({ grid, min }, pivot = [0, 0, 0], stride = 1) => {
    parts.push(toGeometry(THREE, grid, {
      origin: pivot.map((v, i) => v - min[i]), scale: VOXEL * stride, outline: false, ao: false,
    }));
  });
  if (parts.length === 1) return parts[0];
  const merged = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return merged;
}

// Cardinal turns keep the local cutaway boxes axis-aligned in district cells.
function box(mesh, halfWidth, bottom, top, halfDepth = halfWidth) {
  return new THREE.Box3(
    new THREE.Vector3(-halfWidth, bottom, -halfDepth),
    new THREE.Vector3(halfWidth, top, halfDepth),
  ).applyMatrix4(mesh.matrix);
}

// The scene owns the ground and lights. Each home's local +Z faces its gate.
export function createVillageArt({ district, camera }) {
  const root = new THREE.Group();
  const opaque = new THREE.MeshLambertMaterial({ vertexColors: true });
  const faded = new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.24 });
  const cutaway = new THREE.MeshLambertMaterial({
    vertexColors: true, transparent: true, opacity: 0.12, depthWrite: false,
  });
  const doors = createDoorKit();
  const estates = createEstates(geometry);
  const glass = new THREE.MeshPhongMaterial({
    vertexColors: true, specular: 0x637b85, shininess: 42, emissive: 0xffbf5e,
  });
  const spill = new THREE.MeshBasicMaterial({
    vertexColors: true, color: 0xffa539, transparent: true, depthWrite: false,
  });
  const sky = new THREE.Color(0x86d2ef), honey = new THREE.Color(0xffab46);
  let dusk;
  function setLook(look) {
    const next = Math.max(look?.night ?? 0, 0.65 * (look?.twilight ?? 0));
    if (next === dusk) return;
    dusk = next;
    doors.setLook(look);
    glass.color.lerpColors(sky, honey, dusk);
    glass.emissiveIntensity = dusk;
    spill.opacity = dusk * 0.36;
    spill.visible = dusk > 0;
  }
  setLook();

  const geometries = new Map();
  function place(name, draw, { x, y = 0, z }, yaw = 0, parent = root) {
    if (typeof draw === 'function' && !geometries.has(draw)) geometries.set(draw, geometry(draw));
    const mesh = new THREE.Mesh(geometries.get(draw) ?? draw, opaque);
    mesh.name = name;
    mesh.position.set(x, y, z);
    mesh.rotation.y = yaw;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.updateMatrix();
    mesh.matrixAutoUpdate = false;
    parent.add(mesh);
    return mesh;
  }

  const basin = place('fountain', fountain, district.fountain);
  // The broad rim is below chest height. Don't fade the whole fountain
  // when the sightline passes beside the narrow cup or above the swallow.
  const rim = box(basin, 1.05, 0, 0.72);
  const cup = box(basin, 0.55, 0.72, 2);
  const bird = box(basin, 1, 2, 2.6, 0.65);
  const homes = new Map(), trees = new Map(), bridges = new Map();
  // Input's doorway fallback must skip cutaways and streamed-out houses too.
  root.userData.canPickHome = id => homes.get(id)?.door.root.visible === true;

  let openId = null, amount = 0;
  function setDoor(id, fraction = 0) {
    const next = id == null ? 0 : THREE.MathUtils.clamp(fraction, 0, 1);
    const target = next > 0 ? id : null;
    if (openId === target && amount === next) return;
    if (openId !== target) homes.get(openId)?.door.open(0);
    openId = target;
    amount = next;
    homes.get(target)?.door.open(amount);
  }

  const street = createStreetWindow();

  function addHome({ id, slot, stage = 0, center, front = { x: 0, z: 1 } }) {
    const style = estates.get(stage);
    const house = place(style.name, style.shell, center, Math.atan2(front.x, front.z));
    house.userData.homeId = id;
    // Keep everything in the same local frame, including the right side rail.
    const rail = place('rail', fieldRail, { x: 5.65, z: 0 }, Math.PI / 2, house);

    const door = doors.make(id);
    door.root.position.z = 4;
    if (id === openId) door.open(amount);
    const panes = new THREE.Mesh(style.panes, glass);
    panes.userData.homeId = id;
    const glow = new THREE.Mesh(style.spill, spill);
    glow.raycast = () => {};
    house.add(door.root, panes, glow);

    // Leave the porch outside the blocking volume at walking height.
    const bounds = style.roofs.map(roof => roof.clone().applyMatrix4(house.matrix));
    bounds.unshift(box(house, 5.3, 0, 3, 4.3));
    homes.set(id, { slot, stage, house, rail, door, panes, glow, bounds });
  }

  // A survey can change under a stationary camera. Compare the built stage
  // and permanent slot, not entry identity or the order of the roster.
  function syncHomes() {
    if (!geometries.size) return false;
    const gone = new Set(homes.keys());
    let changed = false;
    for (const home of district.homes) {
      if (!street.contains(home.center)) continue;
      gone.delete(home.id);
      const current = homes.get(home.id);
      if (current && current.slot === home.slot && current.stage === (home.stage ?? 0)) continue;
      current?.house.removeFromParent();
      addHome(home);
      changed = true;
    }
    for (const id of gone) {
      homes.get(id).house.removeFromParent();
      homes.delete(id);
    }
    return changed || gone.size > 0;
  }

  function follow(pose) {
    if (!street.follow(pose)) return;
    syncHomes();

    for (const bridge of district.bridges ?? []) {
      if (!street.contains(bridge)) {
        bridges.get(bridge)?.removeFromParent();
        bridges.delete(bridge);
      } else if (!bridges.has(bridge)) {
        const key = 'trestle:' + bridge.width + ':' + bridge.length;
        if (!geometries.has(key)) geometries.set(key, trestleGeometry(bridge));
        const yaw = bridge.axis === 'x' ? Math.PI / 2 : 0;
        bridges.set(bridge, place('trestle', key, bridge, yaw));
      }
    }
    for (const tree of district.trees) {
      if (!street.contains(tree)) {
        trees.get(tree)?.mesh.removeFromParent();
        trees.delete(tree);
      } else if (!trees.has(tree)) {
        const mesh = place(tree.kind, tree.kind === 'willow' ? willow : medlar, tree);
        trees.set(tree, { mesh, bounds: new THREE.Box3().setFromObject(mesh) });
      }
    }
  }

  follow(district.spawn);

  // Test the finite chest-to-camera segment, not the leaf triangles.
  const sight = new THREE.Ray(), hit = new THREE.Vector3();
  let distanceSq;
  function occludes(bounds) {
    return sight.intersectBox(bounds, hit) && sight.origin.distanceToSquared(hit) < distanceSq;
  }

  // The wall box spans the open doorway. In the door's own frame the two
  // leaves span x = ±1 and +Z faces the gate, at every lot orientation.
  const local = new THREE.Vector3();
  function throughDoor(door) {
    door.root.worldToLocal(local.copy(sight.origin));
    if (Math.abs(local.x) > 1 || Math.abs(local.z) > 1) return false;
    const depth = local.z;
    door.root.worldToLocal(camera.getWorldPosition(local));
    return local.z > Math.max(0, depth);
  }

  // Three ignores visibility when picking. Returning false skips this mesh
  // and its subtree, including the closed door, on a cutaway.
  const skip = () => false;
  function update(dt, pose, look) {
    follow(pose);
    setLook(look);
    if (!camera) return;
    sight.origin.set(pose.x, (district.height?.(pose.x, pose.z) ?? 0) + 0.75, pose.z);
    camera.getWorldPosition(sight.direction).sub(sight.origin);
    distanceSq = sight.direction.lengthSq();
    sight.direction.normalize();
    const open = homes.get(openId);
    const crossing = open && throughDoor(open.door) ? open.house : null;
    for (const { house, rail, bounds, door, panes, glow } of homes.values()) {
      const hidden = house !== crossing && bounds.some(occludes);
      const material = hidden ? cutaway : opaque;
      if (house.material === material) continue;
      house.material = rail.material = material;
      house.raycast = hidden ? skip : THREE.Mesh.prototype.raycast;
      door.root.visible = panes.visible = glow.visible = !hidden;
    }
    const inFront = occludes(rim) || occludes(cup) || occludes(bird);
    basin.material = inFront ? cutaway : opaque;
    basin.raycast = inFront ? skip : THREE.Mesh.prototype.raycast;
    for (const { mesh, bounds } of trees.values()) {
      mesh.material = occludes(bounds) ? faded : opaque;
    }
  }

  function dispose() {
    if (!geometries.size) return;
    root.removeFromParent();
    root.clear();
    trees.clear();
    bridges.clear();
    homes.clear();
    for (const geo of geometries.values()) geo.dispose();
    geometries.clear();
    opaque.dispose();
    faded.dispose();
    cutaway.dispose();
    doors.dispose();
    estates.dispose();
    glass.dispose();
    spill.dispose();
  }
  return { root, update, setDoor, syncHomes, dispose };
}
