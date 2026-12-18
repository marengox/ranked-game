// Staircase kit: L-shaped quarter-landing stair [2,3] (id 'l-shaped'). OWNER: stairs-art l-shaped (task 4090).
// Pure data (no three.js): sculpt volumes centred on the footprint, entry +Z at rot 0, exit -X (turn 'left') / +X ('right').
// Contract: .scratch/ranked-art/stairs/BRIEF.md and src/home/art/stairs/index.js.
//
// Geometry (turn 'left'; 'right' is the exact x mirror). 12 risers of 8 voxels.
//   lower flight  x 0..32,  z +48 -> -16: 7 treads (y 8..56), going 64/7 = 9.14, pitch 41.2 deg, riser 8 onto
//   landing       x 0..32,  z -16 -> -48: a flat quarter landing at y = 64 (a whole cell, no winders), then
//   upper flight  x 0 -> -32, z -48..-16: 3 treads (y 72, 80, 88), going 32/3 = 10.67, pitch 36.9 deg, riser 12 onto the
//                 upper floor (y 96) at the -X edge (the exit).
//   The front of the other column (x -32..0, z -16..48) stays open floor; the stair's sides facing it are closed
//   panelling (and a cupboard, or bookshelves in the 'library' finish, under the upper flight).
// Walk widths: lower/landing x 4..28, upper z -44..-20 (stringers and newels sit outside them).
// Rails are clipped to the storey (y <= 96): over the upper flight they flatten at the floor line, where the upstairs
// stairwell balustrade (up:false) takes over. The corner newel carries a lantern (glow) at y 85..92.
import { sculpt, hash } from '../lib/furniture-b.js';
import { VOXEL } from '../../../voxel/contract.js';

const COMMON = {
  brass: '#f2c14e', brassLt: '#ffe082', brassDk: '#b8862a',
  iron: '#3d4768', ironDk: '#2c3350',
  well: '#241c2e', wellRim: '#3d2f47',
  core: '#ffbb55', hot: '#ffec8f',
};
const FINISH = {
  // toGeometry lifts the TOP face of a '#hex' voxel towards grey (top = 0.647 * hex + ~107), so every top that must keep
  // its colour from the high camera is a named ramp (returned as data.ramps): tread tops, runner tops and their gold
  // edge. The stairwell uses the built-in 'dark' / 'void' / 'inkhair' / 'leather' ramps. run/runDk/edge: riser faces.
  oak: { dk: '#543326', md: '#754833', lt: '#c6874e', hi: '#dfa468', top: 'lsTreadOak', runTop: 'lsRunner', edgeTop: 'lsRunnerGold', run: '#a23644', runDk: '#7d2432', edge: '#ffb739' },
  library: { dk: '#3a2420', md: '#5a3828', lt: '#7a4e2e', hi: '#a06c42', top: 'lsTreadWalnut', runTop: 'lsRunnerViolet', edgeTop: 'lsRunnerGold', run: '#60438b', runDk: '#41325e', edge: '#ffb739' },
};
// named ramps [top, base, mid, shade, dark]: the top face renders exactly as given
export const RAMPS = {
  lsTreadOak: ['#d39556', '#c6874e', '#a86e3e', '#7a4e2e', '#2a1608'],
  lsTreadWalnut: ['#8e5c38', '#6e4428', '#5a3828', '#3a2420', '#140a06'],
  lsRunner: ['#c23a4e', '#a23644', '#8e2c3c', '#6e2030', '#2a0c12'],
  lsRunnerViolet: ['#6e4f9c', '#60438b', '#523a78', '#41325e', '#1a1226'],
  lsRunnerGold: ['#ffd25e', '#e09a2c', '#c9862a', '#9a5e1e', '#3a2208'],
};
const BOOKS = ['#7d2432', '#2f5e4a', '#41325e', '#a87a2a', '#3a4f7a', '#6b2f2f', '#5e7a3a', '#8a5a34'];

export const G1 = 64 / 7;      // lower going
export const G2 = 32 / 3;      // upper going
export const LANDING = 64;
const TOP = 96;

