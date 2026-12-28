// Obsidian caldera. Thin height fields for the two banks; the deeper wall
// and its scree are clusters of small, reusable outcrops.
import { sculpt, hash, pick } from '../../home/art/lib/furniture-b.js';
import { toGeometry } from '../../voxel/engine.js';
import { anvil, brazier, spillway, sword } from './forge.js';

const flags = ['#384461', '#424961', '#404761', '#34405a', '#44475c'];
const seam = '#2b344e', rim = '#4d556f', foot = '#201f32';
const heat = ['#703037', '#aa3924', '#ee5a18', '#ff9a28'];

// Cooled plates, large enough to read under the heroes. Only the outer
// fractures are still hot. The whole playable tread stays flush at y=0.
function crust(bay, river, braziers) {
  const s = sculpt(-88, -6, -60, 88, 0, 82);
  for (let x = -88; x < 88; x++) {
    const bank = Math.round(river * 8 + 2 + 1.4 * Math.sin(x * 0.12) + Math.sin(x * 0.5) + hash(x >> 2, 1) * 2);
    for (let z = bank; z < 82; z++) {
      const u = x + 0.5, v = z + 0.5 - bay.z * 8;
      const pool = Math.hypot(u, v) - bay.r * 8;
      const side = 85 - Math.abs(u) + 2 * Math.sin(z * 0.25);
      const bankDist = Math.min(z - bank, side, 79 + 2 * Math.sin(x * 0.18) - z);
      const shore = Math.min(pool, bankDist);
      if (shore < -2) continue;
      // Slumping shelves, orange along the contact with the liquid.
      const n = hash(x >> 1, z >> 1);
      s.box(x, -6, z, x + 1, -3, z + 1, shore < 0 ? pick(heat, n) : '#82312c');
      if (shore < 0) continue;
      s.box(x, -3, z, x + 1, -1, z + 1, shore < 1.5 ? foot : seam);

      // Closest two jittered cooling centres determine both the stone
      // and its distance to a fault. Shade the exposed edge of one bank.
      let d = Infinity, next = Infinity, tone, lit;
      const i = Math.floor(x / 14), j = Math.floor(z / 11);
      for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) {
        const dx = x - a * 14 - 2 - hash(a, b, 1) * 10, dz = z - b * 11 - 1 - hash(a, b, 2) * 9;
        const dist = dx * dx + dz * dz;
        if (dist < d) {
          next = d; d = dist; tone = hash(a, b, 3); lit = dx + dz < 0;
        } else next = Math.min(next, dist);
      }
      const gap = next - d;
      let c = pick(flags, tone);
      if (gap < 11) {
        c = seam;
        if (shore < 2 + 9 * tone && n > 0.28) c = pick(heat, n * 0.75);
      } else if (gap < 30 && lit) c = rim;
      else if (n > 0.965) c = '#49516c';
      if (pool < 4) {
        const key = Math.min(Math.abs(u), Math.abs(v), Math.abs(Math.abs(u) - Math.abs(v)) * 0.7);
        if (key < 1) c = pool < 2 ? '#ffbb56' : '#976044';
        else if (key < 2.1) c = pool < 3 ? '#6d4a3f' : foot;
        else if (pool < 3) c = pool < 1 ? '#9f5840' : pool < 2 ? '#493344' : foot;
        if (key < 2.1) s.box(x, -3, z, x + 1, -1, z + 1, '#a4512d');
      } else if (bankDist < 1) c = pick(['#733232', '#a2492f', '#4f3540'], n);
      for (const [bx, bz] of braziers) {
        const r = Math.hypot(u - bx * 8 - 1, z - bz * 8 + 2);
        if (r < 9) c = r < 7 ? foot : seam;
      }
      s.dot(x, -1, z, c);
    }
  }
  return s;
}

