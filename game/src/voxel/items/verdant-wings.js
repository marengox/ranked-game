// Verdant Wings (back, legendary, meadow season winner): leaf-veined wings that catch the light like stained glass.
// The 2D art's design in 3D, no longer capped by a frame: two big leaves per side, spread wide behind the body (never over the
// face, arms or neighbours), each a curved leaf of one-voxel glass with a gold midrib and every pane its own colour, emerald at
// the root through lime to gold at the tip, the upper row lighter and the lower row deeper, split by dark lead. A leaf is
// rasterised from its curved midrib and a half-width profile, so the panes are bands across the leaf (long straight edges at both
// ends of the curve) and stay cheap. The wings flex slowly: the upper leaf is two chained parts (the outer half lags and bends),
// they lift and spread with the clips' energy and droop when defeated. The glass glows faintly (animate; the rest pose is flat).
//
// Model: parts hang from the 'back' anchor (between the shoulder blades, on the back plane z = -4). The sheets sit 1.5 voxels
// behind it, below the skull while they are inside its width, so nothing crosses the head, the hair or the arms.
const LEAD = '#14523a', RIB = '#f2cc44', RIB_LIT = '#fff4a8';
// pane colours along the leaf, upper (leading) row and lower row: emerald at the root, lime, then gold at the tip
const UP = ['#0e9a58', '#22bc62', '#6fd44a', '#c0e444', '#f4d83c', '#ffb23a'];
const DN = ['#0a8a84', '#16ae7c', '#42c880', '#9ede58', '#f0e050', '#ffc84e'];

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
// One leaf as a one-voxel sheet, rasterised from a curved midrib and a half-width profile. Colour is by arc length t (emerald at the
// root, lime, gold at the tip), a gold midrib and slanted lead veins; few, long edges keep the triangle count down.
function leaf(kit, { L, rise, hw, hwDn = hw, veins = 4, curve = 1.8, slant = 0.9 }) {
  const N = 240, pts = [];
  let s = 0;
  for (let i = 0; i <= N; i++) {
    const u = (L * i) / N, v = rise * (u / L) ** curve;
    if (i) s += Math.hypot(u - pts[i - 1].u, v - pts[i - 1].v);
    pts.push({ u, v, s });
  }
  const total = s, vmin = Math.min(0, rise) - hw - 3, vmax = Math.max(0, rise) + hw + 3;
  const Wd = L + 3, Ho = Math.ceil(vmax - vmin), yo = Math.ceil(-vmin);
  const g = kit.grid(Wd, Ho, 3);
  for (let x = 0; x < Wd; x++) for (let y = 0; y < Ho; y++) {
    const u = x + 0.5, v = y + 0.5 - yo;
    let best = 1e9, b = null;
    for (const p of pts) { const d2 = (u - p.u) ** 2 + (v - p.v) ** 2; if (d2 < best) { best = d2; b = p; } }
    const t = b.s / total, sgn = (v >= b.v ? 1 : -1) * (rise >= 0 ? 1 : -1), d = Math.sqrt(best) * sgn, up = d > 0;
    const half = (up ? hw : hwDn) * Math.sin(Math.PI * clamp(t * 1.04, 0, 1)) ** 0.75;
    if (Math.abs(d) > half + (t < 0.06 ? 1.2 : 0) || (u > L + 1 && best > 3) || t > 0.98) continue;
    const put = (m) => kit.set(g, x, y, 1, m);
    if (Math.abs(d) < 0.75) { put(up ? RIB_LIT : RIB); continue; }
    // a slanted vein: lines of constant (s + slant * |d|), spaced evenly along the leaf
    const phase = ((b.s - slant * Math.abs(d)) * veins) / total, f = phase - Math.floor(phase);
    if (t > 0.1 && f < 1.1 * veins / total) { put(LEAD); continue; }
    const idx = clamp(Math.floor(((phase + 0.02) / veins) * 6 * 1.0), 0, 5);
    put((up ? UP : DN)[idx]);
  }
  return { g, root: [0, yo, 1.5], mid: (u) => rise * (u / L) ** curve, yo };
}
function slice(kit, g, x0, x1) { const o = kit.grid(x1 - x0, g.h, g.d); for (let x = x0; x < x1; x++) for (let y = 0; y < g.h; y++) for (let z = 0; z < g.d; z++) kit.set(o, x - x0, y, z, kit.get(g, x, y, z)); return o; }
const flip = (kit, g) => kit.mirror(g);