// ---- the left-turn plan (continuous centred voxel coordinates) ----
const region = (x, z) => (x > 0 && x < 32 ? (z > -16 && z < 48 ? 'L' : z > -48 && z < -16 ? 'D' : null)
  : x > -32 && x < 0 && z > -48 && z < -16 ? 'U' : null);
const treadL = (z) => 8 * (Math.floor((48 - z) / G1) + 1);
const treadU = (x) => LANDING + 8 * (Math.floor(-x / G2) + 1);
const tread = (x, z) => { const r = region(x, z); return r === 'L' ? treadL(z) : r === 'D' ? LANDING : r === 'U' ? treadU(x) : 0; };
const noseL = (z) => 8 + (48 - z) * 8 / G1;     // nose line of the lower flight (y at z)
const noseU = (x) => 72 + (-x) * 8 / G2;        // nose line of the upper flight (y at x)
// the tread in front of a stair column (the next lower step in the walking direction), for riser faces
const front = (x, z) => { const r = region(x, z); return r === 'L' ? tread(x, z + 1) : r === 'D' ? (region(x, z + 1) === 'L' ? tread(x, z + 1) : TOP) : r === 'U' ? tread(x + 1, z) : TOP; };
const runnerAt = (x, z) => { const r = region(x, z); return r === 'L' ? x > 9 && x < 23 : r === 'D' ? (x < 23 && z > -39 && (x > 9 || z < -25)) : r === 'U' ? z > -39 && z < -25 : false; };
const runnerEdge = (x, z) => runnerAt(x, z) && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => region(x + a, z + b) && !runnerAt(x + a, z + b));

export function climbPath() {
  const p = [];
  for (let i = 1; i <= 7; i++) p.push([16, 8 * i, +(48 - (i - 0.5) * G1).toFixed(2)]);
  p.push([16, LANDING, -32]);                                  // the quarter landing: turn to -X
  for (let j = 1; j <= 3; j++) p.push([+(-(j - 0.5) * G2).toFixed(2), LANDING + 8 * j, -32]);
  p.push([-32, TOP, -32]);                                      // the exit edge
  return p;
}

// ---- small drawing helpers ----
function post(s, x0, z0, n, y0, y1, F, { cap = true } = {}) {
  s.box(x0, y0, z0, x0 + n, y1, z0 + n, F.md);
  s.box(x0, y0, z0, x0 + n, y0 + 3, z0 + n, F.dk);
  s.box(x0, y1 - 4, z0, x0 + n, y1 - 2, z0 + n, F.hi);
  if (cap) { s.box(x0, y1 - 2, z0, x0 + n, y1, z0 + n, COMMON.brass); s.box(x0 + 1, y1, z0 + 1, x0 + n - 1, y1 + 1, z0 + n - 1, COMMON.brassLt); }
}
// a rail along z (fixed x range) or along x (fixed z range); top(uc) -> rail top (exclusive y)
function rail(s, axis, a0, a1, u0, u1, top, F) {
  for (let u = u0; u < u1; u++) {
    const t = Math.round(top(u + 0.5));
    for (let y = t - 3; y < t; y++) {
      const c = y === t - 1 ? F.hi : y === t - 2 ? F.lt : F.md;
      if (axis === 'z') s.box(a0, y, u, a1, y + 1, u + 1, c); else s.box(u, y, a0, u + 1, y + 1, a1, c);
    }
  }
}
function balusters(s, axis, a0, us, base, top, F) {
  for (const u of us) {
    const b = Math.round(base(u + 1)), t = Math.round(top(u + 1)) - 3;
    if (t <= b) continue;
    if (axis === 'z') { s.box(a0, b, u, a0 + 2, t, u + 2, F.md); s.box(a0, b + Math.floor((t - b) / 2), u, a0 + 2, b + Math.floor((t - b) / 2) + 1, u + 2, F.lt); }
    else { s.box(u, b, a0, u + 2, t, a0 + 2, F.md); s.box(u, b + Math.floor((t - b) / 2), a0, u + 2, b + Math.floor((t - b) / 2) + 1, a0 + 2, F.lt); }
  }
}
// inset raked panels on a face: axis 'x' = face normal along x (face voxel column x = f, behind = b), u runs along z
function panels(s, axis, f, b, bays, topLim, F, y0 = 5) {
  for (const [ua, ub] of bays) for (let u = ua; u < ub; u++) {
    const t = Math.floor(topLim(u + 0.5));
    if (t - y0 < 5) continue;
    for (let y = y0; y < t; y++) {
      const [fx, fz, bx, bz] = axis === 'x' ? [f, u, b, u] : [u, f, u, b];
      if (!s.at(fx, y, fz)) continue;
      s.dot(fx, y, fz, 0);
      s.dot(bx, y, bz, y === t - 1 ? F.dk : y === y0 ? F.hi : F.lt);
    }
  }
}

