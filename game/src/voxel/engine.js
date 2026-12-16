// Voxel engine: build models from shapes on a 3D grid, colour them with the pixel engine's material ramps, and
// turn them into three.js geometry. The 3D twin of src/pixel/engine.js. Everything except toGeometry/toMesh/outline is pure.
// OWNER: vox-engine worker. The exported API of the foundation is unchanged; additions are listed below.
//
// A grid is { w, h, d, v }: v[(z * h + y) * w + x] is 0 (empty), a material key from the ramps (e.g. 'skin'),
// or a '#rrggbb' colour. Axes: +x = the model's left (viewer's right when it faces you), +y = up, +z = forward
// (the way the model faces). Voxel (x, y, z) occupies the unit cube [x, x+1) x [y, y+1) x [z, z+1).
//
// Meshing (meshData / toGeometry / toMesh), options (all optional; DEFAULTS below):
//   scale, origin, ramps   as before (origin = the voxel point that maps to (0, 0, 0): a part's pivot)
//   greedy (true)          merge coplanar neighbouring faces of the same colour and the same ambient occlusion into one quad
//   ao (true)              per-vertex ambient occlusion baked into the vertex colours (aoStrength scales it, default 1)
//   shade (1)              how strongly the face direction tints the colour (0 = flat base colour, 1 = full ramp)
//   linear (true)          vertex colours are converted sRGB -> linear, so the palette shows as authored under three's
//                          colour management (the foundation wrote sRGB values straight into linear space: washed out)
//   outline (true)         toMesh / toGeometry: an inverted-hull outline (a small second geometry, a child mesh for toMesh; see
//                          outline()); false, or { color, width, minPx, push }
//   eps (0.02)             quads grow by this many voxels in their plane, so greedy T-junctions leave no pin-hole cracks
// Output: { positions, normals, colors, indices, outline } (plain arrays; toGeometry uploads typed arrays instead).
// `outline` holds, per vertex, the direction (-1, 0 or 1 per axis) that pushes it out by exactly one unit along every face
// that touches it: position + outline * w is the model grown by w, which is what the outline hull is built from.
//
// Additions: 3D AND / OR / NOT (replacing the re-exported 2D ones), DEFAULTS, hexRamp(hex) (the pseudo ramp a '#hex' voxel shades with), outline(THREE, mesh, opts), meshStats.
// Dev switch: ?vox=naive,noao,nooutline,srgb,shade=0.5 on any page overrides DEFAULTS (to compare before/after in screenshots).
// Performance: meshing reuses module-level scratch buffers (a 24x22x22 grid takes well under 1 ms); nothing allocates per frame.
import { RAMPS, P } from '../pixel/engine.js';
export { RAMPS };
// Shape combinators for 3D: they forward every argument (the pixel engine's AND / OR / NOT only pass x and y, which drops z).
export const AND = (...f) => (...p) => f.every((t) => t(...p));
export const OR = (...f) => (...p) => f.some((t) => t(...p));
export const NOT = (f) => (...p) => !f(...p);

export const Grid3 = (w, h, d) => ({ w, h, d, v: new Array(w * h * d).fill(0) });
const idx = (g, x, y, z) => (z * g.h + y) * g.w + x;
const inside = (g, x, y, z) => x >= 0 && y >= 0 && z >= 0 && x < g.w && y < g.h && z < g.d;
export const get = (g, x, y, z) => (inside(g, x, y, z) ? g.v[idx(g, x, y, z)] : 0);
export const set = (g, x, y, z, m) => { if (inside(g, x, y, z)) g.v[idx(g, x, y, z)] = m; };
// fill(grid, material, test): every voxel whose centre passes test(x, y, z) gets the material (0 erases).
export function fill(g, mat, test) {
  for (let z = 0; z < g.d; z++) for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++)
    if (test(x + 0.5, y + 0.5, z + 0.5)) g.v[idx(g, x, y, z)] = mat;
  return g;
}
// paint(grid, [[x, y, z, colour], ...]): single-voxel details (eyes, studs, glints), like bake() overrides in 2D.
export const paint = (g, list) => { for (const [x, y, z, c] of list) set(g, x, y, z, c); return g; };

