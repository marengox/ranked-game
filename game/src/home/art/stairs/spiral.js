// Spiral staircase, 2x2 (task 4088). OWNER: stairs-spiral artist. Pure data (no three.js): see BRIEF in thread #542.
// The grand sibling of the 1x1 spiral in src/home/stairs.js: an octagonal stone plinth, a barley-twist oak column with
// collars and a brass cap, 12 wedge treads of 30 deg (8-voxel risers) climbing CLOCKWISE seen from above (increasing
// atan2(z, x)) from the +Z entry all the way round to the +Z exit at y = 96, a crimson runner with brass stair rods,
// a helical oak string with a brass inlay, and a curved balustrade on the outside (open over the entry and exit treads),
// started by a newel post that carries a small tavern lantern (glow).
// up:false: a round stairwell in an octagonal stone curb, the top treads stepping down into the dark, the column rising
// out of the well with a brass finial, and a curved safety rail open towards +Z (the exit) between two lamp newels.
//
// Coordinates: centred voxels, x/z in [-32, 32], y in [0, 96] (up) or [0, 28] (down). Tread i (0..11) spans the angle
// PHI0 + [i, i + 1) * 30 deg (PHI0 = 105 deg, so tread 0 sits on the +Z side just -X of the axis and tread 11, the
// landing flush with the upper floor, is centred on +Z); its top is y = 8 * (i + 1).
import { sculpt } from '../lib/furniture-b.js';
import { VOXEL } from '../../../voxel/contract.js';

const DEG = Math.PI / 180;
const PHI0 = 105 * DEG, STEP = 30 * DEG, RISE = 8, N = 12, WALK_R = 20;
const TAU = Math.PI * 2;

const C = {
  stoneDark: '#5d5360', stoneMid: '#847882', stoneLt: '#a79ba2',
  darkWood: '#543326', wood: '#754833', oak: '#c6874e', oakLt: '#dfa468',
  runner: 'runner', runnerDk: '#7d2432', gold: 'runnerGold', // named ramps below: exact top colours, no grey lift
  brass: '#f2c14e', brassLt: '#ffe082', brassDk: '#b98a2e',
  well: 'dark', wellRim: 'void', // ramp keys: '#hex' tops are lifted towards grey, these stay dark from above
  glow: '#ffbb55', glowHot: '#ffec8f',
};

// custom ramps [top, base, mid, shade, dark], returned from build() as data.ramps (index.js passes them to toGeometry)
export const RAMPS = {
  runner: ['#c23a4e', '#a23644', '#8e2c3c', '#6e2030', '#2a0c12'],
  runnerGold: ['#ffd25e', '#e09a2c', '#c9862a', '#9a5e1e', '#3a2208'],
};

// angle measured clockwise-from-above from the start of tread 0, in [0, TAU)
const relAngle = (x, z) => { let a = Math.atan2(z, x) - PHI0; a %= TAU; return a < 0 ? a + TAU : a; };
const octR = (x, z) => { const ax = Math.abs(x), az = Math.abs(z); return Math.max(ax, az, (ax + az) * Math.SQRT1_2); };
// every voxel of the volume: fn(x, y, z) with integer voxel corner coords (centre = +0.5) -> colour | 0
function voxels(s, fn) {
  const { grid, min } = s, { w, h, d, v } = grid;
  for (let z = 0; z < d; z++) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = fn(x + min[0], y + min[1], z + min[2]);
    if (c) v[(z * h + y) * w + x] = c;
  }
}

// the climb line: one point per tread, on the walk circle, at the tread's top
export const PATH = Array.from({ length: N }, (_, i) => {
  const a = PHI0 + (i + 0.5) * STEP;
  return [Math.round(Math.cos(a) * WALK_R * 10) / 10, RISE * (i + 1), Math.round(Math.sin(a) * WALK_R * 10) / 10];
});

