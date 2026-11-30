// Shared helpers for the Frozen peak voxel bosses (colossus, sphinx, hydra). Not a boss: the registry only reads
// ./*.js, this folder is skipped. Pure apart from glowKit/flash, which work on the three.js objects buildModel made.
//
// Colour: the glacier ramps (src/assets/palettes/glacier.js, night values), read as plain hex because
// buildModel meshes with the pixel engine's RAMPS only. hex('gI1') is a ramp's base colour, hex('gI1', 0) its
// highlight. The mesher shades hex voxels by face direction, so shape does the rest.
//
// Extension of the Model contract (documented here, mentioned in the done summary): voxels painted with
// '@<id>#rrggbb' (a "glow marker") are lifted out of a part grid by glowKit().take() and meshed separately with an
// unlit material, so eyes, runes and cracks stay bright in the dark scene and can flicker, pulse and flash.
// The extra meshes are attached lazily, on the first animate() call, to the part's joint (so they move with it).
import { Grid3, fill, set, get, Ell, Box, Cyl, Cap, Ext, toGeometry } from '../../engine.js';
import { P } from '../../../pixel/engine.js';
import { RAMPS } from '../../../assets/palettes/glacier.js';

export { Grid3, fill, set, get, Ell, Box, Cyl, Cap, Ext, P };
// The engine re-exports the pixel engine's 2D AND / OR / NOT (they drop z): these are the 3D versions.
export const AND = (...f) => (x, y, z) => f.every((t) => t(x, y, z));
export const OR = (...f) => (x, y, z) => f.some((t) => t(x, y, z));
export const NOT = (f) => (x, y, z) => !f(x, y, z);

export const hex = (name, i = 1) => (EXTRA[name] ?? RAMPS[name])[i];
// Beaten-state ranges (the 2D art's day values: mid blue that holds against bright snow and dark night alike).
const EXTRA = {
  gLionX: ['#cfe0f6', '#86a8dc', '#6a8ec8', '#4a6eaa', '#0c1840'], gLion2X: ['#bcd2f0', '#7498cf', '#5a7eb8', '#3e5e98', '#0c1840'],
  gManeX: ['#a8d6ee', '#5aa4d0', '#4488b8', '#316c98', '#0c1840'], gWingX: ['#c8e4f4', '#8cbcdc', '#6a98c4', '#4c76a4', '#14284c'],
  gFrozB: ['#c8ecfa', '#3a8ab4', '#2a6a98', '#1c4e78', '#061a38'], gFrozB2: ['#e8f8ff', '#7cc0e0', '#5aa0c8', '#3a80ac', '#061a38'],
};
export const INK = '#0a1a40', CYAN = '#7ff6ff', CYAN2 = '#3cc4e0', WHITE = '#ffffff', RED = '#ff7a50';

// ---- numbers ----
export const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const seg = (k, a, b) => clamp((k - a) / (b - a)); // progress of k through [a, b]
export const smooth = (t) => t * t * (3 - 2 * t);
export const easeOut = (t) => 1 - (1 - t) ** 3;
export const easeIn = (t) => t ** 3;
export const bounce = (t) => { // 0..1 with two small rebounds, ends at 1 (for things landing)
  if (t < 0.55) return (t / 0.55) ** 2;
  if (t < 0.8) return 1 - 0.14 * Math.sin(((t - 0.55) / 0.25) * Math.PI);
  return 1 - 0.05 * Math.sin(((t - 0.8) / 0.2) * Math.PI);
};
export const pulse = (k, a, b) => Math.sin(clamp((k - a) / (b - a)) * Math.PI); // 0 -> 1 -> 0 over [a, b]

