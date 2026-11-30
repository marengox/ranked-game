// Shared toolkit for the volcano season's voxel bosses (crown, dragon, phoenix). Not a boss: the registry only reads
// ./*.js in src/voxel/bosses, so this folder is never listed. Pure (no DOM, no three.js import): THREE objects only
// show up through the `parts` that buildModel (src/voxel/model.js) hands to animate().
// OWNER: vox-boss-volcano worker.
//
// What is in here
//   RAMPS / ramp(name, i)    the volcano ramps (src/assets/palettes/volcano.js), the season's boss colours. The voxel mesher only knows the base pixel ramps, so everything is painted as
//                            '#rrggbb' voxels: ramps are baked into hex here (shaded by surface normal, see Sculpt.fill).
//   Sculpt                   a voxel box addressed in MODEL coordinates (feet on y = 0, +x left, +z forward), so shapes
//                            are written once in model space and every part grid is just a window onto it.
//   Tube, Cone, Flame, Ring  extra shape tests (the engine has Ell / Box / Cyl / Cap / Ext)
//   rig()                    builds the Model: rig.add(name, sculpt, pivotInModelSpace, parent) works out `at` itself.
//   twins                    a part named 'x' and its beaten look 'x~' (same hierarchy, same pose, one is visible).
//   glow() / flash()         per-part emissive, so lava, gems and embers read as light sources in a dark cave.
//   clip maths               clamp01, ease, seg, osc, pulse.
import { Grid3, Ell, Box, Cyl, Cap, Ext } from '../../engine.js';
import { RAMPS as R2D } from '../../../assets/palettes/volcano.js';

export { Ell, Box, Cyl, Cap, Ext };
// 3D boolean combinators (the pixel engine's OR / AND / NOT only pass x and y on, which would drop z).
export const OR = (...f) => (x, y, z) => { for (const t of f) if (t(x, y, z)) return true; return false; };
export const AND = (...f) => (x, y, z) => { for (const t of f) if (!t(x, y, z)) return false; return true; };
export const NOT = (t) => (x, y, z) => !t(x, y, z);
export const RAMPS = R2D;
export const ramp = (name, i = 1) => R2D[name][i];

