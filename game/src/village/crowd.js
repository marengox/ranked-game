// Half-resolution versions of body/anatomy.js, facing +Z. One greedy mesh per
// paint or moving part, shared across every outfit. No hidden character rigs.
import * as THREE from 'three';
import { colorHex, defaultAppearance, validateAppearance } from '../game/appearance.js';
import { sculpt } from '../home/art/lib/furniture-b.js';
import { VOXEL } from '../voxel/contract.js';
import { toGeometry } from '../voxel/engine.js';

const cloth = {
  'rag-tunic': '#b49d6e', 'riveted-vest': '#8995a5', 'gravelight-coat': '#736782',
  'rimeguard-hauberk': '#76b8d3', 'wildbloom-vest': '#6ba85c', 'emberforged-cuirass': '#ac4831',
};
const white = '#ffffff', shade = '#c3b7ac', ink = '#352b35';

function palette(game, id) {
  let look = defaultAppearance(id);
  const saved = game?.appearances?.[id];
  // As with the detailed composer, fill missing fields and fall back to
  // the player's own look (not a shared palette) on invalid wardrobe data.
  if (saved) {
    try { look = validateAppearance(saved, look); } catch { /* use default */ }
  }
  return {
    skin: new THREE.Color(colorHex('skin', look.skin)),
    hair: new THREE.Color(colorHex('hairColor', look.hairColor)),
    style: look.hair,
    tunic: new THREE.Color(cloth[game?.loadouts?.[id]?.torso] ?? '#f0e9d6'),
  };
}

function geometry(s) {
  return toGeometry(THREE, s.grid, {
    origin: s.min.map(n => -n), scale: VOXEL * 2, ao: false, outline: false, eps: 0,
  });
}

function head() {
  const s = sculpt(-6, 6, -4, 6, 22, 5), b = s.box;
  b(-5, 14, -4, 5, 22, 5, white);
  b(-4, 13, -3, 4, 14, 4, shade);
  for (const x of [-6, 5]) {
    b(x, 16, -1, x + 1, 18, 1, shade);
    const hand = x < 0 ? -6 : 4;
    b(hand, 6, -1, hand + 2, 10, 1, white);
  }
  for (const x of [-3, 1]) b(x, 16, 4, x + 2, 18, 5, ink);
  b(-1, 14, 4, 1, 15, 5, '#b27e7e');
  return geometry(s);
}

function hair(long) {
  const s = sculpt(-6, 12, -5, 6, 24, 6), b = s.box;
  b(-5, 22, -5, 5, 23, 6, white);
  b(-5, 20, 5, 5, 22, 6, white);
  b(-4, 23, -4, 4, 24, 4, white);
  b(-5, long ? 12 : 16, -5, 5, 22, -4, shade);
  b(-5, 18, 5, -2, 20, 6, white);
  b(1, 19, 5, 5, 20, 6, white);
  for (const x of [-6, 5]) {
    b(x, 18, -4, x + 1, 22, 3, white);
    if (long) b(x, 13, -4, x + 1, 18, -1, white);
  }
  return geometry(s);
}

function tunic() {
  const s = sculpt(-6, 6, -3, 6, 13, 3), b = s.box;
  b(-4, 6, -3, 4, 13, 3, white);
  b(-6, 10, -2, 6, 13, 2, shade);
  b(-4, 7, -3, 4, 8, 3, '#745744');
  b(-1, 7, 2, 1, 8, 3, '#f4c76d');
  b(-1, 11, 2, 1, 13, 3, shade);
  return geometry(s);
}

function leg() {
  const s = sculpt(-1, -7, -2, 2, 0, 3);
  s.box(-1, -7, -2, 2, 0, 2, '#62555a');
  s.box(-1, -7, -2, 2, -5, 3, '#50383a');
  s.box(-1, -5, -2, 2, -4, 2, '#c4a27a');
  return geometry(s).translate(-VOXEL, 0, 0);
}

// The same chestnut, cream mane and teal saddle blanket as the close ride.
// Each device is a single solid voxel model with its pivot on the surface.
function mount() {
  const s = sculpt(-7, 0, -15, 7, 27, 18), b = s.box;
  const chestnut = '#994e33', mane = '#f9d8a1';
  b(-6, 9, -10, 6, 17, 9, chestnut);
  b(-7, 13, -6, 7, 18, 6, '#137a80');
  for (const x of [-5, 2]) for (const z of [-9, 5]) {
    b(x, 0, z, x + 3, 10, z + 4, chestnut);
    b(x, 0, z, x + 3, 2, z + 4, ink);
  }
  b(-2, 6, -14, 2, 16, -10, mane);
  b(-3, 14, 7, 3, 23, 12, chestnut);
  b(-2, 17, 6, 2, 25, 10, mane);
  b(-4, 18, 10, 4, 24, 15, chestnut);
  b(-3, 18, 15, 3, 21, 18, '#df9361');
  for (const x of [-4, 2]) {
    b(x, 24, 10, x + 2, 27, 12, chestnut);
    b(x, 21, 14, x + 2, 23, 15, ink);
  }
  return geometry(s);
}

