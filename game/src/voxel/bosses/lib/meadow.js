// Helpers for the Meadow route's voxel bosses (kraken, void, warden). OWNER: vox-boss-meadow. Pure (no DOM); three.js only
// through the objects the model builder hands to animate().
//
// - PAL: the meadow ramps (src/assets/palettes/meadow.js), the season's boss colours.
//   The voxel engine's own RAMPS is frozen and the model builder meshes with it, so ramp materials are baked to '#hex'
//   voxels here (see finish()); the mesher then shades each face by direction on top of that.
// - makeModel(): author a part hierarchy in ONE shared model space (voxel units, x = model's left, y up, ground at
//   y = 0, z = forward). Every part is a box of that space with a pivot in that space; `at` offsets are derived, so the
//   drawn pose is the rest pose and a boss is built the way you would sketch it, not joint by joint.
// - shapes (Taper, Tube, Sup, Torus, Ring), flowers and grass, deterministic scatter, and animation helpers.
import { Grid3, fill as gridFill, get, set, clone } from '../../engine.js';
import { softEll } from './shapes.js';
import { RAMPS as MEADOW } from '../../../assets/palettes/meadow.js';

export const PAL = MEADOW;
export const lerp = (a, b, t) => a + (b - a) * t;
export const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
export const smooth = (t) => { t = clamp(t); return t * t * (3 - 2 * t); };
export const easeOut = (t) => 1 - (1 - clamp(t)) ** 3;
// a pulse that rises to 1 at `peak` and falls back to 0 over a one-shot k in 0..1 (hit recoil, attack strike)
export const pulse = (k, peak = 0.3) => { k = clamp(k); return k < peak ? smooth(k / peak) : 1 - smooth((k - peak) / (1 - peak)); };
export function rng(seed) { let a = seed | 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// ---- shapes (continuous model-space voxel coordinates; use with part.fill) ----
// Cone-sphere between a and b, radius r0 at a and r1 at b: tentacles, limbs, blades.
export const Taper = ([ax, ay, az], [bx, by, bz], r0, r1 = r0) => (x, y, z) => {
  const dx = bx - ax, dy = by - ay, dz = bz - az, L = dx * dx + dy * dy + dz * dz || 1;
  const t = clamp(((x - ax) * dx + (y - ay) * dy + (z - az) * dz) / L), r = r0 + (r1 - r0) * t;
  return (x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2 + (z - az - t * dz) ** 2 <= r * r;
};
// Superellipsoid: n = 2 is an ellipsoid, 4 a pillowy block (stone), 8 almost a box.
export const Sup = (cx, cy, cz, rx, ry, rz, n = 4) => softEll(n - 2 + SQUARE_SUP)(cx, cy, cz, rx, ry, rz);
// Torus around an axis through (cx, cy, cz): ring radius R, tube radius r.
export const Torus = (axis, cx, cy, cz, R, r) => (x, y, z) => {
  const [a, b, c] = axis === 'z' ? [x - cx, y - cy, z - cz] : axis === 'y' ? [x - cx, z - cz, y - cy] : [y - cy, z - cz, x - cx];
  return (Math.hypot(a, b) - R) ** 2 + c * c <= r * r;
};
export const union = (...fs) => (x, y, z) => fs.some((f) => f(x, y, z));
export const both = (...fs) => (x, y, z) => fs.every((f) => f(x, y, z));
export const not = (f) => (x, y, z) => !f(x, y, z);
export const Box = (x0, y0, z0, x1, y1, z1) => (x, y, z) => x >= x0 && x < x1 && y >= y0 && y < y1 && z >= z0 && z < z1;
// Every ellipsoid and superellipsoid is drawn a little squarer than written (see shapes.js): flatter planes, fewer triangles.
export const SQUARE = 1;
const SQUARE_SUP = 1;
export const Ell = softEll(SQUARE);
export const Cyl = (axis, a, b, r, s0, s1) => (x, y, z) => {
  const [s, p, q] = axis === 'x' ? [x, y, z] : axis === 'y' ? [y, x, z] : [z, x, y];
  return s >= s0 && s < s1 && (p - a) ** 2 + (q - b) ** 2 <= r * r;
};
// A chain of tapered segments through points with radii r[i] at each point.
export function chain(points, radii) {
  const segs = [];
  for (let i = 0; i + 1 < points.length; i++) segs.push(Taper(points[i], points[i + 1], radii[i], radii[i + 1]));
  return union(...segs);
}

// ---- colour ----
const hexRgb = (h) => { const n = parseInt(h.slice(1, 7), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
export const mix = (a, b, t) => { const x = hexRgb(a), y = hexRgb(b); return '#' + [0, 1, 2].map((i) => Math.round(x[i] + (y[i] - x[i]) * t).toString(16).padStart(2, '0')).join(''); };
const LIGHT = (() => { const v = [-0.3, 0.8, 0.5], l = Math.hypot(...v); return v.map((c) => c / l); })();

// Colour bands from the surface normal: the engine now bakes ambient occlusion and face shading, so these bands are
// kept subtle (BAND scales every part's strength; 0 = flat base colours, which merge best in the greedy mesher).
export const BAND = 0;
// finish(grid, strength): bake ramp materials ('kr', 'hedge', ...) into '#hex' voxels. A voxel's shade comes from the
// smoothed surface normal (the local gradient of occupancy) against a light from the upper left front, so curved
// parts get the sprite's highlight / base / mid / shadow bands, not just the mesher's six flat shades. '#hex' voxels
// are left as they are. strength 0 = always the base colour.
export function finish(g, strength = 1) {
  const R = 3, out = g.v.slice(), W = g.w, H = g.h, D = g.d;
  const occ = (x, y, z) => (x >= 0 && y >= 0 && z >= 0 && x < W && y < H && z < D && g.v[(z * H + y) * W + x] ? 1 : 0);
  for (let z = 0; z < D; z++) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (z * H + y) * W + x, m = g.v[i];
    if (!m || (typeof m === 'string' && m[0] === '#')) continue;
    const ramp = PAL[m];
    if (!ramp) throw new Error(`meadow voxel: unknown material "${m}"`);
    let idx = 1;
    if (strength > 0 && !(occ(x + 1, y, z) && occ(x - 1, y, z) && occ(x, y + 1, z) && occ(x, y - 1, z) && occ(x, y, z + 1) && occ(x, y, z - 1))) {
      let nx = 0, ny = 0, nz = 0;
      for (let dz = -R; dz <= R; dz++) for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) if (occ(x + dx, y + dy, z + dz)) { nx -= dx; ny -= dy; nz -= dz; }
      const l = Math.hypot(nx, ny, nz);
      if (l > 3) {
        const d = (nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]) / l;
        const s = d > 0.72 ? 0 : d > 0.1 ? 1 : d > -0.4 ? 2 : 3;
        idx = Math.round(lerp(1, s, strength));
      }
    }
    out[i] = ramp[idx];
  }
  g.v = out;
  return g;
}

// ---- the model builder ----
// const m = makeModel(); const body = m.part('body', { box: [x0, y0, z0, x1, y1, z1], pivot: [x, y, z], parent });
// body.fill('kr', Ell(...)); body.paint([[x, y, z, '#hex']]);  ... return m.build(animate)
// Coordinates are model-space voxels. A part's box is the volume its grid covers (everything drawn must fit in it);
// the pivot (default: bottom centre of the box) is the joint; `parent` is another part's name (default: the model root).
export function makeModel() {
  const defs = {}, order = [];
  return {
    part(name, { box, pivot, parent, shade = 1 }) {
      const [x0, y0, z0] = [Math.floor(box[0]), Math.floor(box[1]), Math.floor(box[2])], [x1, y1, z1] = [Math.ceil(box[3]), Math.ceil(box[4]), Math.ceil(box[5])];
      const g = Grid3(x1 - x0, y1 - y0, z1 - z0), pv = pivot ?? [(x0 + x1) / 2, y0, (z0 + z1) / 2];
      const def = defs[name] = { name, g, o: [x0, y0, z0], pivot: pv, parent, shade };
      order.push(name);
      const P = {
        name, grid: g, origin: def.o,
        fill(mat, shape) { gridFill(g, mat, (x, y, z) => shape(x + x0, y + y0, z + z0)); return P; },
        carve(shape) { return P.fill(0, shape); },
        // fill, but only into voxels that are already solid (details on a surface: stripes, gems, cracks)
        stain(mat, shape) { gridFill(g, mat, (x, y, z) => get(g, Math.floor(x), Math.floor(y), Math.floor(z)) && shape(x + x0, y + y0, z + z0)); return P; },
        paint(list) { for (const [x, y, z, c] of list) set(g, Math.floor(x) - x0, Math.floor(y) - y0, Math.floor(z) - z0, c); return P; },
        // the highest z voxel that is solid at column (x, y), or null: put a detail on the front surface
        frontZ(x, y) { const ix = Math.floor(x) - x0, iy = Math.floor(y) - y0; for (let k = g.d - 1; k >= 0; k--) if (get(g, ix, iy, k)) return k + z0; return null; },
        face(x, y, c, depth = 0) { const z = P.frontZ(x, y); if (z !== null) P.put(x, y, z - depth, c); return P; },
        at(x, y, z) { return get(g, Math.floor(x) - x0, Math.floor(y) - y0, Math.floor(z) - z0); },
        put(x, y, z, c) { set(g, Math.floor(x) - x0, Math.floor(y) - y0, Math.floor(z) - z0, c); return P; },
        flower(x, y, z, petal, centre, r = 2.2) { flower(P, x, y, z, petal, centre, r); return P; },
        blade(x, y, z, h, lean = 0, hi = '#8ede5e', lo = '#58b43e') { blade(P, x, y, z, h, lean, hi, lo); return P; },
      };
      return P;
    },
    build(animate) {
      const parts = {};
      for (const name of order) {
        const d = defs[name], par = d.parent ? defs[d.parent] : null;
        const grid = finish(clone(d.g), d.shade * BAND);
        parts[name] = { grid, pivot: [d.pivot[0] - d.o[0], d.pivot[1] - d.o[1], d.pivot[2] - d.o[2]], at: par ? [d.pivot[0] - par.pivot[0], d.pivot[1] - par.pivot[1], d.pivot[2] - par.pivot[2]] : d.pivot.slice(), ...(par ? { parent: d.parent } : {}) };
      }
      return { parts, animate };
    },
  };
}

// Bounding box [x0, y0, z0, x1, y1, z1] around points, padded; y never goes below the ground.
export function boxOf(pts, pad = 2) {
  const lo = [0, 1, 2].map((i) => Math.min(...pts.map((p) => p[i])) - pad), hi = [0, 1, 2].map((i) => Math.max(...pts.map((p) => p[i])) + pad);
  return [lo[0], Math.max(0, lo[1]), lo[2], hi[0], hi[1], hi[2]];
}

// A round bloom: petals as a ball with a gold centre looking forward (+z) and a short stem down.
export function flower(P, x, y, z, petal, centre = '#ffd34d', r = 2.2) {
  P.fill(petal, Ell(x, y, z, r, r, r * 0.8));
  P.fill(centre, Ell(x, y, z + r * 0.55, r * 0.5, r * 0.5, r * 0.5));
  P.put(x, y + r + 0.5, z, mix(petal, '#ffffff', 0.5)); // a glint on the top petal
}
// A grass blade: stacked voxels from (x, y, z) up h voxels, leaning by `lean` voxels at the tip.
export function blade(P, x, y, z, h, lean = 0, hi = '#8ede5e', lo = '#58b43e') {
  for (let k = 0; k < h; k++) P.put(x + lean * (k / h) ** 2, y + k, z, k > h * 0.6 ? hi : lo);
}

// ---- animation helpers ----
// rigFor(parts, scale): set parts' offsets in voxel units (the builder gives positions in world units).
export function rigFor(parts, scale) {
  return {
    has: (n) => !!parts[n],
    rot(n, x = 0, y = 0, z = 0) { const p = parts[n]; if (p) { p.rotation.x += x; p.rotation.y += y; p.rotation.z += z; } },
    move(n, x = 0, y = 0, z = 0) { const p = parts[n]; if (p) { p.position.x += x * scale; p.position.y += y * scale; p.position.z += z * scale; } },
    scale(n, x = 1, y = x, z = x) { const p = parts[n]; if (p) p.scale.set(p.scale.x * x, p.scale.y * y, p.scale.z * z); },
    show(n, on) { const p = parts[n]; if (p) p.visible = on; },
    // tint a part's material towards white (a hit flash) or a colour; amount 0..1
    glow(n, amount, colour = 0xffffff) {
      const p = parts[n]; if (!p) return;
      p.traverse((o) => { if (o.material?.emissive) { o.material.emissive.setHex(colour); o.material.emissiveIntensity = amount; } });
    },
  };
}
export const flashAll = (parts, amount, colour = 0xffffff) => { for (const n of Object.keys(parts)) { const p = parts[n]; p.traverse((o) => { if (o.material?.emissive) { o.material.emissive.setHex(colour); o.material.emissiveIntensity = amount; } }); } };