// ---------------------------------------------------------------------------------------------------- maths
export const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (t) => { t = clamp01(t); return t * t * (3 - 2 * t); };
export const easeOut = (t) => 1 - (1 - clamp01(t)) ** 3;
export const easeIn = (t) => clamp01(t) ** 3;
// seg(k, a, b): 0 before a, 1 after b, smooth between (a phase of a clip)
export const seg = (k, a, b) => smooth((k - a) / (b - a));
// pulse(k, a, b): 0 -> 1 -> 0 over [a, b] (an impulse)
export const pulse = (k, a, b) => Math.sin(Math.PI * clamp01((k - a) / (b - a)));
export const osc = (t, speed, phase = 0) => Math.sin(t * speed + phase);
export const hash3 = (x, y, z, s = 0) => {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 2147483647) ^ Math.imul(s | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
export const mix = (a, b, t) => {
  const x = parseInt(a.slice(1), 16), y = parseInt(b.slice(1), 16), c = (s) => Math.round(((x >> s) & 255) + (((y >> s) & 255) - ((x >> s) & 255)) * t);
  return '#' + ((1 << 24) | (c(16) << 16) | (c(8) << 8) | c(0)).toString(16).slice(1);
};

// ---------------------------------------------------------------------------------------------------- shapes
// Quantise a shape into tiers of `step` voxels along y (or x / z with axis): sides become tall flat strips that the
// greedy mesher merges, which is what keeps big round bodies (coils, skirts, necks) inside the triangle budget and gives
// them a stacked, hand-made look.
// axis: 'y' (default), 'x', 'z', or a combination like 'xz' (quantise round shapes in plan too, so their outline is made of 2-voxel blocks).
export const Q = (fn, step = 2, axis = 'y') => (x, y, z) => {
  const q = (v) => (Math.floor(v / step) + 0.5) * step;
  return fn(axis.includes('x') ? q(x) : x, axis.includes('y') ? q(y) : y, axis.includes('z') ? q(z) : z);
};
// Tapering tube through a polyline: pts [[x,y,z],...], radii (one number, or one per point).
export const Tube = (pts, rad) => {
  const r = Array.isArray(rad) ? rad : pts.map(() => rad);
  return (x, y, z) => {
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, ay, az] = pts[i], [bx, by, bz] = pts[i + 1], dx = bx - ax, dy = by - ay, dz = bz - az, L = dx * dx + dy * dy + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy + (z - az) * dz) / L)), rr = r[i] + (r[i + 1] - r[i]) * t;
      if ((x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2 + (z - az - t * dz) ** 2 <= rr * rr) return true;
    }
    return false;
  };
};
// Cone / frustum standing on y0 (radius r0) up to y1 (radius r1), axis through (cx, cz).
export const Cone = (cx, cz, y0, y1, r0, r1) => (x, y, z) => {
  if (y < y0 || y >= y1) return false;
  const r = r0 + (r1 - r0) * ((y - y0) / (y1 - y0));
  return (x - cx) ** 2 + (z - cz) ** 2 <= r * r;
};
// Square pyramid / frustum standing on y0 (half-width w0) up to y1 (half-width w1), centred on (cx, cz).
export const Pyr = (cx, cz, y0, y1, w0, w1) => (x, y, z) => {
  if (y < y0 || y >= y1) return false;
  const w = w0 + (w1 - w0) * ((y - y0) / (y1 - y0));
  return Math.abs(x - cx) <= w && Math.abs(z - cz) <= w;
};
// Elliptical ring (a crown band, a coil): between the outer ellipse (rx, rz) and the inner one scaled by `inner`.
export const Ring = (cx, cz, rx, rz, y0, y1, inner = 0.8) => (x, y, z) => {
  if (y < y0 || y >= y1) return false;
  const e = ((x - cx) / rx) ** 2 + ((z - cz) / rz) ** 2;
  return e <= 1 && e >= inner * inner;
};
// Torus lying flat (axis y): centre (cx, cy, cz), ring radius R (x and z scaled by sx/sz), tube radius r.
export const Torus = (cx, cy, cz, R, r, sx = 1, sz = 1, ry = r) => (x, y, z) => {
  const dx = (x - cx) / sx, dz = (z - cz) / sz, q = Math.hypot(dx, dz) - R;
  return (q / r) ** 2 + ((y - cy) / ry) ** 2 <= 1;
};
// Tongue of flame standing on yBase, tip at yTip, radius r at the base; sways with phase ph (like the 2D flameT).
export const Flame = (cx, cz, yBase, yTip, r, sway = 0, ph = 0, k = 0.45) => (x, y, z) => {
  if (y < yBase || y > yTip) return false;
  const t = (yTip - y) / (yTip - yBase), prof = Math.pow(Math.sin(Math.min(1, t * 1.15) * Math.PI / 2), 0.9), o = Math.sin(y * k + ph) * sway * (1 - t);
  return (x - cx - o) ** 2 + (z - cz) ** 2 <= (r * prof) ** 2;
};
// Leaf-shaped blade in the x-y plane (a feather): from (sx, sy) at angle ang (deg, 0 = +x, 90 = up), length len, half-width w,
// extruded over z in [z0, z1] and tapering a little towards z centre so it is not a flat card.
export const Blade = (sx, sy, ang, len, w, z0, z1) => {
  const a = ang * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a), zc = (z0 + z1) / 2, zh = (z1 - z0) / 2;
  return (x, y, z) => {
    const dx = x - sx, dy = y - sy, u = dx * ca + dy * sa, v = -dx * sa + dy * ca;
    if (u < 0 || u > len) return false;
    const t = u / len, hw = w * Math.sin(Math.min(1, t * 1.1 + 0.08) * Math.PI) ** 0.8 * (1 - 0.25 * t) + (t < 0.08 ? w * 0.4 : 0);
    return Math.abs(v) <= hw && Math.abs(z - zc) <= zh * (1 - 0.35 * Math.abs(v) / (hw + 1e-6)) + 0.01;
  };
};

// ---------------------------------------------------------------------------------------------------- sculpting
const LIGHT = (() => { const l = [-0.35, 0.8, 0.5], n = Math.hypot(...l); return l.map((v) => v / n); })();
const DIRS = [];
for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) if (dx || dy || dz) { const n = Math.hypot(dx, dy, dz); DIRS.push([dx, dy, dz, dx / n, dy / n, dz / n, n]); }

