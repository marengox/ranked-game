// Helpers shared by the haunted season's voxel bosses (lich, gatekeeper, echo). The palette is
// src/assets/palettes/haunted.js, plus a small rig builder so each boss is written in model space.
// OWNER: vox-boss-haunted. Not a boss (the registry only reads ./*.js, not this folder).
//
// Colours: the model builder meshes with the default ramps, so every voxel here is a '#hex' taken from the haunted
// ramps (col('bone'), tone('robeL', 1.5, x, y, z) for a dithered in-between). The mesher scales a hex by face
// direction (top lighter, bottom darker), so pick a ramp's base tone and let the faces shade themselves.
//
// rig(): describe parts in MODEL space (x centred, y up from the ground, +z the way the boss faces); the helper cuts
// each part's grid from its box, and works out pivot and 'at' from the joints, so parts need no local arithmetic:
//   const r = rig();
//   r.part('head', { box: [-8, 30, -7, 8, 46, 7], joint: [0, 31, 0], parent: 'chest' }, (p) => {
//     p.fill(col('bone'), Ell(0, 38, 0, 7, 7, 6));            // p.fill(colour | (x, y, z) => colour, test(x, y, z))
//     p.put(-3, 38, 6, col('voidH'));                          // one voxel; p.carve(test) erases
//   }, { glow: true });                                        // glow: drawn unlit (eyes, gems, flames, orbs)
//   export default r.model((A, { clip, t, k }) => { A.rot('head', 0, 0.2, 0); A.move('head', 0, 1, 0); A.glow('eyes', 1.2); });
// Animation runs in animate(): A.move(name, x, y, z) adds voxel offsets, A.rot sets euler angles (radians),
// A.scl sets scale, A.vis shows or hides, A.glow(name, brightness) dims or flares an unlit part, A.flash(v) brightens
// the whole boss (hit flash, v > 1), A.pin(name, pos, rot, w) puts a part at a model-space pose (death poses). Poses must be pure
// functions of (clip, t, k): the viewer freezes time with &t= and &k=.
import { Grid3, set, Box, Cyl, Cap, Ext } from '../../engine.js';
import { softEll } from './shapes.js';
import { RAMPS } from '../../../assets/palettes/haunted.js';
import { BOSS_VOXEL } from '../../contract.js';

export { Grid3, Box, Cyl, Cap, Ext, RAMPS };
// Every ellipsoid is drawn a little squarer than written (see shapes.js): flatter planes, fewer triangles (the budget counts the outline hull).
export const SQUARE = 0.8;
export const Ell = softEll(SQUARE);
// The engine re-exports the pixel engine's 2D AND / OR / NOT (they drop z), so the 3D versions live here.
export const AND = (...f) => (x, y, z) => f.every((t) => t(x, y, z));
export const OR = (...f) => (x, y, z) => f.some((t) => t(x, y, z));
export const NOT = (f) => (x, y, z) => !f(x, y, z);

// ---- colour ----
export const col = (key, i = 1) => RAMPS[key][i]; // i: 0 highlight, 1 base, 2 mid, 3 shadow, 4 outline
// tone(key, s, x, y, z): s runs along the ramp (0 highlight .. 3 shadow); rounded to the nearest tone (hard bands).
export function tone(key, s, x = 0, y = 0, z = 0) {
  const r = RAMPS[key], i = Math.max(0, Math.min(3, s)), lo = Math.floor(i), f = i - lo;
  return r[Math.min(4, lo + (f >= 0.5 ? 1 : 0))]; // hard bands: clean planes read better at game distance than dither
}
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
export function mix(a, b, f) {
  const x = hex(a), y = hex(b);
  return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * f).toString(16).padStart(2, '0')).join('');
}

