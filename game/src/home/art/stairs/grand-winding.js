// Grand winding staircase (3x3): the Swallow Guild Hall's ceremonial stair, great hall to the upper gallery.
// OWNER: stairs art, grand-winding (task 4091). Contract: .scratch/ranked-art/stairs/BRIEF.md (centred voxels, rot 0 =
// entry on +Z, exit -Z, y 0..96 up / 0..28 down).
//
// Plan (rot 0, seen from above, x right, z towards the viewer):
// - a marble-and-gilt core column at (4, 4) (covers the compat voxels (0, 48, 0) and (0, 3, 0));
// - three flared, bullnosed starter steps in front of the flight mouth (tops 8 / 16 / 24), wider than the flight and
//   curling round the front of the core, with two gilded lantern newels on the bottom step;
// - the curved flight: a ring r 12..52 round the core (40 voxels = 1.25 cells), 8 marble treads (tops 32..88) sweeping
//   theta 165 -> 295 deg through the -X side and the -Z side, crimson-and-gold runner with brass rods, raked stone
//   stringers with a teal inlay, marble balusters and a dark oak handrail on both sides (rail tops stop at y = 96);
// - the gallery landing (y = 96) in the back-right along the -Z edge on marble columns, its fascia carrying the gold
//   swallow; the walk line (r = 32) gives 9.1-voxel treads at a 41 deg pitch; 12 risers of 8 in total.
// up:false: the 3x3 opening seen from the upper floor: dark well, the top treads fading down, the core column's lantern
// finial rising out of the well, the gallery floor, a curb with marble edge and a carved balustrade on +Z, +X, -X, along
// the gallery front and along -Z over the well; the -Z edge is open only at the exit (x 22..44: top tread + gallery floor),
// between two gilded lantern posts.
import { sculpt, Taper } from '../lib/furniture-b.js';
import { VOXEL } from '../../../voxel/contract.js';

const D2R = Math.PI / 180;
export const CORE = [4, 4];
const [CX, CZ] = CORE;
export const R_IN = 12, R_OUT = 52, R_WALK = 32;
export const T0 = 165 * D2R, T1 = 295 * D2R, FLIGHT = 8, RISE = 8;
const DT = (T1 - T0) / FLIGHT;
const RUN_A = 22, RUN_B = 42;                 // runner band (radius), centred on the walk line
const RAIL_IN = 13.75, RAIL_OUT = 50.25;      // handrail centre radii (on the stringers)
const STR = 3.5;                              // stringer thickness
const E = [Math.cos(T0), Math.sin(T0)];       // along the flight mouth (outwards)
const F = [Math.sin(T0), -Math.cos(T0)];      // in front of the mouth (towards the entry)
const O = [CX + R_IN * E[0], CZ + R_IN * E[1]];
const STARTERS = [{ D: 30, F: 24, R: 17 }, { D: 20, F: 15, R: 11 }, { D: 10, F: 7, R: 6 }];
const NEWEL_V = 25, NEWELS_U = [-2.2, 42.2];   // square (axis-aligned) newels; their corners stop at the stringer faces (u 3.5 / 36.5)
const RAILS_U = [RAIL_IN - R_IN, RAIL_OUT - R_IN];
const T1DIR = [-Math.sin(T1), Math.cos(T1)];
export const GALLERY_Z = -8;
// up:false -Z edge: railed over the well up to a gilded post at x = EXIT_POSTS[0] (over the top tread, one riser down),
// open from there across the gallery floor to the gilded corner post at EXIT_POSTS[1]
export const EXIT_POSTS = [18.5, 46.5];
const GCOLS = [[18, -13], [31, -13], [44, -13]];   // the -Z side rests on the hall wall / upper floor

const P = {
  marble: 'gwMarble', marbleLt: '#f3ebe0', marbleMd: '#cfc3b4', marbleDk: '#b3a596',
  stoneDk: '#5d5360', stone: '#847882', stoneLt: '#a79ba2',
  crimson: 'runner', crimsonDk: '#7d2432', runGold: 'runnerGold', gold: 'gwGilt', brass: 'gwBrass', brassLt: '#ffe082', brassDk: '#b8862a',
  teal: '#115366', tealMd: 'gwTeal', tealLt: '#55b4a3',
  walnut: '#3a2420', darkWood: '#543326', wood: '#754833',
  lamp: '#ffbb55', hot: '#ffec8f',
};