// Window onto model space: voxels from `min` (inclusive) to `max` (exclusive), integers. Shapes take model coords.
export class Sculpt {
  constructor(min, max) {
    this.min = min.map(Math.floor); const mx = max.map(Math.ceil);
    this.grid = Grid3(mx[0] - this.min[0], mx[1] - this.min[1], mx[2] - this.min[2]);
  }
  // fill(test, spec): spec is '#hex' (flat), a 5-colour ramp array (shaded by the surface normal), or (x, y, z) => '#hex' | null.
  //   Ramp arrays are painted FLAT with their base colour (index 1) by default: the engine now shades faces by direction
  //   and bakes ambient occlusion, and flat colours let its greedy mesher merge faces (fewer triangles, cleaner planes).
  //   opts: { shaded: true } restores the normal-based banding (light dir l, bias -1..1) for a few hero surfaces.
  fill(test, spec, opts = {}) {
    const g = this.grid, [ox, oy, oz] = this.min;
    const l = opts.l ?? LIGHT, bias = opts.bias ?? 0, step = opts.step ?? 1.5;
    for (let z = 0; z < g.d; z++) for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
      const X = x + ox + 0.5, Y = y + oy + 0.5, Z = z + oz + 0.5;
      if (!test(X, Y, Z)) continue;
      let c;
      if (typeof spec === 'string') c = spec;
      else if (typeof spec === 'function') c = spec(X, Y, Z);
      else if (!opts.shaded) c = opts.tone !== undefined ? spec[opts.tone] : mix(spec[1], spec[0], 0.3);   // a touch toward the highlight: AO and face shading darken it again
      else {
        let nx = 0, ny = 0, nz = 0;
        for (const d of DIRS) if (!test(X + d[0] * step, Y + d[1] * step, Z + d[2] * step)) { nx += d[3]; ny += d[4]; nz += d[5]; }
        const m = Math.hypot(nx, ny, nz);
        const dot = m < 0.5 ? 0.2 : (nx * l[0] + ny * l[1] + nz * l[2]) / m + bias;
        c = spec[dot > 0.62 ? 0 : dot > 0.12 ? 1 : dot > -0.4 ? 2 : 3];
      }
      if (c) g.v[(z * g.h + y) * g.w + x] = c;
    }
    return this;
  }
  // Colour only voxels that exist (cracks, stripes, speckles): spec as in fill, test chooses where.
  tint(test, spec) {
    const g = this.grid, [ox, oy, oz] = this.min;
    for (let z = 0; z < g.d; z++) for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
      const i = (z * g.h + y) * g.w + x;
      if (!g.v[i]) continue;
      const X = x + ox + 0.5, Y = y + oy + 0.5, Z = z + oz + 0.5;
      if (!test(X, Y, Z)) continue;
      const c = typeof spec === 'function' ? spec(X, Y, Z, g.v[i]) : spec;
      if (c) g.v[i] = c;
    }
    return this;
  }
  erase(test) { return this.fill(test, 0); }
  // Single voxel by model coords (integers).
  dot(x, y, z, c) {
    const g = this.grid, X = Math.floor(x) - this.min[0], Y = Math.floor(y) - this.min[1], Z = Math.floor(z) - this.min[2];
    if (X >= 0 && Y >= 0 && Z >= 0 && X < g.w && Y < g.h && Z < g.d) g.v[(Z * g.h + Y) * g.w + X] = c;
    return this;
  }
  // Colour existing voxels within r of a polyline (a crack running through the surface).
  stroke(pts, c, r = 0.75) {
    const near = Tube(pts, r);
    return this.tint(near, c);
  }
  at(x, y, z) {
    const g = this.grid, X = Math.floor(x) - this.min[0], Y = Math.floor(y) - this.min[1], Z = Math.floor(z) - this.min[2];
    return X >= 0 && Y >= 0 && Z >= 0 && X < g.w && Y < g.h && Z < g.d ? g.v[(Z * g.h + Y) * g.w + X] : 0;
  }
  // A copy mirrored across x = 0 of MODEL space (left <-> right), for symmetric parts built on one side.
  mirrored() {
    const out = new Sculpt([-(this.min[0] + this.grid.w), this.min[1], this.min[2]], [-this.min[0], this.min[1] + this.grid.h, this.min[2] + this.grid.d]);
    const g = this.grid, o = out.grid;
    for (let z = 0; z < g.d; z++) for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) o.v[(z * g.h + y) * g.w + (g.w - 1 - x)] = g.v[(z * g.h + y) * g.w + x];
    return out;
  }
  count() { return this.grid.v.reduce((n, v) => n + (v ? 1 : 0), 0); }
}
export const sculpt = (min, max) => new Sculpt(min, max);

