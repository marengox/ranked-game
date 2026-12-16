import * as THREE from 'three';
import { VOXEL } from '../../voxel/contract.js';
import { toGeometry } from '../../voxel/engine.js';
import { sculpt } from '../../home/art/lib/furniture-b.js';

const plum = '#442637', walnut = '#582e31', oak = '#a35434', cider = '#c2743b', biscuit = '#e69a51';
const iron = '#153448', patina = '#16757a', brass = '#c77621', gold = '#ffb739', shine = '#ffec8f';

function geometry({ grid, min }) {
  return toGeometry(THREE, grid, {
    origin: min.map(n => -n), scale: VOXEL, outline: false, aoStrength: 0.7,
  });
}

// Draw once from the hinge to the meeting stile. Keep the relief on +Z:
// when swung inward the hinge edge clears the jamb and the pulls face in.
function leaf() {
  const s = sculpt(0, 0, 0, 32, 64, 10);
  const b = s.box;
  b(0, 0, 0, 32, 64, 2, plum);
  b(1, 2, 2, 31, 63, 4, oak);
  for (const x of [2, 28]) b(x, 4, 4, x+1, 61, 5, cider);
  for (const y of [3, 27, 59]) {
    b(1, y, 4, 31, y+3, 5, cider);
    b(3, y+2, 5, 29, y+3, 6, biscuit);
  }

  // Recessed tongue-and-groove panels with stepped shoulders.
  function panel(y, top, clip) {
    b(5, y, 3, 27, top-clip, 4, 0);
    b(5, y, 2, 27, top-clip, 3, walnut);
    for (let i = 0; i < clip; i++) {
      b(6+i, top-clip+i, 3, 26-i, top-clip+i+1, 4, 0);
      b(6+i, top-clip+i, 2, 26-i, top-clip+i+1, 3, walnut);
    }
    for (const x of [6, 11, 16, 21]) {
      const h = top - (x === 6 || x === 21 ? clip : 0);
      b(x, y+1, 2, x+5, h-1, 3, x % 2 ? '#9c4b31' : '#ae5931');
      b(x, y+1, 2, x+1, h-1, 3, '#783932');
      b(x+1, y+3, 2, x+2, h-3, 3, cider);
    }
    b(5, y-1, 4, 27, y, 5, biscuit);
  }
  panel(8, 25, 0);
  panel(32, 58, 5);

  // A leaded amber light high in each panel.
  for (let dy = -9; dy <= 9; dy++) {
    const r = 10 - Math.abs(dy);
    const y = 45 + dy;
    b(16-r, y, 3, 16+r, y+1, 5, iron);
    if (r > 2) b(18-r, y, 5, 14+r, y+1, 6, brass);
    if (r > 3) b(19-r, y, 5, 13+r, y+1, 6, r > 5 ? shine : gold);
  }
  b(14, 44, 5, 18, 47, 6, '#fffbe1');

  for (const y of [12, 53]) {
    b(0, y, 3, 11, y+3, 6, iron);
    b(0, y-1, 2, 3, y+4, 7, iron);
    b(8, y-1, 3, 11, y+4, 6, iron);
    b(11, y+1, 3, 13, y+2, 6, iron);
    for (const x of [4, 9]) b(x, y+1, 6, x+1, y+2, 7, gold);
  }
  b(23, 22, 3, 30, 34, 6, iron);
  b(24, 24, 6, 29, 32, 7, patina);
  for (const y of [24, 30]) b(25, y, 7, 28, y+2, 10, brass);
  b(25, 25, 9, 28, 31, 10, gold);
  b(25, 29, 9, 27, 31, 10, shine);
  return geometry(s);
}