// Shape tests (combine with AND / OR / NOT). Coordinates are continuous voxel units.
export const Ell = (cx, cy, cz, rx, ry, rz) => (x, y, z) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 + ((z - cz) / rz) ** 2 <= 1;
export const Box = (x0, y0, z0, x1, y1, z1) => (x, y, z) => x >= x0 && x < x1 && y >= y0 && y < y1 && z >= z0 && z < z1;
// Cylinder along an axis ('x' | 'y' | 'z') through (a, b) in the other two axes, radius r, from s0 to s1 along the axis.
export const Cyl = (axis, a, b, r, s0, s1) => (x, y, z) => {
  const [s, p, q] = axis === 'x' ? [x, y, z] : axis === 'y' ? [y, x, z] : [z, x, y];
  return s >= s0 && s < s1 && (p - a) ** 2 + (q - b) ** 2 <= r * r;
};
// Capsule between two points with radius r (limbs, handles, tentacles).
export const Cap = ([ax, ay, az], [bx, by, bz], r) => (x, y, z) => {
  const dx = bx - ax, dy = by - ay, dz = bz - az, L = dx * dx + dy * dy + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy + (z - az) * dz) / L));
  return (x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2 + (z - az - t * dz) ** 2 <= r * r;
};
// Extrude a 2D polygon (pixel engine P, in the x-y plane) between z0 and z1; or in another plane with axis.
export const Ext = (pts, s0, s1, axis = 'z') => {
  const inPoly = P(pts);
  return (x, y, z) => (axis === 'z' ? z >= s0 && z < s1 && inPoly(x, y) : axis === 'x' ? x >= s0 && x < s1 && inPoly(z, y) : y >= s0 && y < s1 && inPoly(x, z));
};

// Copy src into dst at an offset; empty source voxels leave dst alone (later layers win).
export function merge(dst, src, dx = 0, dy = 0, dz = 0) {
  for (let z = 0; z < src.d; z++) for (let y = 0; y < src.h; y++) for (let x = 0; x < src.w; x++) {
    const m = src.v[idx(src, x, y, z)];
    if (m) set(dst, x + dx, y + dy, z + dz, m);
  }
  return dst;
}
export const clone = (g) => ({ w: g.w, h: g.h, d: g.d, v: g.v.slice() });
// Mirror across the x axis (left <-> right), e.g. to build the left arm from the right one.
export function mirrorX(g) {
  const out = Grid3(g.w, g.h, g.d);
  for (let z = 0; z < g.d; z++) for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) out.v[idx(out, g.w - 1 - x, y, z)] = g.v[idx(g, x, y, z)];
  return out;
}
export const count = (g) => g.v.reduce((n, m) => n + (m ? 1 : 0), 0);


// ---- colour ----
// Face shading by normal, in the order +y, -y, +z, -z, +x, -x. Each face reads one entry of the material's ramp
// [highlight, base, mid, shadow, outline]: top = highlight, front = base, sides = mid, bottom = shadow. The light is the
// sprites' (top left), so +x (the viewer's right when the model faces the viewer) is the shaded side. The environments'
// Lambert lights add to this, so the baked difference is deliberately mild (see shade).
const FACE_RAMP = [0, 3, 1, 2, 2, 1];
const FACE_N = [[0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1], [1, 0, 0], [-1, 0, 0]];
// Face index for (axis, sign): x -> 4 / 5, y -> 0 / 1, z -> 2 / 3.
const FACE_OF = [[4, 5], [0, 1], [2, 3]];
// Ambient occlusion: how much a vertex with 0..3 occluders is darkened (multiplied, in linear light).
const AO_LEVEL = [0, 0.22, 0.4, 0.56];