// ---------------------------------------------------------------------------------------------------- rig
// rig().add(name, sculpt, pivot, parent?, { glow }) ; pivot = the joint, in MODEL space at rest. `at` is derived.
export function rig() {
  const parts = {}, world = {};
  const api = {
    parts,
    add(name, sc, pivot, parent = null) {
      if (!sc.count()) throw new Error(`boss part "${name}" is empty`);
      world[name] = pivot;
      const pw = parent ? world[parent] : [0, 0, 0];
      parts[name] = {
        grid: sc.grid, pivot: [pivot[0] - sc.min[0], pivot[1] - sc.min[1], pivot[2] - sc.min[2]],
        at: [pivot[0] - pw[0], pivot[1] - pw[1], pivot[2] - pw[2]], ...(parent ? { parent } : {}),
      };
      return api;
    },
    has: (n) => n in parts,
    model(animate) { return { parts, animate }; },
  };
  return api;
}
// Add every part of `src` (a rig's parts) to `dst` under a suffix, parents renamed too: the beaten twin ('x~' of 'x').
export const TWIN = '~';
export function addTwins(dst, src) {
  for (const [n, p] of Object.entries(src.parts)) dst.parts[n + TWIN] = { ...p, ...(p.parent ? { parent: p.parent + TWIN } : {}) };
}

// ---------------------------------------------------------------------------------------------------- posing
// Emissive colours are linear (like the engine's vertex colours once it converts sRGB hex to linear).
const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const hexRgb = (h) => { const n = parseInt(h.slice(1, 7), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => lin(v / 255)); };
const meshOf = (j) => j?.children?.find((c) => c.material);
// glow(parts, name, '#hex', amount): the part's own light (emissive), 0 = none. Vertex colours stay as they are.
export function glow(parts, name, hex, amount) {
  const mat = meshOf(parts[name])?.material;
  if (!mat?.emissive) return;
  const [r, g, b] = hexRgb(hex);
  mat.emissive.setRGB(r * amount, g * amount, b * amount);
}
// flash(parts, amount): a white-hot hit flash over every part (adds to the part's own glow).
export function flash(parts, amount) {
  for (const n of Object.keys(parts)) {
    const mat = meshOf(parts[n])?.material;
    if (!mat?.emissive) continue;
    const base = parts[n].userData.glow ?? [0, 0, 0];
    mat.emissive.setRGB(Math.min(1, base[0] + amount), Math.min(1, base[1] + amount * 0.9), Math.min(1, base[2] + amount * 0.8));
  }
}
// Like glow, but remembers the base so flash() can add to it.
export function light(parts, name, hex, amount) {
  const j = parts[name];
  if (!j) return;
  const [r, g, b] = hexRgb(hex);
  j.userData.glow = [r * amount, g * amount, b * amount];
  glow(parts, name, hex, amount);
}
// Make the live part `n` and its beaten twin `n~` share one pose, and show one of them (d = how beaten, 0..1).
export function syncTwins(parts, d) {
  const shown = d >= 0.5;
  for (const n of Object.keys(parts)) {
    if (!n.endsWith(TWIN)) continue;
    const live = parts[n.slice(0, -1)], twin = parts[n];
    if (live) {
      twin.position.copy(live.position); twin.rotation.copy(live.rotation); twin.scale.copy(live.scale);
      live.visible = !shown;
    }
    twin.visible = shown;
  }
}
// poser(parts, scale) -> set(name, { p: [x, y, z] in VOXELS added to the rest position, r: [rx, ry, rz] rotation (radians,
// order XYZ: z first, then y, then x), s: [sx, sy, sz] or one number }). Missing parts are ignored (twins, optional bits).
export function poser(parts, scale) {
  return (name, { p, r, s, hide } = {}) => {
    const j = parts[name];
    if (!j) return;
    if (p) { j.position.x += (p[0] ?? 0) * scale; j.position.y += (p[1] ?? 0) * scale; j.position.z += (p[2] ?? 0) * scale; }
    if (r) j.rotation.set(r[0] ?? 0, r[1] ?? 0, r[2] ?? 0);
    if (s !== undefined) { if (typeof s === 'number') j.scale.set(s, s, s); else j.scale.set(s[0] ?? 1, s[1] ?? 1, s[2] ?? 1); }
    if (hide !== undefined) j.visible = !hide;
  };
}
