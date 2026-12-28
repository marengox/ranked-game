// A shallow tray of sod, with inset stepping stones and a spring-fed hollow.
// The whole playable clearing (including the paths) finishes at exactly y = 0.
import { sculpt, mix } from '../../home/art/lib/furniture-b.js';
import { hash } from './paint.js';
import { DAIS, FENCE, HOUSE, ISLET, LAMPS, PATH, POND, SIGN, TRAIL, distToPoly } from './layout.js';

const grass = ['#599c55', '#65a754', '#70af54', '#79b954', '#86c15a', '#96c861', '#a8cd69'];
const ochre = ['#af8d59', '#c6a667', '#d6b774', '#dfc483', '#edd496'];
const shade = new Map([...grass, ...ochre, '#528565'].map(c => [c, [0, 0.22, 0.45, 0.65].map(k => mix(c, '#13383d', k))]));
const stride = 8, edge = 14 * stride;

// Stamp the contact shadows into the sod before meshing; moveable plinths
// have separate soft shadows that travel with them.
function contacts(S, edge, stride) {
  const width = 2 * edge, mask = new Uint8Array(width * width);
  function stamp(cx, cz, rx, rz, strength = 3) {
    for (let j = Math.floor((cz - rz) * stride); j < (cz + rz) * stride; j++) {
      for (let i = Math.floor((cx - rx) * stride); i < (cx + rx) * stride; i++) {
        if (i < -edge || i >= edge || j < -edge || j >= edge) continue;
        const d = (((i + 0.5) / stride - cx) / rx) ** 2 + (((j + 0.5) / stride - cz) / rz) ** 2;
        const k = (j + edge) * width + i + edge;
        mask[k] = Math.max(mask[k], Math.ceil((1 - d) * strength));
      }
    }
  }
  stamp(DAIS.x + 0.14, DAIS.z - 0.1, 1.95, 1.78);
  stamp(DAIS.x, DAIS.z, 1.57, 1.46, 7);
  stamp(HOUSE.x + 0.24, HOUSE.z, 3.4, 2.5);
  stamp((FENCE.x0 + FENCE.x1) / 2, FENCE.z - 0.18, 2.7, 0.47);
  for (const l of [...LAMPS, SIGN]) stamp(l.x + 0.08, l.z, 0.56, 0.46);
  for (const t of [...S.bushes, ...S.rim]) stamp(t.x + 0.2, t.z - 0.1, 1.22 * t.s, 0.94 * t.s);
  for (const t of [...S.oaks, ...S.rowans, ...S.pines]) {
    stamp(t.x, t.z, 1.36, 1.36, 5);
    stamp(t.x + 0.8, t.z - 0.75, 2.7 * t.s, 2.1 * t.s, 2);
  }
  return (i, j) => Math.min(3, mask[(j + edge) * width + i + edge]);
}

function sod(i, j, x, z, r) {
  // Long scalloped bands of clover and sunlight, occasionally broken by
  // tiny gold-green tips. Keep the hero ring less contrasty than its banks.
  const fleck = hash(i, j, 8);
  const wave = Math.sin(1.6 * z + 0.7 * x) + 0.55 * Math.sin(2.1 * x - 3.4 * z)
    + Math.sin(0.6 * z - 1.2 * x) + 0.42 * Math.sin(6 * z + 2 * x);
  const step = Math.round((r < 5 ? 3.6 : 2.7) + 0.7 * wave + 0.7 * hash(i >> 1, j >> 1) - 0.35);
  const trail = Math.min(distToPoly(PATH, x, z) - 0.84, distToPoly(TRAIL, x, z) - 0.5);
  // A worn loop of broken pavers, curling into the approach from the south.
  const path = Math.min(trail, Math.abs(r - 5.76 - wave * 0.08) - 0.38);
  if (path < 0.3) {
    const row = Math.floor(j / 3), col = Math.floor((i + (row & 1) * 2) / 5);
    const stone = hash(col, row, 7), worn = hash(col, row, 3) * 0.48;
    if (path + worn < 0.35 && (trail < 0.2 || stone > 0.17)) {
      if (fleck < 0.05 || (i + row * 2) % 5 === 0 && j % 3 === 0) return ochre[0];
      return ochre[1 + Math.floor(stone * 4)];
    }
  }
  return grass[Math.min(6, Math.max(0, step + (fleck < 0.017 ? 2 : fleck > 0.982 ? -2 : 0)))];
}

export function meadow(S) {
  const s = sculpt(-edge, -2, -edge, edge, 3, edge);
  const shadow = contacts(S, edge, stride);
  s.box(-edge, -2, -edge, edge, -1, edge, '#695034');
  for (let j = -edge; j < edge; j++) for (let i = -edge; i < edge; i++) {
    const x = (i + 0.5) / stride, z = (j + 0.5) / stride;
    const r = Math.hypot(x - DAIS.x, z - DAIS.z);
    const bank = Math.hypot(x - POND.x, z - POND.z) - POND.r;
    if (bank < -0.13) continue;
    const c = shade.get(sod(i, j, x, z, r))[shadow(i, j)];
    if (bank < 0.56) {
      const h = bank < 0.1 ? 1 : bank < 0.3 ? 2 : 1;
      s.box(i, -1, j, i + 1, h - 1, j + 1, '#536d52');
      s.dot(i, h - 1, j, bank < 0.1 ? '#95a37a' : c);
    } else s.dot(i, -1, j, c);
  }
  return s;
}

// Terraced rim and green heart; the pond is still visible between courses.
export function island() {
  const s = sculpt(-15, -1, -15, 15, 4, 15);
  for (let i = -15; i < 15; i++) for (let j = -15; j < 15; j++) {
    const d = Math.hypot(i + 0.5, j + 0.5) - ISLET.r * stride;
    if (d > 0.4) continue;
    const h = d > -0.75 ? 2 : d > -2 ? 3 : 4;
    s.box(i, -1, j, i + 1, h - 1, j + 1, d > -1 ? '#636b60' : '#765139');
    s.dot(i, h - 1, j, h === 2 ? '#658547' : grass[hash(i >> 2, j >> 2) < 0.4 ? 5 : 3]);
  }
  return s;
}

// Woodland terraces. Query the very same half-height courses for the trees
// and their undergrowth, including the last ranks under the fog.
function course(i, j) {
  const x = i + 0.5, z = j + 0.5;
  if (Math.max(Math.abs(x), Math.abs(z)) < 14) return 0;
  const wave = Math.sin(x * 0.82 + z * 0.4) + Math.cos(z * 0.54 - x * 0.4);
  const rise = (Math.hypot(x, z) - 14) * 0.38;
  return Math.max(0, Math.min(12, Math.round(rise + wave * 0.58)));
}

export const forestY = (x, z) => course(Math.floor(x), Math.floor(z)) / 2;

export function hills(S) {
  const size = 64, s = sculpt(-size, -1, -size, size, 12, size);
  const shadow = contacts(S, size, 1);
  for (let i = -size; i < size; i++) for (let j = -size; j < size; j++) {
    if (i >= -14 && i < 14 && j >= -14 && j < 14) continue;
    const h = course(i, j);
    const patch = Math.sin(0.67 * i - 0.97 * j) + Math.cos(1.32 * j + 0.26 * i);
    const base = h > 5 ? '#528565' : grass[Math.round(2 + patch)];
    if (h > 0) s.box(i, -1, j, i + 1, h - 1, j + 1, '#426145');
    s.dot(i, h - 1, j, shade.get(base)[shadow(i, j)]);
  }
  return s;
}
