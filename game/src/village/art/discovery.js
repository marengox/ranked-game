// Each carving becomes both a mesh and a small front elevation for the
// fieldbook. Keep the engraving, not the voxel volume, after meshing.
import * as THREE from 'three';
import { sculpt } from '../../home/art/lib/furniture-b.js';
import { VOXEL } from '../../voxel/contract.js';
import { toGeometry } from '../../voxel/engine.js';

const plum = '#41273b', oak = '#985438', bark = '#603440', cider = '#d47b39';
const brass = '#bb692a', gold = '#ffba3d', sun = '#fff094', pearl = '#fff4cd';
const sea = '#154860', teal = '#19787a', jade = '#49ba98';
const slate = '#565068', stone = '#95858a', ash = '#dcb192', red = '#e74637';

function course(s, y, h, r, colour, x = 0) {
  const lip = Math.floor(r * 0.65);
  s.box(x - r, y, -lip, x + r, y + h, lip, colour);
  s.box(x - lip, y, -r, x + lip, y + h, r, colour);
}

function cairn(s) {
  let y = 0;
  for (const [x, r, h, paint] of [[0, 13, 6, stone], [-2, 10, 7, ash], [2, 9, 6, stone],
    [0, 7, 5, ash], [-1, 5, 5, stone], [0, 4, 5, pearl]]) {
    course(s, y, 1, r - 1, slate, x);
    course(s, y + 1, h - 2, r, paint, x);
    course(s, y + h - 1, 1, r - 1, pearl, x);
    y += h;
  }
  s.box(-2, 32, -2, 1, 69, 1, bark);
  s.box(-2, 32, 1, -1, 69, 2, cider);
  course(s, 67, 3, 3, gold);
  for (let x = 1; x < 21; x++) {
    const top = 64 - Math.floor(3 * Math.sin(x / 5));
    const z = Math.round(2 * Math.sin(x / 3));
    const h = Math.max(2, 13 - Math.floor(x / 1.7));
    s.box(x, top - h, z - 1, x + 1, top, z + 1, red);
    s.box(x, top - 1, z - 1, x + 1, top, z + 1, gold);
  }
  for (const h of [20, 24, 28]) s.box(-2, h, -7, 1, h + 2, 7, red);
}

function heron(s) {
  course(s, 0, 4, 12, teal);
  course(s, 4, 2, 11, jade);
  for (const x of [-4, 2]) {
    s.box(x, 5, -1, x + 2, 22, 1, gold);
    s.box(x - 1, 6, -2, x + 5, 7, 2, brass);
  }
  course(s, 19, 7, 8, pearl, -2);
  s.box(-12, 23, -6, 8, 30, 6, pearl);
  for (let i = 0; i < 4; i++) {
    const l = -17 + i * 4;
    s.box(l, 22 + i, -7, l + 7, 25 + i * 2, 7, i % 2 ? '#8cabc0' : '#afd7d4');
    s.box(l + 2, 24 + i * 2, -6, l + 7, 26 + i * 2, 6, pearl);
  }
  s.box(4, 23, -3, 10, 38, 3, pearl);
  s.box(1, 35, -3, 9, 43, 3, pearl);
  s.box(1, 41, -3, 6, 49, 3, pearl);
  s.box(0, 46, -4, 12, 53, 4, pearl);
  s.box(-7, 51, -3, 10, 53, 3, sea);
  for (const z of [-5, 4]) s.box(7, 49, z, 10, 52, z + 1, plum);
  s.box(12, 46, -2, 18, 50, 2, gold);
  s.box(18, 46, -1, 22, 48, 1, cider);
}

function bell(s) {
  for (const x of [-11, 11]) {
    s.box(x - 3, 0, -6, x + 3, 42, 6, stone);
    for (const y of [0, 11, 36]) {
      s.box(x - 4, y, -7, x + 4, y + 3, 7, slate);
      s.box(x - 4, y + 3, -7, x + 4, y + 4, 7, ash);
    }
    s.box(x - 1, 17, 6, x + 1, 32, 7, ash);
  }
  s.box(-15, 40, -7, 15, 45, 7, ash);
  s.box(-12, 45, -6, 12, 48, 6, stone);
  s.box(-7, 48, -5, 7, 51, 5, jade);
  course(s, 38, 5, 3, brass);
  course(s, 35, 3, 4, jade);
  course(s, 23, 12, 6, teal);
  course(s, 22, 3, 7, jade);
  course(s, 19, 3, 8, gold);
  course(s, 15, 4, 3, brass);
  for (const y of [26, 33]) course(s, y, 1, 6, gold);
  s.box(-1, 28, -7, 1, 32, 7, sun);
}

