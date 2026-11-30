// Helpers for the second half of the home furniture art and the wall styles. OWNER: home-art-furniture-b.
// Pure (no DOM, no three.js). Contract: docs/ranked-game-home.md "Home art modules".
//
// - sculpt(x0, y0, z0, x1, y1, z1): a grid you draw in the PIECE's own voxel space (a floor piece: x and z run 0..32 per
//   cell, the front is z = 32, y = 0 is the floor; a wall piece: z = 0 is the wall, x runs along it). box / fill / dot
//   take those coordinates, so nothing is converted by hand.
// - assemble(frame, parts, extra): sculpts + pivots -> a Model (src/voxel/model.js). frame = [cx, cz], the piece's
//   centre in its own space ([16, 16] floor 1x1, [32, 16] floor 2x1, [16, 0] wall: back on the wall, centred along x).
//   A root part's default pivot is [cx, 0, cz]; a part that moves gives its own pivot (and 'parent' for children).
// - shapes (Cone, Taper, Torus, Rnd, Blade, Star) to combine with the engine's Ell / Box / Cyl / Cap / AND / OR / NOT.
// - flame(s, ...), flicker(...), glow(...): small lit flames. glow() sets the material's emissive on the part's mesh
//   (animate() is the only place a module can reach the three.js objects), so flames stay bright under any light; when
//   the world swaps the material it simply reads as a lit colour.
import { Grid3, set, get as gget, Ell, Box, Cyl, Cap, AND, OR, NOT } from '../../../voxel/engine.js';
export { Ell, Box, Cyl, Cap, AND, OR, NOT };

export const CELL = 32;