// ---- shapes (model-space tests; combine with AND / OR / NOT) ----
// Cone along y: radius r0 at y0 down to r1 at y1, centred (cx, cz).
export const Cone = (cx, cz, y0, y1, r0, r1 = 0) => (x, y, z) => {
  if (y < Math.min(y0, y1) || y >= Math.max(y0, y1)) return false;
  const r = r0 + (r1 - r0) * ((y - y0) / (y1 - y0));
  return (x - cx) ** 2 + (z - cz) ** 2 <= r * r;
};
// Rot(test, [cx, cy, cz], rx, ry, rz): the test's shape turned about a point (euler x, then y, then z).
export const Rot = (test, [cx, cy, cz], rx = 0, ry = 0, rz = 0) => {
  const sx = Math.sin(-rx), cxx = Math.cos(-rx), sy = Math.sin(-ry), cyy = Math.cos(-ry), sz = Math.sin(-rz), czz = Math.cos(-rz);
  return (x, y, z) => {
    let a = x - cx, b = y - cy, c = z - cz, t;
    t = a * czz - b * sz; b = a * sz + b * czz; a = t;      // undo z
    t = a * cyy + c * sy; c = -a * sy + c * cyy; a = t;     // undo y
    t = b * cxx - c * sx; c = b * sx + c * cxx; b = t;      // undo x
    return test(a + cx, b + cy, c + cz);
  };
};
// Shift a test by (dx, dy, dz).
export const Mv = (test, dx, dy, dz) => (x, y, z) => test(x - dx, y - dy, z - dz);
// A tapered capsule from a to b (radius ra at a, rb at b): tails, tentacles, sleeves. Its cross-section is a rounded square (L4 norm,
// radius scaled to match a round tube's thickness), so its sides are flat along the axes and mesh into fewer quads.
export const Taper = ([ax, ay, az], [bx, by, bz], ra, rb) => (x, y, z) => {
  const dx = bx - ax, dy = by - ay, dz = bz - az, L = dx * dx + dy * dy + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy + (z - az) * dz) / L)), r = (ra + (rb - ra) * t) * 0.92;
  return (x - ax - t * dx) ** 4 + (y - ay - t * dy) ** 4 + (z - az - t * dz) ** 4 <= r ** 4;
};
// Superellipsoid-ish rounded box: centre, half sizes, roundness 0 (box) .. 1 (ellipsoid).
export const Rb = (cx, cy, cz, hx, hy, hz, n = 4) => (x, y, z) => Math.abs((x - cx) / hx) ** n + Math.abs((y - cy) / hy) ** n + Math.abs((z - cz) / hz) ** n <= 1;