export const DEFAULTS = { greedy: true, ao: true, aoStrength: 1, shade: 1, linear: true, outline: true, eps: 0.02 };
const OUTLINE_DEFAULTS = { color: 0x0a0710, width: 0.4, minPx: 1, push: 2.5 }; // width and push in voxels (see outline())
// Dev switch, so before/after shots need no code change: ?vox=naive,noao,nooutline,srgb,shade=0.5
if (typeof location !== 'undefined' && location.search) {
  const v = new URLSearchParams(location.search).get('vox');
  for (const tok of v ? v.split(',') : []) {
    if (tok === 'naive') DEFAULTS.greedy = false;
    else if (tok === 'noao') DEFAULTS.ao = false;
    else if (tok === 'nooutline') DEFAULTS.outline = false;
    else if (tok === 'srgb') DEFAULTS.linear = false;
    else if (tok.startsWith('shade=')) DEFAULTS.shade = Number(tok.slice(6));
    else if (tok.startsWith('ao=')) DEFAULTS.aoStrength = Number(tok.slice(3));
    else if (tok.startsWith('ow=')) OUTLINE_DEFAULTS.width = Number(tok.slice(3));
    else if (tok.startsWith('opx=')) OUTLINE_DEFAULTS.minPx = Number(tok.slice(4));
    else if (tok.startsWith('push=')) OUTLINE_DEFAULTS.push = Number(tok.slice(5));
    else if (tok.startsWith('eps=')) DEFAULTS.eps = Number(tok.slice(4));
  }
}