// ---- shapes ----
// Tapered capsule from a to b, radius r0 at a and r1 at b (arms, necks, tails, horns, spikes).
export const Taper = ([ax, ay, az], [bx, by, bz], r0, r1 = r0) => (x, y, z) => {
  const dx = bx - ax, dy = by - ay, dz = bz - az, L = dx * dx + dy * dy + dz * dz || 1;
  const t = clamp(((x - ax) * dx + (y - ay) * dy + (z - az) * dz) / L), r = r0 + (r1 - r0) * t;
  return (x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2 + (z - az - t * dz) ** 2 <= r * r;
};
// Superellipsoid: |x/rx|^n + |y/ry|^n + |z/rz|^n <= 1. n = 2 is an ellipsoid, larger n is a rounded box: big flat faces, few
// quads (a stepped ellipsoid costs about twice as many triangles at the same size).
// SQUARE: every superellipsoid is made a little boxier than drawn (n + SQUARE): flatter planes and longer stair steps, a fifth fewer triangles
export const SQUARE = 1.2;
export const Sup = (cx, cy, cz, rx, ry, rz, n = 3) => { n += SQUARE; return (x, y, z) => (Math.abs(x - cx) / rx) ** n + (Math.abs(y - cy) / ry) ** n + (Math.abs(z - cz) / rz) ** n <= 1; };
// Superellipse column (rounded box): half sizes hx, hz around (cx, cz), y between y0 and y1, squareness n (2 = ellipse).
export const Round = (cx, y0, cz, hx, y1, hz, n = 3) => (x, y, z) => y >= y0 && y < y1 && (Math.abs(x - cx) / hx) ** n + (Math.abs(z - cz) / hz) ** n <= 1;
// A grid sized w x h x d.
export const grid = Grid3;
// Recolour voxels that already exist: fn(x, y, z, material) returns a new material or undefined to keep it.
export function recolor(g, fn) {
  for (let z = 0; z < g.d; z++) for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
    const m = get(g, x, y, z);
    if (m) { const n = fn(x, y, z, m); if (n) set(g, x, y, z, n); }
  }
  return g;
}
// Frontmost (or topmost) filled voxel of the column at (a, b); -1 when the column is empty. axis 'z' looks along z for
// the largest z, '-z' for the smallest, 'y' for the largest y, 'x' / '-x' along x.
export function surf(g, a, b, axis = 'z') {
  const dir = axis[0] === '-' ? -1 : 1, ax = axis.replace('-', '');
  const n = ax === 'z' ? g.d : ax === 'y' ? g.h : g.w;
  for (let i = dir > 0 ? n - 1 : 0; i >= 0 && i < n; i -= dir) {
    const m = ax === 'z' ? get(g, a, b, i) : ax === 'y' ? get(g, a, i, b) : get(g, i, a, b);
    if (m) return i;
  }
  return -1;
}
// Paint the surface voxel (and depth - 1 behind it) of every column in a rectangle: sockets, runes, plates.
// axis 'z' (front): rect is x0..x1 by y0..y1. axis 'y' (top): rect is x0..x1 by z0..z1.
export function inlay(g, x0, y0, x1, y1, col, depth = 1, axis = 'z') {
  for (let b = y0; b < y1; b++) for (let a = x0; a < x1; a++) {
    const s = surf(g, a, b, axis);
    if (s < 0) continue;
    for (let d = 0; d < depth; d++) { const i = s - d; if (axis === 'z') set(g, a, b, i, col); else set(g, a, i, b, col); }
  }
  return g;
}
// A 1-voxel line (Bresenham) projected on the surface: cracks, seams, stripes. pts are [a, b] pairs like inlay's rect.
export function scar(g, pts, col, axis = 'z', thick = 1) {
  for (let i = 0; i + 1 < pts.length; i++) {
    let [x0, y0] = pts[i].map(Math.round); const [x1, y1] = pts[i + 1].map(Math.round);
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1; let e = dx + dy;
    for (;;) {
      for (let t = 0; t < thick; t++) { const s = surf(g, x0 + t, y0, axis); if (s >= 0) { if (axis === 'z') set(g, x0 + t, y0, s, col); else set(g, x0 + t, s, y0, col); } }
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * e; if (e2 >= dy) { e += dy; x0 += sx; } if (e2 <= dx) { e += dx; y0 += sy; }
    }
  }
  return g;
}
// Single voxels (details): list of [x, y, z, colour].
export const dots = (g, list) => { for (const [x, y, z, c] of list) set(g, x, y, z, c); return g; };

// ---- glow ----
export const glowCell = (id, colour) => '@' + id + colour;
// glowKit(THREE): take(part, grid, pivot) lifts glow markers out of a part's grid; set(parts, scale, levels) shows them
// (levels { id: brightness }, default 1; 0 hides). Brightness above 1 over-drives the colour for a flash.
export function glowKit(THREE) {
  const specs = [], made = [];
  return {
    take(part, g, pivot) {
      const by = {};
      for (let i = 0; i < g.v.length; i++) {
        const m = g.v[i];
        if (typeof m !== 'string' || m[0] !== '@') continue;
        const h = m.indexOf('#'), id = m.slice(1, h);
        (by[id] ||= Grid3(g.w, g.h, g.d)).v[i] = m.slice(h);
        g.v[i] = 0;
      }
      for (const [id, grid] of Object.entries(by)) specs.push({ part, id, grid, pivot });
    },
    set(parts, scale, levels = {}) {
      if (!made.length && specs.length) {
        for (const s of specs) {
          const mat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
          const mesh = new THREE.Mesh(toGeometry(THREE, s.grid, { scale, origin: s.pivot, outline: false, ao: false }), mat);
          parts[s.part].add(mesh);
          made.push({ id: s.id, mesh, mat });
        }
      }
      for (const m of made) { const l = levels[m.id] ?? levels['*'] ?? 1; m.mesh.visible = l > 0.02; m.mat.color.setScalar(Math.max(0, l)); }
    },
  };
}
// Hit flash: add white (or rgb 0..1) light to every lit part's material, 0 = none. Safe to call every frame.
const meshCache = new WeakMap();
export function flash(parts, amount, rgb = [1, 1, 1]) {
  let list = meshCache.get(parts);
  if (!list) { list = Object.values(parts).map((j) => j.children.find((c) => c.isMesh)).filter(Boolean); meshCache.set(parts, list); }
  for (const m of list) m.material.emissive?.setRGB(rgb[0] * amount, rgb[1] * amount, rgb[2] * amount);
}

// ---- parts ----
// part(w, h, d, pivot, build) -> { grid, pivot }: allocate a grid, let build(g) fill it, remember the pivot.
export function part(w, h, d, pivot, build) {
  const g = Grid3(w, h, d);
  build(g);
  return { grid: g, pivot };
}