// named ramps [top, base, mid, shade, dark]: the top face renders exactly as given (no grey lift); index.js passes them
export const RAMPS = {
  runner: ['#c23a4e', '#a23644', '#8e2c3c', '#6e2030', '#2a0c12'],
  runnerGold: ['#ffd25e', '#e09a2c', '#c9862a', '#9a5e1e', '#3a2208'],
  gwMarble: ['#f0e8dc', '#e9dfd2', '#d8ccbe', '#b9ab9c', '#3a332c'],
  gwGilt: ['#ffd25e', '#ffb739', '#d99a2c', '#a8701e', '#3a2208'],
  gwBrass: ['#ffe07a', '#f2c14e', '#d6a43a', '#a87a2a', '#3a2a0c'],
  gwTeal: ['#2c8c88', '#16757a', '#126266', '#0d4a50', '#051a1c'],
  // up:false: treads and runner fading down into the well (index 0 = the top tread)
  ...Object.fromEntries(['#d6cabb', '#a99ca6', '#837589', '#62566e', '#4a405a', '#3c3350', '#332b45', '#2e2640'].map((c, i) => [`gwFade${i}`, [c, c, c, c, '#120e18']])),
  ...Object.fromEntries(['#b23848', '#8e2c42', '#6e243e', '#562038', '#441c34', '#3a1a32', '#33182e', '#2e162b'].map((c, i) => [`gwRunFade${i}`, [c, c, c, c, '#120e18']])),
};

const ang = (dx, dz) => { let a = Math.atan2(dz, dx); if (a < Math.PI / 2) a += 2 * Math.PI; return a; };
const yNose = (a) => 32 + RISE * (a - T0) / DT;
const uvOf = (px, pz) => [(px - O[0]) * E[0] + (pz - O[1]) * E[1], (px - O[0]) * F[0] + (pz - O[1]) * F[1]];
const fromUV = (u, v) => [O[0] + u * E[0] + v * F[0], O[1] + u * E[1] + v * F[1]];
const polar = (r, a) => [CX + r * Math.cos(a), CZ + r * Math.sin(a)];
function inStarter(k, u, v) {
  const s = STARTERS[k];
  if (v < 0 || v >= s.D || u < -s.F || u >= 44) return false;
  const cu = -s.F + s.R, cv = s.D - s.R;
  if (u < cu && v > cv) return Math.hypot(u - cu, v - cv) <= s.R;   // the bullnose
  if (u < -s.F + 4 && v < 4) return Math.hypot(u + s.F - 4, v - 4) <= 4;
  return true;
}
const starterAt = (u, v) => { for (let k = 2; k >= 0; k--) if (inStarter(k, u, v)) return k; return -1; };
// the gallery: ahead of the top riser's radial line, plus the sliver behind the flight's outer edge along -Z (x > core)
const inGallery = (px, pz) => pz < GALLERY_Z && ((px - CX) * T1DIR[0] + (pz - CZ) * T1DIR[1] >= 0 || (px > CX && Math.hypot(px - CX, pz - CZ) >= R_OUT));
const inFlight = (r, a) => r >= R_IN && r < R_OUT && a >= T0 && a < T1;
const runnerTop = (rr) => (rr < RUN_A || rr >= RUN_B ? null : rr < RUN_A + 1 || rr >= RUN_B - 1 ? P.runGold : P.crimson);

// the guild's heraldic swallow (head up, sickle wings, forked tail), 2D in (x, y), about 25 x 24 at scale 1
function swallow(scale) {
  const p = (x, y) => [x * scale, y * scale, 0];
  const T = (a, b, r0, r1) => Taper(p(...a), p(...b), Math.max(0.62, r0 * scale), Math.max(0.55, r1 * scale));
  const parts = [T([0, 5], [0, -4], 2.3, 1.2), T([0, 7.6], [0, 8], 2.1, 2.1), T([0, 9.8], [0, 11], 0.8, 0.3),
    ...[-1, 1].flatMap((s) => [T([s, 3.5], [s * 6.5, 7.5], 1.9, 1.5), T([s * 6.5, 7.5], [s * 12.4, 3], 1.5, 0.4),
      T([s, 2], [s * 6, 5], 1.6, 0.8), T([s * 0.6, -3], [s * 3.2, -9], 1.2, 0.7), T([s * 3.2, -9], [s * 5.4, -12.4], 0.7, 0.3)])];
  return (x, y) => parts.some((t) => t(x, y, 0));
}