// ---- colour ----
const rgb = (h) => { const n = parseInt(h.slice(1, 7), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const hex = (c) => '#' + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
export const mix = (a, b, t) => { const x = rgb(a), y = rgb(b); return hex(x.map((v, i) => v + (y[i] - v) * t)); };
export const lighten = (a, t) => mix(a, '#ffffff', t);
export const darken = (a, t) => mix(a, '#000000', t);
// Deterministic per-cell variety (no Math.random: a model must always build the same).
export const hash = (a, b = 0, c = 0) => { let h = (Math.imul(a + 374761393, 668265263) ^ Math.imul(b + 1274126177, 2246822519) ^ Math.imul(c + 97, 3266489917)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
export const pick = (list, r) => list[Math.min(list.length - 1, Math.floor(r * list.length))];

// The shared palette: warm woods, brass, cream, the greens of the plants. A room reads as one set.
export const PAL = {
  wood: { dk: '#5e3a22', md: '#8a5a34', lt: '#b07a46', pl: '#d29a60' },
  walnut: { dk: '#3e2616', md: '#5e3a22', lt: '#7a4e2e' },
  brass: { dk: '#8a5a10', md: '#c48c24', lt: '#e8b844', hi: '#fff2a8' },
  iron: { dk: '#2e3038', md: '#4e525e', lt: '#686d7c' },
  cream: { dk: '#c9b68a', md: '#efe2c4', lt: '#fffaf0' },
  stone: { dk: '#6c6a82', md: '#9a98ae', lt: '#c2c0d2' },
  leaf: { dk: '#2f6e34', md: '#4e9a44', lt: '#6cbc52', hi: '#9ad46a' },
  clay: { dk: '#8e4426', md: '#c0663a', lt: '#dc8450' },
  soil: '#4a3220',
  glass: '#cdeaf4',
  flame: { out: '#ff8a22', mid: '#ffc238', in: '#fff2a8', tip: '#e8501c' },
};

// ---- sculpting in the piece's own voxel space ----
export function sculpt(x0, y0, z0, x1, y1, z1) {
  const grid = Grid3(x1 - x0, y1 - y0, z1 - z0), w = grid.w, h = grid.h;
  const s = {
    grid, min: [x0, y0, z0],
    // box(ax, ay, az, bx, by, bz, colour): the voxels [ax, bx) x [ay, by) x [az, bz); colour 0 erases
    box(ax, ay, az, bx, by, bz, c) {
      ax = Math.round(ax); ay = Math.round(ay); az = Math.round(az); bx = Math.round(bx); by = Math.round(by); bz = Math.round(bz); // whole voxels only (a fractional index would land 16 voxels away)
      for (let z = Math.max(az, z0); z < Math.min(bz, z1); z++) for (let y = Math.max(ay, y0); y < Math.min(by, y1); y++) for (let x = Math.max(ax, x0); x < Math.min(bx, x1); x++)
        grid.v[((z - z0) * h + (y - y0)) * w + (x - x0)] = c;
      return s;
    },
    // fill(colour, test): every voxel whose centre passes test(x, y, z) (continuous piece coordinates)
    fill(c, test) {
      for (let z = 0; z < grid.d; z++) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++)
        if (test(x + x0 + 0.5, y + y0 + 0.5, z + z0 + 0.5)) grid.v[(z * h + y) * w + x] = c;
      return s;
    },
    // paint(colourOrFn, test): recolour only the voxels that already exist (fn(x, y, z, current) -> colour | null)
    paint(c, test) {
      for (let z = 0; z < grid.d; z++) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = (z * h + y) * w + x, cur = grid.v[i];
        if (cur && test(x + x0 + 0.5, y + y0 + 0.5, z + z0 + 0.5)) { const v = typeof c === 'function' ? c(x + x0, y + y0, z + z0, cur) : c; if (v) grid.v[i] = v; }
      }
      return s;
    },
    dot(x, y, z, c) { set(grid, x - x0, y - y0, z - z0, c); return s; },
    at(x, y, z) { return gget(grid, x - x0, y - y0, z - z0); },
    // the front-most (largest z) voxel of the column (x, y), or -1
    front(x, y) { for (let z = z1 - 1; z >= z0; z--) if (s.at(x, y, z)) return z; return -1; },
  };
  return s;
}

// assemble(frame, { name: { s: sculpt, pivot?: [x, y, z], parent?: name } }, { animate, ramps }) -> Model
export function assemble(frame, parts, extra = {}) {
  const pivotOf = (p) => p.pivot ?? [frame[0], 0, frame[1]];
  const out = {};
  for (const [name, p] of Object.entries(parts)) {
    const pv = pivotOf(p), par = p.parent ? parts[p.parent] : null, pp = par ? pivotOf(par) : [frame[0], 0, frame[1]];
    out[name] = {
      grid: p.s.grid,
      pivot: [pv[0] - p.s.min[0], pv[1] - p.s.min[1], pv[2] - p.s.min[2]],
      at: par ? [pv[0] - pp[0], pv[1] - pp[1], pv[2] - pp[2]] : [pv[0] - frame[0], pv[1], pv[2] - frame[1]],
      ...(par ? { parent: p.parent } : {}),
    };
  }
  return { parts: out, ...extra };
}

// ---- shapes (continuous piece coordinates) ----
// Truncated cone along y through (cx, cz): radius r0 at y0, r1 at y1.
export const Cone = (cx, cz, r0, r1, y0, y1) => (x, y, z) => {
  if (y < y0 || y >= y1) return false;
  const r = r0 + (r1 - r0) * ((y - y0) / (y1 - y0));
  return (x - cx) ** 2 + (z - cz) ** 2 <= r * r;
};
// Cone-sphere between two points (tapering limbs, stems, trunks).
export const Taper = ([ax, ay, az], [bx, by, bz], r0, r1 = r0) => (x, y, z) => {
  const dx = bx - ax, dy = by - ay, dz = bz - az, L = dx * dx + dy * dy + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy + (z - az) * dz) / L)), r = r0 + (r1 - r0) * t;
  return (x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2 + (z - az - t * dz) ** 2 <= r * r;
};
// Ring (torus) around an axis ('x' | 'y' | 'z') through (cx, cy, cz): ring radius R, tube radius r.
export const Torus = (axis, cx, cy, cz, R, r) => (x, y, z) => {
  const [a, b, c] = axis === 'z' ? [x - cx, y - cy, z - cz] : axis === 'y' ? [x - cx, z - cz, y - cy] : [y - cy, z - cz, x - cx];
  return (Math.hypot(a, b) - R) ** 2 + c * c <= r * r;
};
// A box with rounded (chamfered) edges: radius r in x and z (a chunky pillow), flat top and bottom.
export const Rnd = (x0, y0, z0, x1, y1, z1, r = 1.5) => (x, y, z) => {
  if (x < x0 || x >= x1 || y < y0 || y >= y1 || z < z0 || z >= z1) return false;
  const dx = Math.max(x0 + r - x, 0, x - (x1 - r)), dz = Math.max(z0 + r - z, 0, z - (z1 - r));
  return dx * dx + dz * dz <= r * r;
};
// A leaf blade from S along unit direction d, bending plane normal n (unit, perpendicular to d), length len, half width w, half thickness th.
export const Blade = (S, d, n, len, w, th) => {
  const p = [d[1] * n[2] - d[2] * n[1], d[2] * n[0] - d[0] * n[2], d[0] * n[1] - d[1] * n[0]];
  return (x, y, z) => {
    const rx = x - S[0], ry = y - S[1], rz = z - S[2], u = (rx * d[0] + ry * d[1] + rz * d[2]) / len;
    if (u < -0.02 || u > 1) return false;
    const hw = w * Math.sin(Math.PI * Math.min(1, u * 0.9 + 0.1)) ** 0.7;
    return Math.abs(rx * p[0] + ry * p[1] + rz * p[2]) <= hw && Math.abs(rx * n[0] + ry * n[1] + rz * n[2]) <= th;
  };
};
// A five (or n) pointed star in the x-y plane about (cx, cy), outer radius R, inner radius r0.
export const Star = (cx, cy, R, r0, n = 5, rot = Math.PI / 2) => (x, y) => {
  const dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy);
  if (d > R) return false;
  let a = (Math.atan2(dy, dx) - rot) % (2 * Math.PI / n); if (a < 0) a += 2 * Math.PI / n;
  const half = Math.PI / n, t = a < half ? a / half : (2 * half - a) / half; // 0 at a tip, 1 at a notch
  return d <= R + (r0 - R) * t;
};