// top-surface colour of a tread voxel (shared by up and the descending treads of the well)
function treadTop(r, arcFront, arcBack, landing) {
  if (r >= 10 && r < 25) {
    if (r < 11 || r >= 24) return C.gold;
    return C.runner;
  }
  if (arcFront < 1.4 || r >= 30) return C.oakLt;
  return C.oak;
}

// turned barley-twist shaft: three oak/wood bands winding up the column
const twist = (x, z, y) => (((Math.floor((Math.atan2(z, x) / TAU) * 2 + y / 20) % 2) + 2) % 2 ? C.oak : C.wood);

function buildUp() {
  const s = sculpt(-32, 0, -32, 32, 96, 32);
  const g = sculpt(-32, 0, -32, 32, 96, 32);
  const newel = [Math.cos(PHI0 + STEP) * 30.5, Math.sin(PHI0 + STEP) * 30.5].map(Math.round); // just outside the flight
  // balusters: two per railed tread (1..10) on the string, ~7.5 voxels apart
  const bal = [];
  for (let i = 1; i <= 10; i++) for (const f of [0.25, 0.75]) {
    const a = PHI0 + (i + f) * STEP;
    bal.push({ x: Math.round(Math.cos(a) * 29.5), z: Math.round(Math.sin(a) * 29.5), rel: (i + f) * STEP }); // 2x2 spindle, grid aligned
  }
  const helix = (rel) => RISE + (RISE * rel) / STEP; // the nose line
  const railY = (rel) => Math.min(helix(rel) + 29, 92);
  const strTop = (rel) => Math.min(Math.floor((helix(rel) + 3) / 2) * 2, 95); // top edge in 2-voxel courses

  voxels(s, (x, y, z) => {
    const cx = x + 0.5, cy = y + 0.5, cz = z + 0.5, r = Math.hypot(cx, cz), rel = relAngle(cx, cz);
    const i = Math.min(N - 1, Math.floor(rel / STEP)), top = RISE * (i + 1);
    const railed = rel >= STEP && rel < (N - 1) * STEP;

    // --- entry newel post with a lantern on top (the lantern core is in the glow volume)
    const ndx = cx - (newel[0] + 0.5), ndz = cz - (newel[1] + 0.5), nd = Math.max(Math.abs(ndx), Math.abs(ndz));
    if (nd <= 2.6 && y >= 2 && y < 50) {
      if (y < 5 || (y >= 44 && y < 46)) return nd <= 2.6 ? C.darkWood : 0;
      if (y >= 46) return C.brass;
      if (nd > 2) return (y >= 12 && y < 38) ? C.wood : C.darkWood; // panelled shaft: inset faces lighter
      return C.darkWood;
    }
    if (nd <= 2.6 && y >= 50 && y < 60) {
      // lantern cage 5x5: corner posts, base and roof in brass; the core is glow
      if (y < 51 || y >= 57) return y >= 58 ? (nd <= 1.6 ? C.brassLt : 0) : (y >= 57 && nd > 2.1 ? 0 : C.brass);
      if (Math.abs(ndx) > 1.6 && Math.abs(ndz) > 1.6) return C.brassDk;
      return 0;
    }
    if (nd <= 0.6 && y === 60) return C.brassLt;

    // --- central column (barley twist between turned collars, brass cap)
    let cr = 5;
    let col = null;
    if (y < 2) cr = 0;
    else if (y < 4) { cr = 8; col = C.darkWood; }
    else if (y < 5) { cr = 7.5; col = C.brass; }
    else if (y < 9) { cr = y < 7 ? 6.6 : 5.8; col = C.wood; }
    else if (y >= 40 && y < 44) { cr = y === 41 || y === 42 ? 6.2 : 6.6; col = y === 41 || y === 42 ? C.brass : C.darkWood; }
    else if (y >= 72 && y < 76) { cr = y === 73 || y === 74 ? 6.2 : 6.6; col = y === 73 || y === 74 ? C.brass : C.darkWood; }
    else if (y >= 88 && y < 92) { cr = 6.6; col = C.darkWood; }
    else if (y >= 92 && y < 93) { cr = 6.2; col = C.brass; }
    else if (y >= 93) { cr = 5.6; col = C.darkWood; } // the column carries on upstairs (finial in the up:false well)
    if (r <= cr) return col ?? twist(cx, cz, y);

    // --- handrail (helix) and balusters
    if (railed && r >= 28 && r < 31) {
      const ry = railY(rel);
      if (cy >= ry && cy < ry + 3) return C.oak; // one colour: the ramp already lights the top face
    }
    for (const b of bal) {
      if (Math.abs(cx - b.x) < 1 && Math.abs(cz - b.z) < 1) {
        const y0 = strTop(b.rel), y1 = railY(b.rel);
        if (cy >= y0 && cy < y1) return C.wood;
      }
    }

    // --- outer string: a helical oak band with a brass inlay line and a light top edge
    if (railed && r >= 27.5 && r < 31) {
      const h = helix(rel), t1 = strTop(rel), t0 = Math.max(2, Math.floor((h - 14) / 4) * 4); // underside in 4-voxel courses
      if (cy >= t0 && cy < t1) {
        return C.wood;
      }
    }

    // --- treads: wedges from the column out to the string (the entry and exit treads run out to r = 31)
    const landing = i === N - 1, rOut = i === 0 || landing ? 31 : 28;
    if (r >= 4 && r < rOut) {
      const arcFront = (rel - i * STEP) * r, arcBack = ((i + 1) * STEP - rel) * r;
      const bot = Math.max(2, top - 11);
      if (cy >= bot && cy < top) {
        if (y === top - 1) return treadTop(r, arcFront, arcBack, landing);
        const band = r >= 10 && r < 25;
        if (arcFront < 1.2) return band ? C.runnerDk : C.wood; // riser face (carpet runs down it)
        if ((i === 0 || landing) && r >= 30) return C.wood;
        return C.darkWood;
      }
      // brass stair rod at the back of each tread, against the next riser
      if (!landing && y === top && arcBack < 1.3 && r >= 9.5 && r < 25.5) return r < 10.5 || r >= 24.5 ? C.brassLt : C.brass;
    }

    // --- octagonal stone plinth
    const o = octR(cx, cz);
    if (y === 0 && o <= 31.5) return o > 30.5 ? C.stoneDark : C.stoneMid;
    if (y === 1 && o <= 30.5) return o > 29.5 ? C.stoneLt : C.stoneMid;
    return 0;
  });

  // glow: the entry lantern's core
  voxels(g, (x, y, z) => {
    const dx = Math.abs(x + 0.5 - (newel[0] + 0.5)), dz = Math.abs(z + 0.5 - (newel[1] + 0.5));
    if (y >= 51 && y < 57 && dx <= 1.6 && dz <= 1.6) return y >= 52 && y < 55 && dx <= 0.6 && dz <= 0.6 ? C.glowHot : C.glow;
    return 0;
  });
  return { body: s, glow: g };
}