function blossom(s) {
  course(s, 0, 4, 13, sea);
  course(s, 4, 3, 11, teal);
  course(s, 7, 3, 8, jade);
  course(s, 10, 16, 4, teal);
  course(s, 16, 2, 5, gold);
  course(s, 24, 3, 8, jade);
  course(s, 27, 10, 5, gold);
  course(s, 37, 2, 4, sun);
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4;
    for (let h = 0; h < (i % 2 ? 19 : 13); h++) {
      const r = Math.min(15, 4 + h);
      const x = Math.round(r * Math.cos(a)), z = Math.round(r * Math.sin(a));
      const k = Math.max(1, 5 - Math.floor(Math.abs(h - 7) / 2));
      const hue = h < 4 ? '#a33759' : h < 8 ? '#ed5377' : h < 12 ? '#ff93a3' : '#ffe4c9';
      s.box(x - k, 25 + h, z - k, x + k, 26 + h, z + k, hue);
    }
  }
}

function helm(s) {
  course(s, 0, 5, 12, slate);
  course(s, 5, 3, 10, stone);
  s.box(-4, 8, -6, 4, 34, -2, bark);
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4;
    for (let d = 4; d <= 19; d++) {
      const x = Math.round(d * Math.sin(a)), y = 32 + Math.round(d * Math.cos(a));
      const r = d >= 15 ? 2 : 1;
      s.box(x - r, y - r, -2, x + r, y + r, 2, !i ? gold : d === 19 ? brass : cider);
    }
  }
  for (let x = -16; x < 16; x++) for (let y = -16; y < 16; y++) {
    const d = Math.hypot(x + 0.5, y + 0.5);
    if (d > 11 && d <= 15) s.box(x, y + 32, -3, x + 1, y + 33, 3, d > 14 ? cider : oak);
    if (d < 5) s.box(x, y + 32, -4, x + 1, y + 33, 4, d < 3 ? gold : bark);
  }
}

function lantern(s) {
  course(s, 0, 4, 13, slate);
  course(s, 4, 3, 10, stone);
  course(s, 7, 20, 5, sea);
  course(s, 12, 3, 6, jade);
  course(s, 25, 3, 8, brass);
  course(s, 28, 3, 11, teal);
  course(s, 31, 21, 8, gold);
  for (const x of [-8, 6]) for (const z of [-8, 6]) s.box(x, 31, z, x + 2, 52, z + 2, sea);
  for (let i = -3; i <= 3; i++) {
    const d = 8 - Math.abs(i) * 2;
    s.box(i, 41 - d, -9, i + 1, 41 + d, 9, sun);
    s.box(-9, 41 - d, i, 9, 41 + d, i + 1, sun);
  }
  for (let i = 0; i < 5; i++) course(s, 52 + i * 3, 3, 12 - i * 2, i % 2 ? teal : jade);
  course(s, 67, 5, 2, gold);
}

const drawings = {
  'pass-cairn': cairn, 'pool-heron': heron, 'tide-bell': bell,
  'spring-lotus': blossom, 'reef-wheel': helm, 'summit-light': lantern,
};

export function createDiscoveryArt(sites) {
  const root = new THREE.Group(), faces = new Map();
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  for (const site of sites) {
    const s = sculpt(-22, 0, -20, 22, 72, 20);
    drawings[site.id](s);
    const face = [];
    for (let x = -22; x < 22; x++) for (let y = 0; y < 72; y++) {
      const colour = s.at(x, y, s.front(x, y));
      if (colour) face.push({ x, y, colour });
    }
    faces.set(site.id, face);
    const mesh = new THREE.Mesh(toGeometry(THREE, s.grid, {
      origin: [22, 0, 20], scale: VOXEL, outline: false, ao: false,
    }), material);
    mesh.userData.interactionId = site.id;
    mesh.position.set(site.x, site.y, site.z);
    mesh.rotation.y = site.landing.yaw + Math.PI;
    mesh.castShadow = mesh.receiveShadow = true;
    root.add(mesh);
  }
  return {
    root, faces,
    dispose() {
      root.removeFromParent();
      for (const mesh of root.children) mesh.geometry.dispose();
      material.dispose();
    },
  };
}