function boat() {
  const s = sculpt(-10, -2, -17, 10, 8, 20), b = s.box;
  const timber = '#ae6234', trim = '#137a80';
  b(-9, -2, -16, 9, 1, 16, timber);
  for (const x of [-10, 8]) {
    b(x, 0, -16, x + 2, 5, 16, timber);
    b(x, 5, -16, x + 2, 6, 16, trim);
  }
  b(-8, 0, -17, 8, 5, -15, timber);
  b(-8, 0, 14, 8, 6, 18, timber);
  b(-5, 1, 18, 5, 8, 20, trim);
  b(-8, 5, -4, 8, 7, 3, '#edb86b');
  return geometry(s);
}

function wake() {
  const s = sculpt(-10, 0, -10, 10, 1, 7);
  for (const x of [-10, 8]) s.box(x, 0, -7, x + 2, 1, 6, '#bcf0ed');
  s.box(-6, 0, -10, 6, 1, -8, '#bcf0ed');
  return geometry(s);
}

export function createCrowd({ scene, game, reducedMotion, capacity, shadowMat }) {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  const root = new THREE.Group();
  scene.add(root);

  function batch(name, geo, count = capacity, mat = material) {
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    mesh.name = 'crowd:' + name;
    mesh.userData.ids = [];
    mesh.frustumCulled = false; // moving instances have no static bounding sphere
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    root.add(mesh);
    return mesh;
  }

  const skin = batch('skin', head()), shirt = batch('tunic', tunic());
  const short = batch('hair', hair(false)), long = batch('long', hair(true));
  const legs = batch('leg', leg(), capacity * 2);
  // Match the rest heights used by travel-visual.js before adding gait.
  const devices = {
    boat: { mesh: batch('boat', boat()), lift: VOXEL },
    mount: { mesh: batch('mount', mount()), lift: 22 * VOXEL },
    swim: { mesh: batch('swim', wake()), lift: -22 * VOXEL },
  };
  const shadow = batch('shadow', new THREE.CircleGeometry(0.31, 10).rotateX(-Math.PI / 2), capacity, shadowMat);
  shadow.renderOrder = 1;
  const actors = [];
  const body = new THREE.Matrix4(), foot = new THREE.Matrix4();

  function add(mesh, id, color) {
    const i = mesh.userData.ids.push(id) - 1;
    if (color) mesh.setColorAt(i, color);
    return i;
  }

  // Map order is stable across reordered snapshots. Only membership changes
  // repack the instance IDs and static colors, never a frame of walking.
  function sync(peers) {
    actors.length = 0;
    for (const mesh of root.children) mesh.userData.ids.length = 0;
    for (const actor of peers.values()) {
      if (actor.rig) continue;
      const { id } = actor, paint = actor.paint ??= palette(game, id);
      add(skin, id, paint.skin);
      add(shirt, id, paint.tunic);
      add(legs, id);
      add(legs, id);
      const travel = actor.target.travel, device = devices[travel];
      const contact = (travel === 'boat' || travel === 'swim') ? -1 : add(shadow, id);
      const rider = device && add(device.mesh, id);
      const hair = paint.style === 'bald' ? null : ['long', 'ponytail', 'bun'].includes(paint.style) ? long : short;
      actors.push({ actor, hair, lock: hair && add(hair, id, paint.hair), device, rider, contact });
    }
    for (const mesh of root.children) {
      mesh.count = mesh.userData.ids.length;
      mesh.visible = mesh.count > 0;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
    update();
  }

  function update() {
    for (let i = 0; i < actors.length; i++) {
      const { actor, hair, lock, device, rider, contact } = actors[i];
      const { position: p, yaw, surface, stride } = actor;
      body.makeRotationY(yaw).setPosition(p);
      if (device) {
        device.mesh.setMatrixAt(rider, body);
        const bob = reducedMotion ? 0 : Math.abs(stride) * 0.04;
        body.setPosition(p.x, p.y + device.lift + bob, p.z);
      }
      skin.setMatrixAt(i, body);
      shirt.setMatrixAt(i, body);
      if (hair) hair.setMatrixAt(lock, body);
      const swing = stride * (reducedMotion ? 0.22 : 0.55);
      for (let side = -1; side <= 1; side += 2) {
        if (device === devices.mount) foot.makeRotationZ(side * 1.08);
        else if (device === devices.boat) foot.makeRotationX(-Math.PI / 2);
        else foot.makeRotationX(-side * swing);
        foot.setPosition(side * 0.111, 14 * VOXEL, 0);
        legs.setMatrixAt(2 * i + (side > 0 ? 1 : 0), foot.premultiply(body));
      }
      if (contact >= 0) shadow.setMatrixAt(contact, body.setPosition(p.x, surface + 0.015, p.z));
    }
    for (const mesh of root.children) if (mesh.visible) mesh.instanceMatrix.needsUpdate = true;
  }

  function dispose() {
    root.removeFromParent();
    for (const mesh of root.children) {
      mesh.dispose();
      mesh.geometry.dispose();
    }
    material.dispose();
  }
  return { capacity, sync, update, dispose, get count() { return skin.count; } };
}