// the carved corner newel with its lantern; base at y0, lantern core volume into g
function cornerNewel(s, g, x0, z0, y0, shaftTop, F) {
  const n = 6, x1 = x0 + n, z1 = z0 + n;
  s.box(x0, y0, z0, x1, y0 + 6, z1, F.dk);                       // plinth
  s.box(x0, y0 + 5, z0, x1, y0 + 6, z1, F.hi);
  for (let y = y0 + 6; y < shaftTop; y++) for (let z = z0; z < z1; z++) for (let x = x0; x < x1; x++) {
    const corner = (x === x0 || x === x1 - 1) && (z === z0 || z === z1 - 1);
    if (corner) continue;                                          // chamfered shaft
    const flute = y > y0 + 10 && y < shaftTop - 8 && ((x === x0 || x === x1 - 1) && (z === z0 + 2 || z === z0 + 3) || (z === z0 || z === z1 - 1) && (x === x0 + 2 || x === x0 + 3));
    if (!flute) s.dot(x, y, z, F.md);
    else s.dot(x, y, z, 0);
    if (flute) s.dot(x + (x === x0 ? 1 : x === x1 - 1 ? -1 : 0), y, z + (z === z0 ? 1 : z === z1 - 1 ? -1 : 0), F.dk);
  }
  s.box(x0, y0 + 6, z0, x1, y0 + 9, z1, F.lt);                   // lower collar
  s.box(x0, shaftTop - 6, z0, x1, shaftTop - 3, z1, F.lt);       // upper collar
  s.box(x0, shaftTop - 3, z0, x1, shaftTop, z1, F.dk);
  const L = shaftTop;                                            // lantern
  s.box(x0, L, z0, x1, L + 1, z1, COMMON.brass);
  for (const [cx, cz] of [[x0, z0], [x1 - 1, z0], [x0, z1 - 1], [x1 - 1, z1 - 1]]) s.box(cx, L + 1, cz, cx + 1, L + 7, cz + 1, COMMON.iron);
  s.box(x0, L + 7, z0, x1, L + 8, z1, COMMON.brass);
  s.box(x0 + 1, L + 8, z0 + 1, x1 - 1, L + 9, z1 - 1, COMMON.brass);
  s.box(x0 + 2, L + 9, z0 + 2, x1 - 2, L + 11, z1 - 2, COMMON.brassLt);
  g.box(x0 + 1, L + 1, z0 + 1, x1 - 1, L + 7, z1 - 1, COMMON.core);
  g.box(x0 + 2, L + 2, z0 + 2, x1 - 2, L + 6, z1 - 2, COMMON.hot);
}