// draw a turned marble baluster standing on (bx, base, bz) up to top (exclusive)
function baluster(s, bx, bz, base, top) {
  const x0 = Math.round(bx), z0 = Math.round(bz), h = top - base;
  if (h < 3) return;
  for (let y = base; y < top; y++) {
    const t = (y - base) / h;
    const wide = h >= 8 && (y - base < 2 || y === top - 1 || (t > 0.28 && t < 0.56));
    const c = y - base < 2 || y === top - 1 ? P.marbleMd : P.marble;
    const w = wide ? 2 : 1;
    s.box(x0 - w, y, z0 - w, x0 + w, y + 1, z0 + w, c);
  }
}
// a lantern: brass corner posts round a glowing core (glow volume), pyramid roof and gold finial; (cx, cz) centre
function lantern(s, g, cx, cz, y0, h, half, topY = 96) {
  for (let z = Math.floor(cz - half - 2); z <= cz + half + 2; z++) for (let x = Math.floor(cx - half - 2); x <= cx + half + 2; x++) {
    const du = Math.abs(x + 0.5 - cx), dv = Math.abs(z + 0.5 - cz);
    if (du <= half + 0.7 && dv <= half + 0.7) s.box(x, y0, z, x + 1, y0 + 1, z + 1, P.brassDk);
    if (du > half - 1 && du <= half && dv > half - 1 && dv <= half) s.box(x, y0 + 1, z, x + 1, y0 + h, z + 1, P.brass);
    else if (du <= half - 0.6 && dv <= half - 0.6) g.box(x, y0 + 1, z, x + 1, y0 + h, z + 1, du < half * 0.45 && dv < half * 0.45 ? P.hot : P.lamp);
    for (let y = y0 + h; y < Math.min(topY, y0 + h + 4); y++) {
      const w = half + 0.8 - (y - y0 - h) * 1.1;
      if (du <= w && dv <= w) s.box(x, y, z, x + 1, y + 1, z + 1, y === y0 + h ? P.brassDk : P.brass);
    }
    if (du < 1 && dv < 1) s.box(x, y0 + h + 4, z, x + 1, Math.min(topY, y0 + h + 6), z + 1, P.gold);
  }
}
// a gilded newel standing on (u, v) of the starter frame at height base
function newel(s, g, nu, nv, base) {
  const [cx, cz] = fromUV(nu, nv);
  for (let z = Math.floor(cz - 7); z <= cz + 7; z++) for (let x = Math.floor(cx - 7); x <= cx + 7; x++) {
    const du = Math.abs(x + 0.5 - cx), dv = Math.abs(z + 0.5 - cz), m = Math.max(du, dv);
    const col = (y0, y1, c) => s.box(x, y0, z, x + 1, y1, z + 1, c);
    if (m <= 4.6) { col(base, base + 5, P.marble); col(base + 5, base + 6, P.gold); }
    if (m <= 3.2) {
      col(base + 6, base + 34, P.brass);
      if (m > 2.2) col(base + 14, base + 26, du > 2.2 && dv > 2.2 ? P.gold : P.teal);
    }
    if (m <= 3.9) { col(base + 12, base + 13, P.gold); col(base + 27, base + 28, P.gold); }
    if (m <= 4.6) { col(base + 34, base + 36, P.brassDk); col(base + 36, base + 37, P.gold); }
  }
  lantern(s, g, cx, cz, base + 37, 10, 3.2);
}