// Broad cooling terraces and occasional molten seams on the far shore.
function farBank() {
  const s = sculpt(-72, -4, -72, 72, 7, -29);
  for (let x = -72; x < 72; x++) {
    const bank = Math.round(-40 + 1.6 * Math.sin(x * 0.37) + 1.3 * Math.sin(x * 0.8) + hash(x >> 1));
    for (let z = -72; z <= bank; z++) {
      const r = hash(x >> 2, z >> 2), h = Math.min(6, Math.floor((bank - z + 3 * r) / 5));
      s.box(x, -4, z, x + 1, -1, z + 1, z === bank ? '#b7371e' : foot);
      s.box(x, -1, z, x + 1, h, z + 1, '#29263a');
      s.dot(x, h, z, r > 0.92 && h === 0 ? '#8b3123' : pick(flags, r));
    }
  }
  return s;
}

// A broken basalt dyke: a heavy foot, vertical cleavages, staggered
// fragment tops. Use the same model at smaller scales for river rubble.
function outcrop(seed) {
  const s = sculpt(-7, 0, -7, 7, 18, 7);
  for (const [x, z, w, h] of [[0, 0, 5, 18], [-4, 1, 3, 13], [3, 3, 3, 10], [-1, 5, 2, 7]]) {
    const k = h === 18 ? h : h - Math.floor(hash(x, z, seed) * 4);
    for (let i = -w; i < w; i++) for (let j = -w; j < w; j++) {
      const a = Math.abs(i + 0.5), b = Math.abs(j + 0.5);
      if (a + b > w * 1.55) continue;
      const y = k - (i < -1 && j > 0 ? 2 : 0) - (a + b > w ? 1 : 0);
      const color = pick(['#25263a', '#303149', '#3c3b54'], hash(i >> 1, j >> 1, seed));
      s.box(x + i, 0, z + j, x + i + 1, y - 1, z + j + 1, color);
      s.dot(x + i, y - 1, z + j, a + b > w ? '#414156' : pick(flags, hash(x, j >> 1, seed)));
    }
  }
  // Ore veins exposed by the hot fracture on two faces.
  for (let i = 0; i < 8; i++) {
    const x = Math.floor(i / 3) - 1, c = i < 3 ? '#ee5111' : i < 6 ? '#9e2919' : '#632737';
    s.box(x, i, 4, x + 1, i + 1, 7, c).box(-7, i, x, -5, i + 1, x + 1, c);
  }
  return s;
}

function stalactite() {
  const s = sculpt(-6, -24, -6, 6, 0, 6);
  for (let y = 0; y < 24; y++) {
    const r = 1 + Math.floor(5 * (1 - y / 24) ** 2);
    s.box(-r, -y - 1, 1 - r, r, -y, r, '#222035');
    s.box(1 - r, -y - 1, -r, r, -y, r + 1, y > 21 ? '#a22e1b' : '#39374b');
  }
  return s;
}

// A stepped, ash-covered cone at the head of the valley, with hot runs
// spilling from the crater. Coarser here: two voxels per world unit.
function peak() {
  const s = sculpt(-24, -2, -18, 24, 11, 18);
  for (let x = -24; x < 24; x++) for (let z = -18; z < 18; z++) {
    const r = Math.hypot(x * 0.8, z * 1.4), n = hash(x >> 1, z >> 1);
    const h = Math.floor(10 - Math.max(0, r - 4) * 0.7 - 1.5 * n);
    if (h < 0) continue;
    const flow = Math.abs(x + 0.6 * z + Math.sin(z * 0.7)) < 1.2 || Math.abs(x - 0.45 * z) < 1;
    const c = flow && h > 1 ? pick(heat, n) : h > 6 ? '#91818b' : '#594959';
    s.box(x, -2, z, x + 1, h, z + 1, '#393548').dot(x, h, z, r < 4 ? '#ff691c' : c);
  }
  return s;
}