function buildUp(F, finish) {
  const s = sculpt(-32, 0, -48, 32, TOP, 48);
  const g = sculpt(-8, 0, -24, 8, TOP, -8);
  // 1. stair mass: treads, risers (light tread slab, shadow line under the nose)
  for (let z = -48; z < 48; z++) for (let x = -32; x < 32; x++) {
    const xc = x + 0.5, zc = z + 0.5, T = tread(xc, zc);
    if (!T) continue;
    const fr = front(xc, zc), run = runnerAt(xc, zc), edge = runnerEdge(xc, zc);
    for (let y = 0; y < T; y++) {
      const rel = T - 1 - y, riser = y >= fr;
      let c = rel === 0 ? F.top : rel === 1 ? F.lt : rel === 2 && riser ? F.dk : F.md;
      if (run && rel === 0) c = edge ? F.edgeTop : F.runTop;
      else if (run && riser && rel > 0) c = edge ? F.edge : rel === 2 ? F.runDk : F.run;
      s.dot(x, y, z, c);
    }
  }
  // brass stair rods at the back of each tread (not on the landing, not at the exit)
  for (let i = 1; i <= 7; i++) { const zb = 48 - i * G1, z = Math.floor(zb - 0.5) + 1; s.box(10, 8 * i, z, 23, 8 * i + 1, z + 1, COMMON.brass); }
  for (let j = 1; j <= 2; j++) { const xb = -j * G2, x = Math.floor(xb - 0.5) + 1; s.box(x, LANDING + 8 * j, -38, x + 1, LANDING + 8 * j + 1, -25, COMMON.brass); }

  // 2. closed stringers / fascia (top band light, then the spandrel frame)
  const strL = (zc) => Math.min(TOP, Math.floor(noseL(zc) + 3)), strU = (xc) => Math.min(TOP, Math.floor(noseU(xc) + 3));
  const band = (S, y) => { const d = S - 1 - y; return d === 0 ? F.hi : d === 1 ? F.lt : d === 8 ? F.dk : F.md; };
  for (let z = -16; z < 48; z++) { const S = strL(z + 0.5); for (let y = 0; y < S; y++) { const c = band(S, y); s.box(0, y, z, 4, y + 1, z + 1, c); s.box(28, y, z, 32, y + 1, z + 1, c); } }
  for (let x = -32; x < 0; x++) { const S = strU(x + 0.5); for (let y = 0; y < S; y++) { const c = band(S, y); s.box(x, y, -20, x + 1, y + 1, -16, c); s.box(x, y, -48, x + 1, y + 1, -44, c); } }
  for (let y = 0; y < 68; y++) { const c = band(68, y); s.box(28, y, -48, 32, y + 1, -16, c); s.box(0, y, -48, 32, y + 1, -44, c); }
  s.box(-32, 0, -48, 32, 3, -47, F.dk); s.box(-32, 0, -17, 0, 3, -16, F.dk);            // skirting
  s.box(0, 0, -16, 1, 3, 48, F.dk); s.box(31, 0, -48, 32, 3, 48, F.dk); s.box(-32, 0, -48, -31, 3, -16, F.dk);

  // 3. raked spandrel panels
  const limL = (zc) => strL(zc) - 9, limU = (xc) => strU(xc) - 9;
  const bL = [[-12, 1], [4, 17], [20, 33], [36, 44]];
  panels(s, 'x', 0, 1, bL, limL, F);
  panels(s, 'x', 31, 30, bL, limL, F);
  panels(s, 'x', 31, 30, [[-43, -32], [-29, -19]], () => 59, F);
  panels(s, 'z', -48, -47, [[2, 13], [16, 27], [-27, -16], [-13, -3]], (xc) => (xc > 0 ? 59 : limU(xc)), F);
  panels(s, 'x', -32, -31, [[-42, -33], [-31, -22]], () => 78, F);

  // 4. under the upper flight, facing the open floor: bookshelves (library) or a panelled cupboard (oak)
  if (finish === 'library') {
    s.box(-28, 5, -21, -4, 60, -16, 0);
    s.box(-28, 5, -22, -4, 60, -21, F.dk);                                // back
    for (const y of [5, 23, 41]) { s.box(-28, y, -21, -4, y + 2, -16, F.lt); s.box(-28, y + 1, -21, -4, y + 2, -16, F.hi); }
    s.box(-17, 5, -21, -15, 60, -16, F.md);                               // upright
    for (const [ya, yb] of [[7, 23], [25, 41], [43, 60]]) for (const [xa, xb] of [[-28, -17], [-15, -4]]) {
      let x = xa, k = 0;
      while (x < xb - 1) {
        const r = hash(x, ya, 7), w = r < 0.35 ? 2 : 3, h = Math.min(yb - ya - 2, 9 + Math.floor(hash(x, ya, 3) * 6));
        if (x + w > xb) break;
        if (hash(x, ya, 11) < 0.12 && k > 0) { x += 2; continue; }        // a gap now and then
        const c = BOOKS[Math.floor(hash(x, ya, 5) * BOOKS.length)];
        s.box(x, ya, -21, x + w, ya + h, -17, c);
        if (h > 10) s.box(x, ya + h - 3, -18, x + w, ya + h - 2, -17, F.edge);   // gilt band on the spine
        x += w; k++;
      }
    }
  } else {
    panels(s, 'z', -17, -18, [[-29, -25], [-6, -2]], limU, F);
    s.box(-23, 4, -17, -7, 50, -16, F.dk);                                // door frame shadow
    s.box(-22, 5, -17, -8, 49, -16, 0);
    s.box(-22, 5, -18, -8, 49, -17, F.md);                                // door leaf, recessed 1
    for (const [ya, yb] of [[9, 25], [29, 45]]) { s.box(-20, ya, -17, -10, yb, -16, F.lt); s.box(-20, yb - 1, -17, -10, yb, -16, F.hi); }
    s.box(-11, 26, -16, -9, 28, -15, COMMON.brass);                       // knob
    s.box(-11, 27, -16, -10, 28, -15, COMMON.brassLt);
  }

  // 5. balustrades: rail top 30 above the nose, clipped where it meets the lantern newel and the storey line
  const railLi = (zc) => Math.min(84, noseL(zc) + 30), railLo = (zc) => Math.min(92, noseL(zc) + 30);
  rail(s, 'z', 0, 4, -15, 44, railLi, F);
  rail(s, 'z', 28, 32, -44, 44, (zc) => (zc < -16 ? 92 : railLo(zc)), F);
  rail(s, 'x', -48, -44, 0, 28, () => 92, F);
  rail(s, 'x', -48, -44, -28, 0, (xc) => Math.min(95, 92 + (-xc) * 0.75), F);
  rail(s, 'x', -20, -16, -28, -1, (xc) => Math.min(95, 86 + (-xc) * 0.75), F);
  const zs = [40, 33, 26, 19, 12, 5, -2, -9];
  balusters(s, 'z', 1, zs, strL, railLi, F);
  balusters(s, 'z', 29, zs, strL, railLo, F);
  balusters(s, 'z', 29, [-23, -30, -37], () => 68, () => 92, F);
  balusters(s, 'x', -47, [5, 12, 19], () => 68, () => 92, F);
  balusters(s, 'x', -47, [-9, -16, -23], strU, (xc) => Math.min(95, 92 + (-xc) * 0.75), F);
  balusters(s, 'x', -19, [-8, -15, -22], strU, (xc) => Math.min(95, 86 + (-xc) * 0.75), F);

  // 6. newels: foot pair, landing corner, landing/upper junction, exit pair, and the carved lantern newel at the turn
  post(s, 0, 44, 4, 0, 44, F); post(s, 28, 44, 4, 0, 44, F);
  post(s, 28, -48, 4, 0, 95, F);
  post(s, -2, -48, 4, 0, 95, F);
  post(s, -32, -48, 4, 0, 95, F); post(s, -32, -20, 4, 0, 95, F);
  cornerNewel(s, g, -1, -21, 0, 85, F);
  return { body: s, glow: g };
}