// ---- wall tiles ----
// wallTile(fn) -> Grid3 (32 x 96 x 4). fn(x, y) -> colour | [colour, depth] | 0: depth 1..4 voxels from the wall plane
// (z = 0); the surface at z = depth - 1 faces the room (+z). Default depth 4, so a style that needs relief draws its
// field at 3 and its trims at 4. The tile repeats along the wall: patterns must be periodic in x (32).
export function wallTile(fn) {
  const g = Grid3(32, 96, 4);
  for (let y = 0; y < 96; y++) for (let x = 0; x < 32; x++) {
    const r = fn(x, y); if (!r) continue;
    const [c, d] = Array.isArray(r) ? r : [r, 4];
    for (let z = 0; z < d; z++) g.v[(z * 96 + y) * 32 + x] = c;
  }
  return g;
}

// ---- flames ----
// A small teardrop flame standing on (cx, y0, cz), h tall, w the base half width. Coloured by where a voxel sits in the
// flame (pale core low and central, yellow, orange at the rim, deep orange at the tip), so it reads from any side.
export function flame(s, cx, y0, cz, h, w, pal = PAL.flame) {
  const prof = (t) => w * Math.pow(Math.max(0, Math.sin(Math.PI * Math.min(1, Math.pow(Math.max(0, t), 0.55)))), 0.9);
  const score = (x, y, z) => {
    const t = (y - y0) / h;
    if (t < 0 || t >= 1) return 9;
    const r = prof(t), d = Math.hypot(x - cx, z - cz);
    if (d > r) return 9;
    return 0.62 * (d / Math.max(r, 0.6)) + 0.5 * t;
  };
  const bands = [[0.0, 0.3, pal.in], [0.3, 0.6, pal.mid], [0.6, 0.85, pal.out], [0.85, 9, pal.tip ?? '#e0481a']];
  for (const [lo, hi, c] of bands) s.fill(c, (x, y, z) => { const v = score(x, y, z); return v >= lo && v < hi; });
  return s;
}
// A deterministic flicker 0..1 without Math.random: a few detuned sines, phase per flame.
export const wobble = (t, ph = 0) => 0.5 + 0.28 * Math.sin(t * 9.1 + ph * 6.3) + 0.14 * Math.sin(t * 15.7 + ph * 2.1) + 0.08 * Math.sin(t * 23.3 + ph * 4.7);
// Flicker a flame joint (pivot at its base): height and width breathe, the tip leans. Reduced motion: a still flame.
export function flicker(joint, t, reduced, { ph = 0, amp = 0.16, lean = 0.07 } = {}) {
  if (!joint) return;
  if (reduced) return; // rest pose: the model's drawn flame
  const k = wobble(t, ph);
  joint.scale.y = 1 + (k - 0.5) * 2 * amp;
  joint.scale.x = joint.scale.z = 1 - (k - 0.5) * amp;
  joint.rotation.z = Math.sin(t * 5.3 + ph * 8) * lean;
  joint.rotation.x = Math.sin(t * 4.1 + ph * 5) * lean * 0.6;
}
// Make a part's mesh glow (emissive colour and strength). Safe on stand-ins (no mesh, no material).
const lit = new WeakSet();
export function glow(joint, color, k = 1) {
  if (!joint?.traverse) return;
  joint.traverse((o) => {
    const m = o.isMesh ? o.material : null;
    if (!m || !m.emissive || m.isMeshBasicMaterial) return;
    if (!lit.has(m)) { m.emissive.set(color); lit.add(m); }
    m.emissiveIntensity = k;
  });
}