const UPPER = { L: 31, rise: 22, hw: 9.5, hwDn: 8, veins: 4, curve: 1.5 };
const LOWER = { L: 12, rise: -4, hw: 4.2, hwDn: 3.8, veins: 2, curve: 1.4 };
const SPLIT = 15;                         // the upper leaf bends here
const ROOT_X = 3, ROOT_UP = -2, ROOT_LOW = -4, Z = -1.5; // wing roots, joint-relative to the back anchor (z: the sheet's middle)

function build(kit) {
  const up = leaf(kit, UPPER), low = leaf(kit, LOWER);
  const parts = {}, ramps = {};
  const inner = slice(kit, up.g, 0, SPLIT + 1), outer = slice(kit, up.g, SPLIT + 1, up.g.w);
  const jy = up.mid(SPLIT + 1);
  for (const [name, side] of [['L', 1], ['R', -1]]) {
    const G = (g) => (side > 0 ? g : flip(kit, g));
    const px = (x, w) => (side > 0 ? x : w - x);                                // a pivot's x in a part, mirrored for the right wing
    parts['up' + name] = { grid: G(inner), pivot: [px(up.root[0] + 0.5, inner.w), up.root[1], 1.5], at: [side * ROOT_X, ROOT_UP, Z] };
    parts['tip' + name] = { grid: G(outer), pivot: [px(0, outer.w), up.root[1] + jy, 1.5], at: [side * (SPLIT + 1 - 0.5), jy, 0], parent: 'up' + name };
    parts['low' + name] = { grid: G(low.g), pivot: [px(low.root[0] + 0.5, low.g.w), low.root[1], 1.5], at: [side * ROOT_X, ROOT_LOW, Z] };
  }
  // the hub: a gold-green bud on the spine that joins the roots to the back
  const hub = kit.grid(8, 7, 4);
  kit.fill(hub, RIB, kit.Box(1, 0, 2, 7, 7, 4)); kit.fill(hub, '#16ae7c', kit.Box(1, 0, 0, 7, 7, 2)); kit.fill(hub, '#22bc62', kit.Box(2, 1, 0, 6, 6, 2)); kit.fill(hub, RIB_LIT, kit.Box(3, 1, 0, 5, 6, 1));
  parts.hub = { grid: hub, pivot: [4, 3.5, 4], at: [0, -2, -2] };
  return { parts };
}

const glow = (part, r, g, b) => { const m = part?.children?.[0]?.material; if (m?.emissive) m.emissive.setRGB(r, g, b); };
export default {
  id: 'verdant-wings', slot: 'back',
  attached: { anchor: 'back', model: build },
  animate(parts, { clip, time, energy }) {
    const shimmer = 0.5 + 0.5 * Math.sin(time * 1.3), slow = Math.sin(time * 1.9), slow2 = Math.sin(time * 1.9 - 0.9);
    const lift = (clip === 'defeated' ? -0.22 : 0.06) + energy * 0.55 + slow * 0.05, sweep = 0.1 - energy * 0.1 + slow * 0.03;
    for (const [n, side] of [['L', 1], ['R', -1]]) {
      parts['up' + n].rotation.z = side * lift; parts['up' + n].rotation.y = side * sweep;
      parts['tip' + n].rotation.z = side * (0.04 + energy * 0.2 + slow2 * 0.1); parts['tip' + n].rotation.y = side * (slow2 * 0.1);
      parts['low' + n].rotation.z = -side * (0.02 + slow * 0.03) + side * lift * 0.3; parts['low' + n].rotation.y = side * sweep * 0.8;
      for (const p of ['up', 'tip', 'low']) glow(parts[p + n], 0.01 + 0.02 * shimmer, 0.05 + 0.04 * shimmer, 0.02);
    }
  },
};