const hex2 = (n) => (n < 0 ? 0 : n > 255 ? 255 : Math.round(n)).toString(16).padStart(2, '0');
function hexRgb(h) { const n = parseInt(h.slice(1, 7), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
// hexRamp('#rrggbb') -> [highlight, base, mid, shadow, outline] like a RAMPS entry, so a '#hex' voxel shades the
// way a ramp voxel does (same direction mapping, same warm highlight and cool shadow). The affine maps were fitted
// to the existing ramps (test: a hex voxel of a ramp's base stays near that ramp).
const HEX_HI = [0.647, 105, 109, 107], HEX_MID = [0.957, -22.5, -23.8, -21.4], HEX_SH = [0.795, -32.6, -34.6, -28.2];
const hexCache = new Map();
export function hexRamp(hex) {
  let r = hexCache.get(hex);
  if (r) return r;
  const c = hexRgb(hex), map = (k) => '#' + [0, 1, 2].map((i) => hex2(c[i] * k[0] + k[i + 1])).join('');
  r = [map(HEX_HI), '#' + c.map(hex2).join(''), map(HEX_MID), map(HEX_SH), '#' + c.map((x) => hex2(x * 0.18)).join('')];
  if (hexCache.size > 4096) hexCache.clear();
  hexCache.set(hex, r);
  return r;
}
const isHex = (m) => typeof m === 'string' && m[0] === '#';
const rampOf = (m, ramps) => {
  if (isHex(m)) return hexRamp(m);
  const r = ramps[m];
  if (!r) throw new Error('voxel: unknown material "' + m + '"');
  return r;
};
const clamp255 = (x) => (x < 0 ? 0 : x > 255 ? 255 : Math.round(x));
// The six face colours of a material as packed 0xrrggbb integers (sRGB), written to out[at..at+5].
function faceColours(m, ramps, shade, out, at) {
  const r = rampOf(m, ramps), base = hexRgb(r[1]);
  for (let f = 0; f < 6; f++) {
    const c = hexRgb(r[FACE_RAMP[f]]);
    out[at + f] = (clamp255(base[0] + (c[0] - base[0]) * shade) << 16) | (clamp255(base[1] + (c[1] - base[1]) * shade) << 8) | clamp255(base[2] + (c[2] - base[2]) * shade);
  }
}
const SRGB = new Float32Array(256), SAME = new Float32Array(256);
for (let i = 0; i < 256; i++) { const c = i / 255; SRGB[i] = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; SAME[i] = c; }

// ---- scratch buffers (module level, grown on demand; meshing is synchronous so sharing is safe) ----
let sIds = new Int32Array(1 << 14), sMask = new Float64Array(1 << 10), sLat = new Uint8Array(1 << 12);
let cap = 1 << 12, sPos = new Float32Array(cap * 3), sNor = new Float32Array(cap * 3), sCol = new Float32Array(cap * 3), sIdx = new Uint32Array(cap * 1.5);
const bigger = (a, n, T) => { if (a.length >= n) return a; const b = new T(Math.max(n, a.length * 2)); b.set(a); return b; };
function ensureVerts(nv) {
  if (nv <= cap) return;
  cap = Math.max(nv, cap * 2);
  sPos = bigger(sPos, cap * 3, Float32Array); sNor = bigger(sNor, cap * 3, Float32Array); sCol = bigger(sCol, cap * 3, Float32Array); sIdx = bigger(sIdx, cap * 1.5, Uint32Array);
}
const lastStats = { quads: 0, triangles: 0, voxels: 0 };
// meshStats() -> { quads, triangles, voxels } of the most recent meshing call (for the viewer and tests).
export const meshStats = () => ({ ...lastStats });

// Core mesher -> typed arrays (fresh copies, exact size) plus nv / ni counts.
function build(g, opts) {
  const o = { ...DEFAULTS, scale: 1 / 32, origin: [0, 0, 0], ramps: RAMPS, ...opts };
  const { w, h, d } = g, n = [w, h, d], ramps = o.ramps, greedy = o.greedy, hull = !!o.hull, eps = hull ? 0 : o.eps, useAo = o.ao && !hull, k = o.aoStrength;
  const sy = w + 2, sz = sy * (h + 2), total = sz * (d + 2), st = [1, sy, sz];
  if (sIds.length < total) sIds = new Int32Array(total * 2);
  const ids = sIds; ids.fill(0, 0, total);
  // materials -> small integer ids, with their six packed face colours
  const matId = new Map(), fcol = [];
  let last = 0, lastId = 0, voxels = 0;
  for (let z = 0, i = 0; z < d; z++) for (let y = 0; y < h; y++) {
    const row = (z + 1) * sz + (y + 1) * sy + 1;
    for (let x = 0; x < w; x++, i++) {
      const m = g.v[i];
      if (!m) continue;
      if (m !== last) {
        let id = matId.get(m);
        if (id === undefined) { id = matId.size + 1; matId.set(m, id); faceColours(m, ramps, o.shade, fcol, id * 6); }
        last = m; lastId = id;
      }
      ids[row + x] = lastId; voxels++;
    }
  }
  const lw = w + 1, lh = (w + 1) * (h + 1), lsz = lh * (d + 1);
  if (sLat.length < lsz) sLat = new Uint8Array(lsz * 2);
  const lat = sLat; lat.fill(0, 0, lsz);
  const lst = [1, lw, lh];
  const lut = o.linear ? SRGB : SAME;
  const aoF = [1, 1 - AO_LEVEL[1] * k, 1 - AO_LEVEL[2] * k, 1 - AO_LEVEL[3] * k];
  const base0 = 1 + sy + sz, cu = [0, 0, 0, 0], cv = [0, 0, 0, 0], ao4 = [0, 0, 0, 0], pos = [0, 0, 0];
  let nv = 0, ni = 0;
  for (let a = 0; a < 3; a++) {
    const u = (a + 1) % 3, v = (a + 2) % 3, nu = n[u], nvv = n[v], sa = st[a], su = st[u], sv = st[v], la = lst[a], lu = lst[u], lv = lst[v];
    if (sMask.length < nu * nvv) sMask = new Float64Array(nu * nvv * 2);
    const mask = sMask;
    for (let sgn = 1; sgn >= -1; sgn -= 2) {
      const f = FACE_OF[a][sgn > 0 ? 0 : 1], nrm = FACE_N[f], bit = 1 << (2 * a + (sgn > 0 ? 0 : 1)), plane = sgn > 0 ? 1 : 0;
      for (let c = 0; c < n[a]; c++) {
        // mask of this slice: key + 1 per exposed face (key = colour * 256 + ao), 0 = none
        let any = false;
        for (let j = 0; j < nvv; j++) for (let i = 0; i < nu; i++) {
          const p = base0 + c * sa + i * su + j * sv, id = ids[p];
          mask[j * nu + i] = 0;
          if (!id) continue;
          const q = p + sgn * sa;
          if (ids[q]) continue;
          let ao = 0;
          if (useAo) {
            const l = ids[q - su] !== 0, r = ids[q + su] !== 0, b = ids[q - sv] !== 0, t = ids[q + sv] !== 0;
            const o0 = (l && b) ? 3 : l + b + (ids[q - su - sv] !== 0), o1 = (r && b) ? 3 : r + b + (ids[q + su - sv] !== 0);
            const o2 = (r && t) ? 3 : r + t + (ids[q + su + sv] !== 0), o3 = (l && t) ? 3 : l + t + (ids[q - su + sv] !== 0);
            ao = o0 | (o1 << 2) | (o2 << 4) | (o3 << 6);
          }
          mask[j * nu + i] = hull ? 1 : (fcol[id * 6 + f] * 256 + ao) + 1;
          any = true;
          // lattice points of this unit face: remember which way faces touch them (for the outline direction)
          const lp = (c + plane) * la + i * lu + j * lv;
          lat[lp] |= bit; lat[lp + lu] |= bit; lat[lp + lv] |= bit; lat[lp + lu + lv] |= bit;
        }
        if (!any) continue;
        for (let j = 0; j < nvv; j++) for (let i = 0; i < nu; i++) {
          const m = mask[j * nu + i];
          if (!m) continue;
          const key = m - 1, ao = key & 255, rgb = Math.floor(key / 256);
          const o0 = ao & 3, o1 = (ao >> 2) & 3, o2 = (ao >> 4) & 3, o3 = (ao >> 6) & 3;
          let qw = 1, qh = 1;
          if (greedy) {
            // merge only along a direction the ambient occlusion is constant in, so the result equals the unmerged faces
            if (o0 === o1 && o3 === o2) while (i + qw < nu && mask[j * nu + i + qw] === m) qw++;
            if (o0 === o3 && o1 === o2) {
              rows: while (j + qh < nvv) {
                for (let x = 0; x < qw; x++) if (mask[(j + qh) * nu + i + x] !== m) break rows;
                qh++;
              }
            }
          }
          for (let y = 0; y < qh; y++) for (let x = 0; x < qw; x++) mask[(j + y) * nu + i + x] = 0;
          // emit the quad: corners (u, v) = (0,0) (1,0) (1,1) (0,1), counter-clockwise seen from outside for sgn > 0
          ensureVerts(nv + 4);
          const rr = lut[(rgb >> 16) & 255], gg = lut[(rgb >> 8) & 255], bb = lut[rgb & 255];
          cu[0] = i; cu[1] = i + qw; cu[2] = i + qw; cu[3] = i; cv[0] = j; cv[1] = j; cv[2] = j + qh; cv[3] = j + qh;
          ao4[0] = o0; ao4[1] = o1; ao4[2] = o2; ao4[3] = o3;
          if (hull) { // the outline hull only needs positions: one merged quad per flat region, whatever its colour
            for (let q = 0; q < 4; q++) { const kq = sgn > 0 ? q : (4 - q) & 3, at = (nv + q) * 3; pos[a] = c + plane; pos[u] = kq === 1 || kq === 2 ? i + qw : i; pos[v] = kq >= 2 ? j + qh : j; sPos[at] = pos[0]; sPos[at + 1] = pos[1]; sPos[at + 2] = pos[2]; }
          } else for (let q = 0; q < 4; q++) {
            const kq = sgn > 0 ? q : (4 - q) & 3, at = (nv + q) * 3, fa = aoF[ao4[kq]];
            pos[a] = c + plane; pos[u] = cu[kq] + (kq === 1 || kq === 2 ? eps : -eps); pos[v] = cv[kq] + (kq >= 2 ? eps : -eps);
            sPos[at] = pos[0]; sPos[at + 1] = pos[1]; sPos[at + 2] = pos[2];
            sNor[at] = nrm[0]; sNor[at + 1] = nrm[1]; sNor[at + 2] = nrm[2];
            sCol[at] = rr * fa; sCol[at + 1] = gg * fa; sCol[at + 2] = bb * fa;
          }
          // split along the diagonal that joins the brighter pair of corners (no AO artefacts on corners)
          if (o0 + o2 <= o1 + o3) { sIdx[ni++] = nv; sIdx[ni++] = nv + 1; sIdx[ni++] = nv + 2; sIdx[ni++] = nv; sIdx[ni++] = nv + 2; sIdx[ni++] = nv + 3; }
          else { sIdx[ni++] = nv + 1; sIdx[ni++] = nv + 2; sIdx[ni++] = nv + 3; sIdx[ni++] = nv + 1; sIdx[ni++] = nv + 3; sIdx[ni++] = nv; }
          nv += 4;
        }
      }
    }
  }
  // lattice -> world, and the outline direction of every vertex
  const positions = new Float32Array(nv * 3), outline = new Float32Array(nv * 3), sc = o.scale, ox = o.origin[0], oy = o.origin[1], oz = o.origin[2];
  for (let i = 0; i < nv; i++) {
    const at = i * 3, x = sPos[at], y = sPos[at + 1], z = sPos[at + 2], fl = lat[Math.round(x) + Math.round(y) * lw + Math.round(z) * lh];
    for (let a = 0; a < 3; a++) { const pl = (fl >> (2 * a)) & 1, mi = (fl >> (2 * a + 1)) & 1; outline[at + a] = pl && !mi ? 1 : mi && !pl ? -1 : 0; }
    positions[at] = (x - ox) * sc; positions[at + 1] = (y - oy) * sc; positions[at + 2] = (z - oz) * sc;
  }
  if (!hull) { lastStats.quads = nv / 4; lastStats.triangles = ni / 3; lastStats.voxels = voxels; }
  if (hull) return { nv, ni, positions, outline, indices: sIdx.slice(0, ni) };
  return { nv, ni, positions, outline, normals: sNor.slice(0, nv * 3), colors: sCol.slice(0, nv * 3), indices: sIdx.slice(0, ni) };
}
// meshData(grid, opts) -> { positions, normals, colors, indices, outline } (plain arrays; pure).
export function meshData(g, opts = {}) {
  const m = build(g, opts);
  return { positions: Array.from(m.positions), normals: Array.from(m.normals), colors: Array.from(m.colors), indices: Array.from(m.indices), outline: Array.from(m.outline) };
}
const indexOf = (m) => new (m.nv < 65536 ? Uint16Array : Uint32Array)(m.indices);
// Flat typed arrays are also the handoff to the renderer from a meshing worker.
// Both paths use the same greedy faces, AO, index width and separate silhouette.
export function geometryBuffers(g, opts = {}) {
  const m = build(g, opts);
  const data = {
    positions: m.positions, normals: m.normals, colors: m.colors, indices: indexOf(m), scale: opts.scale ?? 1 / 32,
  };
  if (opts.outline ?? DEFAULTS.outline) {
    const hull = build(g, { ...opts, hull: true });
    data.hullPositions = hull.positions;
    data.hullOutline = hull.outline;
    data.hullIndices = indexOf(hull);
  }
  return data;
}

function geometryFromBuffers(THREE, data) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(data.positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(data.normals, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(data.colors, 3));
  geo.setIndex(new THREE.BufferAttribute(data.indices, 1));
  geo.userData.voxelScale = data.scale;
  geo.computeBoundingSphere();
  if (data.hullPositions) {
    const hg = new THREE.BufferGeometry();
    hg.setAttribute('position', new THREE.BufferAttribute(data.hullPositions, 3));
    hg.setAttribute('outline', new THREE.BufferAttribute(data.hullOutline, 3));
    hg.setIndex(new THREE.BufferAttribute(data.hullIndices, 1));
    hg.computeBoundingSphere();
    geo.userData.hullGeometry = hg;
  }
  return geo;
}

export function toGeometry(THREE, g, opts = {}) {
  return geometryFromBuffers(THREE, geometryBuffers(g, opts));
}

// outline(THREE, mesh, { color, width, minPx, push, world }) -> the hull mesh (also mesh.userData.hull). An inverted hull: the
// same geometry grown outwards by width (in voxels of the geometry's scale, or world units with world: true; default 0.45
// of a voxel) and drawn back faces only in a flat dark colour, so the model gets a thin dark rim wherever its silhouette
// (or a limb in front of the body) shows. The growth is per vertex along the geometry's 'outline' attribute, so edges
// stay closed. minPx keeps the rim at least that many screen pixels wide at any distance (it reads the drawing buffer
// height in onBeforeRender, allocation-free; default 1). push (default 2.5 voxels) moves the hull back along the view ray, so
// it is hidden behind the model's own steps and shows only at silhouettes and where a part sits more than that in front of another. The mesh should sit at its natural scale. The hull geometry (geometry.userData.hullGeometry) is separate and much smaller than the visible one; mesh.geometry.dispose() does not free it, dispose() the hull mesh's geometry too (buildModel's traverse does).
let _size = null; // a THREE.Vector2, created with the first outline
export function outline(THREE, mesh, opts = {}) {
  const geo = mesh.geometry, hullGeo = geo.userData.hullGeometry;
  if (!hullGeo) throw new Error('outline: the geometry has no hull (build the mesh with toGeometry / toMesh without outline: false)');
  const { color, width, minPx, push } = { ...OUTLINE_DEFAULTS, ...opts };
  _size ??= new THREE.Vector2();
  const uniforms = { uWidth: { value: opts.world ? width : width * (geo.userData.voxelScale ?? 1 / 32) }, uMinPx: { value: minPx }, uViewH: { value: 900 }, uPush: { value: push * (geo.userData.voxelScale ?? 1 / 32) } };
  const mat = new THREE.MeshBasicMaterial({ color, side: THREE.BackSide, fog: false });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 outline;\nuniform float uWidth;\nuniform float uMinPx;\nuniform float uViewH;\nuniform float uPush;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n'
        + 'float vw = uWidth;\n'
        + 'if (uMinPx > 0.0) { float depth = -(modelViewMatrix * vec4(transformed, 1.0)).z; vw = max(vw, uMinPx * 2.0 * depth / (projectionMatrix[1][1] * uViewH)); }\n'
        + 'transformed += outline * vw;')
      // push the hull back along the view ray (same screen position, deeper): it then never pokes through the model's own steps
      .replace('#include <project_vertex>', 'vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0);\n'
        + 'mvPosition.xyz += normalize(mvPosition.xyz) * uPush;\n'
        + 'gl_Position = projectionMatrix * mvPosition;');
  };
  mat.customProgramCacheKey = () => 'voxel-outline';
  const hull = new THREE.Mesh(hullGeo, mat);
  hull.castShadow = hull.receiveShadow = false;
  hull.name = 'outline';
  if (minPx > 0) hull.onBeforeRender = (renderer) => { renderer.getDrawingBufferSize(_size); uniforms.uViewH.value = _size.y; };
  mesh.add(hull);
  mesh.userData.hull = hull;
  return hull;
}
// toMesh(THREE, grid, opts) -> THREE.Mesh lit by the environment (Lambert, vertex colours, flat faces), with an outline hull as a child.
export function toMesh(THREE, g, opts = {}) {
  return meshFromBuffers(THREE, geometryBuffers(g, opts), opts.outline);
}

export function meshFromBuffers(THREE, data, style) {
  const mesh = new THREE.Mesh(geometryFromBuffers(THREE, data), new THREE.MeshLambertMaterial({ vertexColors: true }));
  mesh.castShadow = mesh.receiveShadow = false;
  if (data.hullPositions) outline(THREE, mesh, style === true ? {} : style);
  return mesh;
}