function buildUp() {
  const s = sculpt(-48, 0, -48, 48, 96, 48), g = sculpt(-48, 0, -48, 48, 96, 48);
  const swC = swallow(0.5), swG = swallow(0.62);
  for (let z = -48; z < 48; z++) for (let x = -48; x < 48; x++) {
    const px = x + 0.5, pz = z + 0.5, dx = px - CX, dz = pz - CZ, r = Math.hypot(dx, dz), a = ang(dx, dz);
    const col = (y0, y1, c) => s.box(x, y0, z, x + 1, y1, z + 1, c);
    // ---- flared starter steps ----
    const [u, v] = uvOf(px, pz), k = starterAt(u, v);
    if (k >= 0) {
      const top = RISE * (k + 1), rr = u + R_IN;
      const nose = !inStarter(k, u, v + 1.5) || !inStarter(k, u - 1.5, v);
      const run = nose ? null : runnerTop(rr);
      col(0, top - RISE, P.marbleDk);
      col(top - RISE, top - 1, run || (runnerTop(rr) && !nose) ? P.crimsonDk : runnerTop(rr) ? P.crimsonDk : P.marbleMd);
      const back = k < 2 ? STARTERS[k + 1].D : 0;
      col(top - 1, top, run === P.crimson && v >= back && v < back + 1.4 ? P.brassLt : run ?? P.marble);
    }
    // ---- the curved flight ----
    if (inFlight(r, a)) {
      const i = Math.min(FLIGHT - 1, Math.floor((a - T0) / DT)), top = 32 + RISE * i, yn = yNose(a);
      const bot = Math.max(0, top - 26);
      if (r < R_IN + STR || r >= R_OUT - STR) {
        const yt = Math.min(96, Math.round(yn + 4));
        const inner = r < R_IN + STR, sb = inner ? Math.max(0, bot - 2) : Math.max(0, Math.round(yn - 30));
        col(sb, yt, P.stone);
        if (inner) col(yt - 6, yt - 4, P.teal);
        col(yt - 4, yt, P.marbleMd);
      } else {
        const backEdge = (T0 + (i + 1) * DT - a) * r < 1.4;
        const run = runnerTop(r);
        col(bot, top - RISE, P.stoneLt);
        col(Math.max(bot, top - RISE), top - 1, run ? P.crimsonDk : P.marbleMd);
        col(top - 1, top, run === P.crimson && backEdge ? P.brassLt : run ?? P.marble);
      }
    }
    // ---- gallery landing (y = 96) ----
    if (inGallery(px, pz)) {
      const front = pz > GALLERY_Z - 3;
      col(88, 95, P.stoneLt);
      col(88, 89, P.stone);
      const inset = pz > GALLERY_Z - 7 || px > 41 || pz < -42 || (px - CX) * T1DIR[0] + (pz - CZ) * T1DIR[1] < 5;
      const band = !inset && (pz > GALLERY_Z - 9 || px > 39 || pz < -40 || (px - CX) * T1DIR[0] + (pz - CZ) * T1DIR[1] < 7);
      col(95, 96, front ? P.marbleMd : band ? P.tealMd : P.marble);
      if (front) { col(80, 88, P.teal); col(80, 82, P.gold); col(86, 87, P.gold); }
    }
  }
  // gallery fascia medallion with the gold swallow (faces +Z)
  for (let y = 76; y < 96; y++) for (let x = 16; x < 41; x++) {
    const dx = x + 0.5 - 28, dy = y + 0.5 - 86, d = Math.hypot(dx, dy);
    if (d > 9.4) continue;
    s.box(x, y, GALLERY_Z - 1, x + 1, y + 1, GALLERY_Z + 1, d > 8.2 ? P.gold : P.tealMd);
    if (swG(dx, dy)) s.box(x, y, GALLERY_Z, x + 1, y + 1, GALLERY_Z + 2, P.gold);
  }
  // gallery columns: stone base, marble shaft, gilded capital
  for (const [gx, gz] of GCOLS) for (let z = gz - 5; z < gz + 5; z++) for (let x = gx - 5; x < gx + 5; x++) {
    const d = Math.hypot(x + 0.5 - gx, z + 0.5 - gz), m = Math.max(Math.abs(x + 0.5 - gx), Math.abs(z + 0.5 - gz));
    if (m <= 3.6) { s.box(x, 0, z, x + 1, 4, z + 1, P.stone); s.box(x, 4, z, x + 1, 5, z + 1, P.stoneLt); }
    if (d <= 2.4) s.box(x, 5, z, x + 1, 82, z + 1, P.marble);
    if (d <= 2.9) s.box(x, 5, z, x + 1, 7, z + 1, P.marbleMd);
    if (m <= 2.6) s.box(x, 80, z, x + 1, 84, z + 1, P.brass);
    if (m <= 3.6) s.box(x, 84, z, x + 1, 88, z + 1, P.gold);
  }
  // ---- core column ----
  for (let z = CZ - 11; z < CZ + 11; z++) for (let x = CX - 11; x < CX + 11; x++) {
    const dx = x + 0.5 - CX, dz = z + 0.5 - CZ, d = Math.hypot(dx, dz);
    const oct = Math.max(Math.abs(dx), Math.abs(dz), (Math.abs(dx) + Math.abs(dz)) * 0.72);
    const col = (y0, y1, c) => s.box(x, y0, z, x + 1, y1, z + 1, c);
    if (oct <= 9.6) { col(0, 5, P.stone); col(5, 6, P.stoneLt); }
    if (oct <= 8.2) { col(6, 8, P.marbleMd); }
    if (d <= 6.5) {
      col(8, 84, P.marble);
      for (const by of [30, 62]) { col(by, by + 2, P.marbleMd); }
      col(70, 72, P.teal); col(72, 73, P.gold);
    }
    if (d <= 7.4) col(84, 88, P.brass);
    if (d <= 8.4) { col(88, 90, P.teal); col(90, 92, P.brass); }
    if (d <= 9.4) col(92, 96, P.gold);
  }
  // core medallion (front, +Z): teal disc, gold rim, raised gold swallow
  for (let y = 38; y < 58; y++) for (let x = CX - 9; x < CX + 9; x++) {
    const dx = x + 0.5 - CX, dy = y + 0.5 - 48, d = Math.hypot(dx, dy);
    if (d > 8.2) continue;
    s.box(x, y, CZ + 5, x + 1, y + 1, CZ + 8, d > 7 ? P.gold : P.teal);
    if (swC(dx, dy)) s.box(x, y, CZ + 7, x + 1, y + 1, CZ + 9, P.gold);
  }
  // bracket lantern on the core, facing the hall (+X +Z)
  {
    const [lx, lz] = polar(12, 45 * D2R);
    for (let t = 0; t <= 1.001; t += 0.05) { const [bx, bz] = polar(6 + t * 6, 45 * D2R); s.box(Math.floor(bx), 74, Math.floor(bz), Math.floor(bx) + 1, 76, Math.floor(bz) + 1, P.brassDk); }
    s.box(Math.floor(lx), 70, Math.floor(lz), Math.floor(lx) + 1, 74, Math.floor(lz) + 1, P.brassDk);
    lantern(s, g, lx, lz, 60, 9, 3);
  }
  // ---- handrails (flight + down over the starters) and balusters ----
  for (let z = -48; z < 48; z++) for (let x = -48; x < 48; x++) {
    const px = x + 0.5, pz = z + 0.5, dx = px - CX, dz = pz - CZ, r = Math.hypot(dx, dz), a = ang(dx, dz);
    const rail = (yr) => s.box(x, yr - 3, z, x + 1, yr, z + 1, P.darkWood);
    if (a >= T0 && a < T1 && (Math.abs(r - RAIL_IN) < 1.6 || Math.abs(r - RAIL_OUT) < 1.6)) rail(Math.min(96, Math.round(yNose(a) + 32)));
    const [u, v] = uvOf(px, pz);
    if (v >= 0 && v < NEWEL_V && RAILS_U.some((ru) => Math.abs(u - ru) < 1.6)) rail(Math.round(64 - 0.8 * v));
  }
  for (const rc of [R_IN + 1.25, R_OUT - 1.25]) {   // balusters sit just outside the rail centre: bulbs stay over the stringer
    const n = Math.max(3, Math.round((T1 - T0) * rc / 7));
    for (let i = 0; i < n; i++) {
      const a = T0 + (i + 0.5) * (T1 - T0) / n, [bx, bz] = polar(rc, a);
      baluster(s, bx, bz, Math.round(yNose(a) + 4), Math.min(96, Math.round(yNose(a) + 32)) - 3);
    }
  }
  for (const ru of [0.75, R_OUT - R_IN - 0.75]) for (const bv of [6, 13, 19]) {
    const [bx, bz] = fromUV(ru, bv), k = starterAt(ru, bv);
    baluster(s, bx, bz, RISE * (k + 1), Math.round(64 - 0.8 * bv) - 3);
  }
  for (const nu of NEWELS_U) newel(s, g, nu, NEWEL_V, RISE);
  return { s, g };
}