function buildDown(F) {
  const H = 28;
  const s = sculpt(-32, 0, -48, 32, H, 48);
  const g = sculpt(-8, 0, -24, 8, H, -8);
  const inHole = (xc, zc) => region(xc, zc) !== null;
  // well and the top treads stepping down (y 1 layer, darker the deeper)
  for (let z = -48; z < 48; z++) for (let x = -32; x < 32; x++) {
    const xc = x + 0.5, zc = z + 0.5;
    if (!inHole(xc, zc)) continue;
    s.dot(x, 0, z, 'dark');
    // every tread drawn as a band: a lighter nose row, a body, a shadow row under the next riser up; all of it fades
    // with depth (k = 0 is the top tread at y 88, 3 the landing, 10 the first tread). Ramp keys only: a '#hex' top face
    // is lifted towards grey and would read as a pale floor, not a hole.
    const T = tread(xc, zc), k = (TOP - 8 - T) / 8, r = region(xc, zc);
    const nose = front(xc, zc) < T;
    const back = r === 'U' ? region(xc - 1, zc) === 'U' && tread(xc - 1, zc) !== T : r === 'L' ? tread(xc, zc - 1) !== T : r === 'D' ? region(xc - 1, zc) === 'U' : false;
    let c = k === 0 ? 'leather' : k === 1 ? 'inkhair' : k <= 4 ? 'void' : 'dark';
    if (nose) c = k <= 1 ? 'leather' : k <= 4 ? 'inkhair' : k <= 8 ? 'void' : 'dark';
    if (k === 0 && runnerAt(xc, zc) && !nose) c = runnerEdge(xc, zc) ? F.edgeTop : F.runTop;
    else if (k <= 2 && runnerAt(xc, zc) && !nose) c = 'void';
    if (back) c = k < 2 ? 'void' : 'dark';
    if (c !== 'dark') s.dot(x, 1, z, c);
  }
  // curb on every hole edge except the exit (-X edge of the back row), and an oak floor nose there
  const curb = [[29, -48, 32, 48], [0, 45, 32, 48], [0, -16, 3, 48], [-32, -19, 0, -16], [-32, -48, 32, -45]];
  for (const [x0, z0, x1, z1] of curb) { s.box(x0, 0, z0, x1, 2, z1, F.md); s.box(x0, 2, z0, x1, 3, z1, F.lt); }
  s.box(-32, 0, -45, -30, 2, -19, F.top);                                       // oak floor nose at the exit
  for (let z = -48; z < 48; z++) for (let x = -32; x < 32; x++) {                 // rim: the void line just inside the curb
    if (!region(x + 0.5, z + 0.5) || s.at(x, 0, z) !== 'dark') continue;
    if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => { const n = s.at(x + a, 0, z + b); return n && n !== 'dark' && s.at(x + a, 2, z + b); })) s.dot(x, 0, z, 'void');
  }
  // balustrade: rails y 21..24 on posts (top 28), balusters every 7
  const rails = [['z', 29, -48, 48], ['x', 45, 0, 32], ['z', 0, -16, 48], ['x', -19, -32, 0], ['x', -48, -32, 32]];
  for (const [axis, a, u0, u1] of rails) {
    rail(s, axis, a, a + 3, u0, u1, () => 24, F);
    const us = []; for (let u = u0 + 5; u < u1 - 3; u += 7) us.push(u);
    balusters(s, axis, a, us, () => 3, () => 21, F);
  }
  for (const [x, z] of [[28, 44], [28, -48], [28, 12], [28, -16], [0, 44], [-1, -2], [-32, -48], [-32, -20], [-2, -48], [12, -48], [-17, -20], [-17, -48], [13, 44]])
    post(s, x, z, 4, 0, 27, F);
  cornerNewel(s, g, -1, -21, 0, 17, F);
  return { body: s, glow: g };
}

function mirror(v) {
  if (!v) return v;
  const [x0, y0, z0] = v.min, { w, h, d } = v.grid;
  const out = sculpt(-(x0 + w), y0, z0, -x0, y0 + h, z0 + d);
  for (let z = 0; z < d; z++) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++)
    out.grid.v[(z * h + y) * w + (w - 1 - x)] = v.grid.v[(z * h + y) * w + x];
  return out;
}

export function build({ up = true, turn = 'left', finish = 'oak' } = {}) {
  const F = { ...COMMON, ...(FINISH[finish] ?? FINISH.oak) };
  const right = turn === 'right';
  let { body, glow } = up ? buildUp(F, finish) : buildDown(F);
  let path = climbPath();
  if (right) { body = mirror(body); glow = mirror(glow); path = path.map(([x, y, z]) => [x === 0 ? 0 : -x, y, z]); }
  const strip = (v) => (v ? { grid: v.grid, min: v.min } : undefined);
  return { body: strip(body), glow: strip(glow), ramps: RAMPS, footprint: [2, 3], scale: VOXEL, entry: '+z', exit: right ? '+x' : '-x', path };
}

export default { id: 'l-shaped', build };