function entry() {
  const s = sculpt(-34, 0, -48, 34, 66, 0);
  const b = s.box;
  b(-34, 0, -48, 34, 1, 0, walnut);
  b(-34, 64, -48, 34, 66, 0, plum);
  for (const x of [-34, 32]) b(x, 1, -48, x+2, 64, 0, walnut);
  for (let z = -48; z < 0; z += 8) {
    b(-32, 0, z+1, 32, 1, z+8, z % 16 ? cider : biscuit);
    for (const x of [-33, 32]) b(x, 2, z+1, x+1, 63, z+8, oak);
  }

  // A shallow, enclosed landing, not a view into the Home scene.
  b(-32, 1, -48, 32, 64, -46, walnut);
  for (let x = -32; x < 32; x += 8) {
    b(x+1, 4, -46, x+8, 61, -45, Math.abs(x+4) < 16 ? cider : oak);
  }
  for (const y of [1, 19, 60]) {
    b(-32, y, -45, 32, y+4, -43, walnut);
    b(-32, y+3, -43, 32, y+4, -42, biscuit);
  }
  b(-7, 26, -45, 7, 46, -43, iron);
  b(-5, 29, -43, 5, 43, -39, gold);
  b(-4, 31, -39, 4, 42, -38, shine);
  for (const y of [28, 43]) b(-7, y, -43, 7, y+2, -37, brass);
  // Bake the sconce falloff into the timber; no point light per house.
  const hall = geometry(s);
  const { position, color } = hall.attributes;
  for (let i = 0; i < position.count; i++) {
    const distance = Math.hypot(position.getX(i), position.getY(i) - 1.1, position.getZ(i) + 1.2);
    const gain = 0.6 + Math.max(0, 1 - distance / 1.4);
    color.setXYZ(i, color.getX(i) * gain, color.getY(i) * gain, color.getZ(i) * gain);
  }
  return hall;
}

// Vertex fade, not a local light or shadow pass. Sits just over the Wood deck.
function spill() {
  const plane = new THREE.PlaneGeometry(3, 1.85, 12, 8).rotateX(-Math.PI / 2).translate(0, 0.012, 0.925);
  const p = plane.attributes.position;
  const colors = [];
  for (let i = 0; i < p.count; i++) {
    const d = (p.getX(i) / 1.5) ** 2 + (p.getZ(i) / 1.85) ** 2;
    const f = Math.max(0, 1 - d) ** 2;
    colors.push(f, f, f);
  }
  plane.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return plane;
}

function noPick() {}

export function createDoorKit() {
  const wing = leaf(), landing = entry(), wash = spill();
  // Baked voxel shading keeps the recess readable under a deep porch and
  // avoids stale cast shadows from moving leaves in the village's cached map.
  const wood = new THREE.MeshBasicMaterial({ vertexColors: true });
  const inside = new THREE.MeshBasicMaterial({ vertexColors: true });
  const light = new THREE.MeshBasicMaterial({
    color: 0xffab47, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });

  function setLook(look) {
    const dusk = Math.max(look?.night ?? 0, 0.65 * (look?.twilight ?? 0));
    wood.color.setRGB(0.86 - 0.19*dusk, 0.81 - 0.33*dusk, 0.8 - 0.4*dusk);
    inside.color.setRGB(1, 0.96 - 0.13*dusk, 0.88 - 0.38*dusk);
    light.opacity = 0.23 + 0.46*dusk;
  }
  setLook();

  function make(id) {
    const root = new THREE.Group();
    const left = new THREE.Mesh(wing, wood), right = new THREE.Mesh(wing, wood);
    left.position.x = -1;
    right.position.x = 1;
    right.scale.x = -1;
    const hall = new THREE.Mesh(landing, inside);
    for (const mesh of [left, right, hall]) mesh.userData.homeId = id;
    const pool = new THREE.Mesh(wash, light);
    pool.raycast = noPick;
    root.add(left, right, hall, pool);
    function open(fraction) {
      const t = THREE.MathUtils.clamp(fraction, 0, 1);
      left.rotation.y = t * Math.PI / 2;
      right.rotation.y = -left.rotation.y;
      hall.visible = pool.visible = t > 0;
      pool.scale.x = 1 - Math.cos(left.rotation.y);
    }
    open(0);
    return { root, open };
  }

  const resources = [wing, landing, wash, wood, inside, light];
  function dispose() {
    for (const resource of resources) resource.dispose();
    resources.length = 0;
  }
  return { make, setLook, dispose };
}