function buildDown() {
  const H = 28, s = sculpt(-48, 0, -48, 48, H, 48), g = sculpt(-48, 0, -48, 48, H, 48);

  for (let z = -48; z < 48; z++) for (let x = -48; x < 48; x++) {
    const px = x + 0.5, pz = z + 0.5, dx = px - CX, dz = pz - CZ, r = Math.hypot(dx, dz), a = ang(dx, dz);
    const col = (y0, y1, c) => s.box(x, y0, z, x + 1, y1, z + 1, c);
    const edgeX = px > 45 && pz > GALLERY_Z, edgeW = px < -45, edgeZ = pz > 45;
    if (inGallery(px, pz)) {
      const border = pz > GALLERY_Z - 3 || Math.abs((px - CX) * T1DIR[0] + (pz - CZ) * T1DIR[1]) < 2;
      col(0, 1, P.stoneLt); col(1, 2, border ? P.marbleMd : P.marble);
      if (pz > GALLERY_Z - 3) col(2, 3, P.marbleMd);
      continue;
    }
    if (edgeX || edgeW || edgeZ) {
      const lip = (edgeX && px < 46) || (edgeW && px > -46) || (edgeZ && pz < 46);
      col(0, 2, P.stone); col(2, 3, lip ? P.marbleLt : P.marble);
      continue;
    }
    if (pz < -45 && px < EXIT_POSTS[0] + 2) { col(0, 2, P.stone); col(2, 3, pz > -46 ? P.marbleLt : P.marble); continue; }   // -Z curb under the rail
    if (pz < -46) { col(0, 1, P.stone); col(1, 2, P.marble); continue; }   // -Z threshold, flush (the exit)
    col(0, 1, 'dark');
    if (inFlight(r, a)) {
      const i = Math.min(FLIGHT - 1, Math.floor((a - T0) / DT));
      const strg = r < R_IN + STR || r >= R_OUT - STR;
      const f = FLIGHT - 1 - i, run = runnerTop(r);
      const c = strg ? (f < 3 ? P.stoneLt : 'void') : run === P.runGold && f < 2 ? P.runGold : run ? `gwRunFade${f}` : `gwFade${f}`;
      col(0, f < 2 ? 2 : 1, c);
    }
  }
  // the dark rim just inside the curb
  for (let z = -46; z < 46; z++) for (let x = -45; x < 45; x++) {
    const px = x + 0.5, pz = z + 0.5;
    if (inGallery(px, pz)) continue;
    if (px < -43.5 || px > 43.5 || pz > 43.5) if (!s.at(x, 1, z)) s.box(x, 0, z, x + 1, 1, z + 1, 'void');
  }
  // core column rising out of the well: marble shaft, gilt capital, lantern finial
  for (let z = CZ - 10; z < CZ + 10; z++) for (let x = CX - 10; x < CX + 10; x++) {
    const d = Math.hypot(x + 0.5 - CX, z + 0.5 - CZ), col = (y0, y1, c) => s.box(x, y0, z, x + 1, y1, z + 1, c);
    if (d <= 6.5) { col(0, 11, P.marble); col(5, 7, P.teal); col(7, 8, P.gold); }
    for (let y = 11; y < 16; y++) if (d <= 6.5 + (y - 11) * 0.5) col(y, y + 1, y >= 14 ? P.gold : P.brass);
  }
  lantern(s, g, CX, CZ, 16, 6, 3.4, H);
  // balustrade: +Z, -X, +X (to the gallery front) and along the gallery front; open on -Z
  const runs = [
    { from: [-45.5, 45.5], to: [45.5, 45.5] },
    { from: [-45.5, -45.5], to: [-45.5, 45.5] },
    { from: [45.5, GALLERY_Z - 1.5], to: [45.5, 45.5] },
    { from: [10.5, GALLERY_Z - 1.5], to: [45.5, GALLERY_Z - 1.5] },
    { from: [-45.5, -45.5], to: [EXIT_POSTS[0], -45.5] },
  ];
  const posts = new Map();
  for (const { from, to } of runs) {
    const L = Math.hypot(to[0] - from[0], to[1] - from[1]), ux = (to[0] - from[0]) / L, uz = (to[1] - from[1]) / L;
    for (let t = 0; t <= L; t += 0.5) {
      const x = Math.floor(from[0] + ux * t), z = Math.floor(from[1] + uz * t);
      s.box(x - (uz ? 1 : 0), 22, z - (ux ? 1 : 0), x + 1 + (uz ? 1 : 0), 24, z + 1 + (ux ? 1 : 0), P.darkWood);
      s.box(x - (uz ? 1 : 0), 24, z - (ux ? 1 : 0), x + 1 + (uz ? 1 : 0), 25, z + 1 + (ux ? 1 : 0), P.wood);
      s.box(x, 3, z, x + 1, 4, z + 1, P.marbleMd);
    }
    const n = Math.round(L / 8);
    for (let i = 0; i <= n; i++) {
      const bx = from[0] + ux * L * i / n, bz = from[1] + uz * L * i / n;
      if (i % 3 === 0 || i === n) posts.set(Math.round(bx) + ',' + Math.round(bz), [bx, bz]);
      else baluster(s, bx + 0.5, bz + 0.5, 4, 22);
    }
  }
  posts.set('exit-far', [EXIT_POSTS[1], -45.5]);
  const lamps = [[EXIT_POSTS[0], -45.5], [EXIT_POSTS[1], -45.5], [10.5, GALLERY_Z - 1.5]];
  for (const [bx, bz] of posts.values()) {
    const x0 = Math.floor(bx), z0 = Math.floor(bz), lamp = lamps.some(([lx, lz]) => Math.hypot(lx - bx, lz - bz) < 2);
    s.box(x0 - 2, 0, z0 - 2, x0 + 3, 4, z0 + 3, P.stone);
    s.box(x0 - 1, 4, z0 - 1, x0 + 2, lamp ? 16 : 22, z0 + 2, lamp ? P.brass : P.marble);
    if (lamp) { s.box(x0 - 2, 8, z0 - 2, x0 + 3, 12, z0 + 2 + 1, P.teal); s.box(x0 - 2, 16, z0 - 2, x0 + 3, 17, z0 + 3, P.gold); lantern(s, g, x0 + 0.5, z0 + 0.5, 17, 7, 2.6, H); }
    else { s.box(x0 - 2, 22, z0 - 2, x0 + 3, 25, z0 + 3, P.marbleMd); s.box(x0 - 1, 25, z0 - 1, x0 + 2, 27, z0 + 2, P.brass); s.box(x0, 27, z0, x0 + 1, 28, z0 + 1, P.brassLt); }
  }
  return { s, g };
}

// climb line: three starters, eight curved treads on the walk line (r = 32), the gallery landing, the -Z exit
export function walkPath() {
  const path = [];
  for (const [i, v] of [25, 15, 5].entries()) { const [x, z] = fromUV(R_WALK - R_IN, v); path.push([x, RISE * (i + 1), z]); }
  for (let i = 0; i < FLIGHT; i++) { const [x, z] = polar(R_WALK, T0 + (i + 0.5) * DT); path.push([x, 32 + RISE * i, z]); }
  const [lx, lz] = polar(R_WALK, T1 + 8 * D2R);
  path.push([lx, 96, lz], [36, 96, -46]);
  return path.map((p) => p.map((n) => Math.round(n * 10) / 10));
}

export function build({ up = true } = {}) {
  const { s, g } = up ? buildUp() : buildDown();
  return {
    body: { grid: s.grid, min: s.min }, glow: { grid: g.grid, min: g.min },
    ramps: RAMPS, footprint: [3, 3], scale: VOXEL, entry: '+z', exit: '-z', path: walkPath(),
  };
}

export default { id: 'grand-winding', build };