// ---- the rig ----
export function rig({ voxel = BOSS_VOXEL } = {}) {
  const defs = [];
  return {
    part(name, { box, joint, parent = null }, draw, opts = {}) {
      defs.push({ name, box, joint, parent, draw, glow: !!opts.glow });
      return this;
    },
    // model(anim): the Model of docs/ranked-game-voxel.md. anim(A, { clip, t, k }) poses the parts.
    model(anim, { THREE } = {}) {
      const parts = {}, by = Object.fromEntries(defs.map((d) => [d.name, d])), glowNames = defs.filter((d) => d.glow).map((d) => d.name);
      for (const d of defs) {
        const [x0, y0, z0, x1, y1, z1] = d.box, ox = Math.floor(x0), oy = Math.floor(y0), oz = Math.floor(z0);
        const g = Grid3(Math.ceil(x1) - ox, Math.ceil(y1) - oy, Math.ceil(z1) - oz);
        const p = {
          fill(mat, test) {
            const f = typeof mat === 'function' ? mat : () => mat;
            for (let z = 0; z < g.d; z++) for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
              const X = x + ox + 0.5, Y = y + oy + 0.5, Z = z + oz + 0.5;
              if (test(X, Y, Z)) g.v[(z * g.h + y) * g.w + x] = f(X - 0.5, Y - 0.5, Z - 0.5);
            }
            return p;
          },
          carve(test) { return p.fill(0, test); },
          put(x, y, z, c) { set(g, Math.floor(x) - ox, Math.floor(y) - oy, Math.floor(z) - oz, c); return p; },
          get(x, y, z) { const X = Math.floor(x) - ox, Y = Math.floor(y) - oy, Z = Math.floor(z) - oz; return X < 0 || Y < 0 || Z < 0 || X >= g.w || Y >= g.h || Z >= g.d ? 0 : g.v[(Z * g.h + Y) * g.w + X]; },
          // front(x, y): z of the frontmost solid voxel at (x, y), or null. paintFront colours it (and depth-1 behind).
          front(x, y) { for (let z = g.d - 1; z >= 0; z--) if (g.v[(z * g.h + (Math.floor(y) - oy)) * g.w + (Math.floor(x) - ox)]) return z + oz; return null; },
          paintFront(x, y, c, depth = 1) { const z = p.front(x, y); if (z !== null) for (let i = 0; i < depth; i++) p.put(x, y, z - i, c); return p; },
          grid: g,
        };
        d.draw(p);
        const pj = d.parent ? by[d.parent].joint : [0, 0, 0];
        parts[d.name] = { grid: g, pivot: [d.joint[0] - ox, d.joint[1] - oy, d.joint[2] - oz], at: [d.joint[0] - pj[0], d.joint[1] - pj[1], d.joint[2] - pj[2]] };
        if (d.parent) parts[d.name].parent = d.parent;
      }
      const mats = new Map(), all = new Map(); // glow materials; every part's material (for flashes)
      return {
        parts,
        animate(joints, state, opts = {}) {
          const scale = opts.scale ?? voxel;
          if (THREE) for (const n of glowNames) { // glowing parts are drawn unlit
            const m = joints[n]?.children.find((o) => o.isMesh);
            if (m && !mats.has(n)) { m.material.dispose(); m.material = new THREE.MeshBasicMaterial({ vertexColors: true }); mats.set(n, m.material); }
          }
          for (const n of Object.keys(parts)) { const m = joints[n]?.children.find((o) => o.isMesh); if (m) all.set(n, m.material); }
          const glowV = {}, flashV = { v: 1 };
          const A = {
            joints, scale,
            flash(v) { flashV.v = v; },                       // brighten every part (a hit flash); set it each frame
            move(n, x = 0, y = 0, z = 0) { const j = joints[n]; if (j) { j.position.x += x * scale; j.position.y += y * scale; j.position.z += z * scale; } },
            rot(n, x = 0, y = 0, z = 0) { const j = joints[n]; if (j) j.rotation.set(x, y, z); },
            scl(n, x = 1, y = x, z = x) { const j = joints[n]; if (j) j.scale.set(x, y, z); },
            vis(n, on) { const j = joints[n]; if (j) j.visible = !!on; },
            glow(n, v) { glowV[n] = v; },                    // brightness of an unlit part (1 = as painted)
            // pin(name, [x, y, z], [rx, ry, rz], w): move the part's joint to a MODEL-space voxel position and euler
            // rotation (parents must be posed first), blended w (0..1) from where the animation left it. For death
            // poses: "the skull lies here", whatever the parents did.
            pin(n, pos, rot = [0, 0, 0], w = 1) {
              const j = joints[n];
              if (!THREE || !j || w <= 0) return;
              let top = j; while (joints[top.parent?.name] && top.parent.name) top = top.parent;
              const group = top.parent, par = j.parent;
              group.updateWorldMatrix(true, false); par.updateWorldMatrix(true, false);
              const v = new THREE.Vector3(pos[0] * scale, pos[1] * scale, pos[2] * scale).applyMatrix4(group.matrixWorld); par.worldToLocal(v);
              const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], rot[1], rot[2])), qg = new THREE.Quaternion(), qp = new THREE.Quaternion();
              group.getWorldQuaternion(qg); par.getWorldQuaternion(qp);
              q.premultiply(qg).premultiply(qp.invert());
              j.position.lerp(v, Math.min(1, w)); j.quaternion.slerp(q, Math.min(1, w));
            },
          };
          anim(A, state);
          for (const [n, m] of all) m.color.setScalar((glowV[n] ?? 1) * flashV.v);
        },
      };
    },
  };
}

// ---- animation maths ----
export const clamp01 = (v) => Math.max(0, Math.min(1, v));
export const lerp = (a, b, f) => a + (b - a) * f;
export const seg = (k, a, b) => clamp01((k - a) / (b - a));           // 0 before a, 1 after b
export const easeOut = (f) => 1 - (1 - f) ** 3;
export const easeIn = (f) => f * f * f;
export const easeInOut = (f) => (f < 0.5 ? 4 * f * f * f : 1 - (-2 * f + 2) ** 3 / 2);
export const bounceOut = (f) => { const n = 7.5625, d = 2.75; return f < 1 / d ? n * f * f : f < 2 / d ? n * (f -= 1.5 / d) * f + 0.75 : f < 2.5 / d ? n * (f -= 2.25 / d) * f + 0.9375 : n * (f -= 2.625 / d) * f + 0.984375; };
export const overshoot = (f, s = 1.9) => { const c = s + 1; return 1 + c * (f - 1) ** 3 + s * (f - 1) ** 2; };
export const pulse = (f) => Math.sin(clamp01(f) * Math.PI);            // 0 -> 1 -> 0 over f in 0..1
export const flick = (t, seed = 0) => 0.5 + 0.25 * Math.sin(t * 7.3 + seed) + 0.15 * Math.sin(t * 13.1 + seed * 2.3) + 0.1 * Math.sin(t * 29.7 + seed * 4.1);
export const hero = ['#ffb27a', '#cfb4ff', '#7af0b0']; // slot tints, as in the 2D gatekeeper's keys