function buildDown() {
  const s = sculpt(-32, 0, -32, 32, 28, 32);
  const g = sculpt(-32, 0, -32, 32, 28, 32);
  // the rail is open towards +Z over the exit: absolute angle (atan2(z, x)) in OPEN, degrees
  const OPEN = [58, 112], RR = 29.75;
  const ends = OPEN.map((d) => [Math.cos(d * DEG) * RR, Math.sin(d * DEG) * RR]);
  const span = 360 - (OPEN[1] - OPEN[0]), nb = Math.round(span / 13.5), bal = [];
  for (let k = 1; k < nb; k++) { const a = (OPEN[1] + (k * span) / nb) * DEG; bal.push([Math.round(Math.cos(a) * RR), Math.round(Math.sin(a) * RR)]); }
  // the top treads stepping down into the dark: tread index -> [top y, flat ramp]. The deeper treads use the ramp keys
  // 'leather' / 'inkhair' (a '#hex' top face is lifted towards grey and would not read as going down); then the well.
  const SHOW = { 11: [3, null], 10: [2, 'leather'], 9: [1, 'inkhair'] };

  voxels(s, (x, y, z) => {
    const cx = x + 0.5, cy = y + 0.5, cz = z + 0.5, r = Math.hypot(cx, cz);
    let deg = Math.atan2(cz, cx) / DEG; if (deg < 0) deg += 360;
    const open = deg >= OPEN[0] && deg <= OPEN[1];

    // newels at the two ends of the rail: dark oak posts with a brass lamp cup (core in glow)
    for (const [ex, ez] of ends) {
      const d = Math.max(Math.abs(cx - ex), Math.abs(cz - ez));
      if (d <= 2.6 && y >= 3 && y < 24) return y >= 21 ? C.darkWood : d > 2 && y >= 6 && y < 19 ? C.wood : C.darkWood;
      if (d <= 2.6 && y === 24) return C.brass;
      if (d <= 2.1 && y === 25) return C.brassDk;
      if (d <= 2.1 && y >= 26 && y < 28 && Math.abs(cx - ex) > 1.1 && Math.abs(cz - ez) > 1.1) return C.brass;
    }

    // column rising out of the well with a brass finial
    if (y < 20) {
      const collar = (y >= 3 && y < 5) || (y >= 17 && y < 20);
      if (r <= (collar ? 6.6 : 5)) return collar ? (y === 18 ? C.brass : C.darkWood) : twist(cx, cz, y);
    } else {
      const fr = y < 21 ? 5.5 : y < 22 ? 3.4 : y < 25 ? Math.sqrt(Math.max(0, 3.4 ** 2 - (cy - 23.5) ** 2)) : 1.6 - (y - 25) * 0.4;
      if (r <= fr) return y >= 24 ? C.brassLt : C.brass;
    }

    // curved safety rail on the stone curb
    if (!open && r >= 28.5 && r < 31 && y >= 21 && y < 24) return C.oak;
    for (const [bx, bz] of bal) {
      if (Math.abs(cx - bx) < 1 && Math.abs(cz - bz) < 1 && y >= 3 && y < 21) return C.wood;
    }

    const o = octR(cx, cz);
    // stone curb ring (octagon outside, round inside) with a light inner lip
    if (r > 28 && o <= 31.5 && y < 3) return C.stoneMid;
    // oak floor in the corners outside the octagon
    if (o > 31.5 && y < 2) return C.wood;
    if (r > 28) return 0;

    // the descending treads (drawn flat inside the well, darker with depth)
    const rel = relAngle(cx, cz), i = Math.min(N - 1, Math.floor(rel / STEP)), sh = SHOW[i];
    if (sh && r >= 5 && r < 28 && y < sh[0]) {
      if (sh[1]) return sh[1];
      const arcFront = (rel - i * STEP) * r, arcBack = ((i + 1) * STEP - rel) * r;
      let c = y === sh[0] - 1 ? treadTop(r, arcFront, arcBack, i === N - 1) : arcFront < 1.2 && r >= 10 && r < 25 ? C.runnerDk : C.wood;
      if (i !== N - 1 && y === sh[0] - 1 && arcBack < 1.3 && r >= 9.5 && r < 25.5) c = C.brass;
      return c;
    }
    // the dark well and its rim
    if (r > 26.8 && y < 2) return C.wellRim;
    if (y === 0) return C.well;
    return 0;
  });

  voxels(g, (x, y, z) => {
    for (const [ex, ez] of ends) {
      const dx = Math.abs(x + 0.5 - ex), dz = Math.abs(z + 0.5 - ez);
      if (y >= 26 && y < 28 && dx <= 1.1 && dz <= 1.1) return y === 26 ? C.glow : C.glowHot;
    }
    return 0;
  });
  return { body: s, glow: g };
}

export function build({ up = true } = {}) {
  const { body, glow } = up ? buildUp() : buildDown();
  return { body, glow, ramps: RAMPS, footprint: [2, 2], scale: VOXEL, entry: '+z', exit: '+z', path: PATH.map((p) => p.slice()) };
}

export default { id: 'spiral', build };