export function buildCaldera(THREE, root, geo, material, { island, bay, river, braziers, rocks, spill, crater }) {
  function geometry(piece, density) {
    return geo(toGeometry(THREE, piece.grid, {
      scale: 1 / density, origin: piece.min.map(v => -v), outline: false, shade: 0.18, aoStrength: 0.85, eps: 0,
    }));
  }
  function place(name, piece, density, x, y, z) {
    const mesh = new THREE.Mesh(geometry(piece, density), material);
    mesh.name = name; mesh.position.set(x, y, z); root.add(mesh);
    return mesh;
  }
  function scatter(name, piece, density, sites) {
    const group = new THREE.InstancedMesh(geometry(piece, density), material, sites.length);
    const matrix = new THREE.Matrix4();
    sites.forEach(([x, y, z, w, h], i) => {
      matrix.makeRotationY(i % 4 * Math.PI / 2);
      matrix.scale(new THREE.Vector3(w, h, w)).setPosition(x, y, z);
      group.setMatrixAt(i, matrix);
    });
    group.name = name; root.add(group);
    return group;
  }
  place('Cooling plates', crust(bay, river, braziers), 8, 0, 0, 0);
  place('River terraces', farBank(), 4, 0, 0, 0);
  place('Anvil', anvil(), 16, island.x, island.top, island.z);
  scatter('Fire baskets', brazier(), 16, braziers.map(([x, z]) => [x, 0, z, 1, 1]));
  place('Furnace', spillway(), 8, spill.x, spill.y, spill.z);
  const blade = place('The fallen sword', sword(), 8, 5.3, -0.45, -7.35);
  blade.rotation.z = -0.31;

  const scree = rocks.map(({ x, z, top, s }) => [x, -0.75, z, s, (0.75 + top) / 2.25]);
  for (const [x, z, h, w] of [
    [-7.8, -7.9, 1.7, 1], [-7.2, -7.1, 0.4, 0.8], [-3.5, -7.85, 1, 0.95], [-2.7, -7.4, 0.3, 0.7],
    [2.4, -8.4, 0.45, 1], [4.6, -7.6, 0.4, 0.85], [5.4, -7.8, 1, 1.1], [6.3, -7.8, 1.3, 1.25],
    [7.2, -7.5, 0.45, 1], [6, -7, 0.4, 0.8], [8.1, -8.3, 2, 1.2], [5.25, -6.9, 0.55, 0.85],
  ]) scree.push([x, -0.75, z, w, (h + 0.75) / 2.25]);
  scatter('Black glass', outcrop(2), 8, scree);

  const rimSites = [], back = [], teeth = [];
  for (let i = 0; i < 44; i++) {
    const a = Math.PI * (-0.1 + i / 43 * 1.2);
    const x = Math.cos(a) * (11.6 + hash(i)), z = -1 - Math.sin(a) * (10 + hash(i, 1) * 2);
    const notch = z < -8 && Math.abs(x) < 8;
    const h = 3 + 3 * hash(i, 2) + 1.2 * Math.sin(i * 0.85);
    (notch ? back : rimSites).push([x, -1, z, 1.4 + hash(i, 3) * 0.5, (h + 1) / 2.25]);
    if (z < -5 && Math.abs(x - spill.x) > 2.3) teeth.push([x * 0.97, 7.6, z + 0.75, 1 + hash(i, 4), 0.7 + hash(i, 5)]);
    if (!notch && i % 2 === 0) rimSites.push([x * 1.4, -1, z * 1.5, 3, 1.8 + hash(i, 6) * 2]);
    // A second, lower course makes a broken staircase towards the arena.
    if (!notch && z < 1) rimSites.push([x * 0.87, -0.8, z, 0.7 + hash(i, 7), 0.55 + hash(i, 8)]);
  }
  scatter('Basalt cliffs', outcrop(1), 8, rimSites);
  const wall = scatter('Crater notch', outcrop(3), 8, back);
  const roof = scatter('Stalactites', stalactite(), 8, teeth);
  const cone = place('Ash peak', peak(), 2, crater.x, -1, crater.z);
  return (openness, hanging) => {
    wall.position.y = -6 * openness;
    roof.position.y = 6 * (1 - hanging); roof.visible = hanging > 0.01;
    // Offset the half-unit ledges from the terraces where they overlap.
    cone.position.y = -1.02 - 5 * (1 - openness); cone.visible = openness > 0.02;
  };
}
