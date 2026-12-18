// Straight staircase flights for the staircase kit: a carved oak 1xN flight and a ceremonial 2xN flight, length 3..5
// cells, plus their upstairs stairwells. OWNER: stairs-straight (task 4089). Pure data, no three.js.
// Contract: .scratch/ranked-art/stairs/BRIEF.md / game/src/home/art/stairs/index.js.
//
// Coordinates: centred voxels (VOXEL = 1/32). x in [-w*16, w*16], z in [-d*16, d*16], y in [0, 96] up / [0, 28] down.
// rot 0: the bottom entry is the +Z edge (the player steps on walking towards -Z); the top exit is the -Z edge at y = 96.
// Layout: 12 risers of 8 voxels. A 2-voxel floor gap in front of the first riser (the bottom nose), 11 treads, then a
// 6-voxel flat top lip (tread 12, y = 96) on the -Z edge, so the run per tread is (d*32 - 8) / 11:
// length 3 -> 8 (45 deg), length 4 -> 10.9 (36 deg), length 5 -> 13.8 (30 deg).
// The flight is a closed box: panelled side walls (stringer + spandrel) down to the floor, a panelled back under the
// lip, treads as stepped blocks; hollow inside. Rails sit on the stringers, outside the walking width.
// Everything above y = 96 belongs to the upper floor's stairwell (up: false), whose side rails continue the handrails.
import { sculpt } from '../lib/furniture-b.js';
import { VOXEL } from '../../../voxel/contract.js';

const BASE = {
  dk: '#543326', md: '#754833', oak: '#c6874e', lt: '#dfa468', walnut: '#3a2420',
  // the runner and its gold edge are named custom ramps (returned as build().ramps): their top faces render exactly
  // as given, with no grey lift, so the treads read deep crimson from the diorama camera
  run: 'runner', runDk: 'runner', edge: 'runnerGold',
};
const RAMPS = {
  oak: {
    runner: ['#c23a4e', '#a23644', '#8e2c3c', '#6e2030', '#2a0c12'],
    runnerGold: ['#ffd25e', '#e09a2c', '#c9862a', '#9a5e1e', '#3a2208'],
  },
  library: {
    runner: ['#7a56b0', '#60438b', '#523a78', '#41325e', '#160f26'],
    runnerGold: ['#ffd25e', '#e09a2c', '#c9862a', '#9a5e1e', '#3a2208'],
  },
};
export const FINISHES = {
  oak: BASE,
  // scholarly walnut with a violet runner (matches the l-shaped 'library' finish)
  library: { ...BASE, dk: '#3a2420', md: '#543326', oak: '#7a4b30', lt: '#9a6440', walnut: '#2b1a18' },
};
const STONE = { dk: '#5d5360', md: '#847882', lt: '#a79ba2' };
const MARBLE = { lt: '#e9dfd2', md: '#cfc3b4' };
const BRASS = { dk: '#b8862e', md: '#f2c14e', lt: '#ffe082' };
const IRON = '#3d4768';
// The well, rim and treads fading into the hole use built-in ramp KEYS: toGeometry lifts the top face of a '#hex'
// voxel towards grey, so a dark hex would read grey from the diorama camera.
const WELL = 'dark', RIM = 'void', FADE1 = 'leather', FADE2 = 'inkhair';
const LAMP = { core: '#ffbb55', hot: '#ffec8f' };

export const RISERS = 12, RISE = 8, NOSE = 2, LIP = 6;

// The shared plan of a flight (also used by tests and the engine): tread k (1..12) spans z in [r[k+1], r[k]) with its
// top at y = 8k; tread 12 is the top lip, r[13] = -d*16.
export function layout(width = 1, length = 4) {
  width = width === 2 ? 2 : 1;
  length = Math.max(3, Math.min(5, Math.round(length) || 4));
  const W = width * 32, D = length * 32, run = (D - NOSE - LIP) / (RISERS - 1);
  const r = [];
  for (let k = 1; k <= RISERS; k++) r[k] = Math.round(D / 2 - NOSE - (k - 1) * run);
  r[RISERS + 1] = -D / 2;
  const half = width === 1 ? 12 : 24; // walking half width (treads x in [-half, half))
  const sw = width === 1 ? 4 : 7; // stringer thickness outside the walking width
  const runner = width === 1 ? 8 : 16; // runner half width
  // nose line: through the tread noses (y = 8 at z = r[1], rising 8 per run), flat at 96 over the lip
  const noseY = (z) => Math.max(8, Math.min(96, 8 + ((r[1] - z) * RISE) / run));
  const treadAt = (z) => { for (let k = 1; k <= RISERS; k++) if (z >= r[k + 1] && z < r[k]) return k; return 0; };
  const path = [];
  for (let k = 1; k <= RISERS; k++) path.push([0, k * RISE, (r[k] + r[k + 1]) / 2]);
  path.push([0, RISERS * RISE, -D / 2]);
  return { width, length, W, D, run, r, half, sw, runner, noseY, treadAt, path, pitch: (Math.atan2(RISE, run) * 180) / Math.PI };
}

export function build({ up = true, width = 1, length = 4, finish = 'oak' } = {}) {
  const L = layout(width, length);
  if (!FINISHES[finish]) finish = 'oak';
  const F = FINISHES[finish];
  const parts = up ? flight(L, F) : stairwell(L, F);
  return {
    ...parts,
    ramps: RAMPS[finish],
    footprint: [L.width, L.length],
    scale: VOXEL,
    entry: '+z',
    exit: '-z',
    path: L.path.map((p) => p.slice()),
    pitch: L.pitch,
    run: L.run,
  };
}

// ---- helpers ----
function tools(s) {
  // fill only inside a sub-box (sculpt.fill walks the whole grid)
  const region = (c, x0, y0, z0, x1, y1, z1, test) => {
    x0 = Math.floor(x0); y0 = Math.floor(y0); z0 = Math.floor(z0); x1 = Math.ceil(x1); y1 = Math.ceil(y1); z1 = Math.ceil(z1);
    for (let z = z0; z < z1; z++) for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++)
      if (!test || test(x + 0.5, y + 0.5, z + 0.5)) { const v = typeof c === 'function' ? c(x, y, z) : c; if (v !== null && v !== undefined) s.dot(x, y, z, v); }
  };
  // [a, b) on side s (+1: +X, -1: mirrored to -X)
  const side = (sg, a, b) => (sg > 0 ? [a, b] : [-b, -a]);
  return { region, side };
}

// ---- up: the flight ----
function flight(L, F) {
  const { W, D, r, half, sw, runner: R, noseY, width } = L;
  const s = sculpt(-W / 2, 0, -D / 2, W / 2, 96, D / 2);
  const g = width === 2 ? sculpt(-W / 2, 0, -D / 2, W / 2, 96, D / 2) : null;
  const { region, side } = tools(s);
  const wide = width === 2;

  // treads: stepped blocks 12 deep (hollow below), a 2-voxel nosing overhanging the riser by one voxel
  for (let k = 1; k <= RISERS; k++) {
    const top = k * RISE, z0 = r[k + 1], z1 = r[k];
    s.box(-half, Math.max(0, top - 12), z0, half, top, z1, F.md);
    s.box(-half, top - 1, z0, half, top, z1, F.oak); // tread top (toGeometry lifts top faces)
    s.box(-half, top - RISE, z1 - 1, half, top - 2, z1, F.md); // riser face
    s.box(-half, top - RISE, z1 - 1, half, top - RISE + 1, z1, F.dk); // shadow line at the foot of the riser
    if (k < RISERS || true) {
      s.box(-half, top - 2, z1, half, top, z1 + 1, F.oak); // nosing (front face)
      s.box(-half, top - 1, z1, half, top, z1 + 1, F.lt);
    }
  }
  // ceremonial starter (wide): tread 1 flares to the full width with bullnosed front corners
  if (wide) {
    const z0 = r[2], z1 = D / 2 - 1, rad = 7;
    const plan = (x, z) => {
      if (x < -W / 2 || x >= W / 2 || z < z0 || z >= z1) return false;
      const ax = Math.abs(x), cx = W / 2 - rad, cz = z1 - rad;
      return !(ax > cx && z > cz) || Math.hypot(ax - cx, z - cz) <= rad;
    };
    region(F.md, -W / 2, 0, z0, W / 2, 8, z1, (x, y, z) => plan(x, z));
    region((x, y, z) => (y === 7 ? (plan(x + 0.5, z + 1.5) ? F.lt : F.oak) : y === 0 ? F.dk : (plan(x + 0.5, z + 1.5) && plan(x + 1.5, z + 0.5) && plan(x - 0.5, z + 0.5) ? F.md : F.oak)), -W / 2, 0, z0, W / 2, 8, z1, (x, y, z) => plan(x, z));
  }
  // runner: crimson over treads, noses and risers, gold edges
  for (let k = 1; k <= RISERS; k++) {
    const top = k * RISE, z0 = r[k + 1], z1 = r[k];
    const zf = k === RISERS ? z0 : z0; // the lip runs to the -Z edge
    s.box(-R, top - 1, zf, R, top, z1 + 1, F.run);
    s.box(-R, top - 2, z1, R, top - 1, z1 + 1, F.runDk);
    s.box(-R, top - RISE + 1, z1 - 1, R, top - 2, z1, F.runDk);
    for (const x of [-R, R - 1]) {
      s.box(x, top - 1, z0, x + 1, top, z1 + 1, F.edge);
      s.box(x, top - RISE + 1, z1 - 1, x + 1, top - 1, z1 + 1, F.edge);
    }
    // brass stair rods against the next riser (wide flight)
    if (wide && k < RISERS) {
      s.box(-R - 1, top, z0, R + 1, top + 1, z0 + 1, BRASS.md);
      for (const x of [-R - 2, R + 1]) s.box(x, top, z0, x + 1, top + 2, z0 + 1, BRASS.lt);
    }
  }
  if (wide) { // runner also over the flared starter
    s.box(-R, 7, r[2], R, 8, D / 2 - 1, F.run);
    s.box(-R, 1, D / 2 - 2, R, 7, D / 2 - 1, F.runDk);
    for (const x of [-R, R - 1]) s.box(x, 1, r[2], x + 1, 8, D / 2 - 1, F.edge);
  }

  // side walls: closed stringer + panelled spandrel down to the floor, panels recessed one voxel
  const zFront = wide ? r[2] + 1 : r[1] + 1;
  const band = wide ? 14 : 12, P = wide ? 22 : 20, base = wide ? 6 : 4;
  const yTop = (z) => Math.min(96, Math.floor(noseY(Math.min(z + 0.5, r[1]))) + 4);
  // panels between stiles every P voxels, their tops following the stringer (sloped spandrel panels)
  const panelTop = (z) => yTop(z) - band - 2;
  const role = (y, z) => {
    const yT = yTop(z), yB = yT - band, t = zFront - 1 - z;
    if (y >= yT) return null;
    if (y === yT - 1) return 'cap';
    if (y >= yB) return wide && y === yT - 5 ? 'bead' : 'str';
    if (y < base) return 'skirt';
    if (t % P < 2 || z < -D / 2 + 2 || y === base) return 'frame';
    const pt = panelTop(z);
    if (y >= pt) return 'frame';
    if (pt > 56 && y >= 42 && y < 45) return 'frame';
    return 'panel';
  };
  for (const sg of [1, -1]) {
    const [x0, x1] = side(sg, half, half + sw);
    const outer = sg > 0 ? x1 - 1 : x0, inner2 = sg > 0 ? x1 - 2 : x0 + 1;
    for (let z = -D / 2; z < zFront; z++) {
      const yT = yTop(z);
      for (let y = 0; y < yT; y++) {
        const ro = role(y, z);
        if (!ro) continue;
        const body = F.md;
        s.box(x0, y, z, x1, y + 1, z + 1, body);
        let c;
        switch (ro) {
          case 'bead': c = BRASS.dk; break;
          case 'cap': c = F.oak; break;
          case 'str': c = F.md; break;
          case 'skirt': c = wide ? (y === base - 1 ? STONE.lt : STONE.md) : F.dk; break;
          case 'frame': c = F.md; break;
          default: c = 0;
        }
        if (ro === 'panel') {
          // recessed oak panel, lit along its lower edge (the outline/shadow darkens its top)
          const below = role(y - 1, z);
          s.dot(outer, y, z, 0);
          s.dot(inner2, y, z, below !== 'panel' ? F.lt : F.oak);
        } else s.dot(outer, y, z, c);
      }
    }
    // front end of the stringer: a darker end grain face
    s.box(x0, 0, zFront - 1, x1, yTop(zFront - 1) - 1, zFront, F.md);
  }
  // panelled back under the lip (only seen from -Z)
  {
    const z0 = -D / 2, yb = 96 - 12;
    s.box(-half, 0, z0, half, yb, z0 + 2, F.md);
    s.box(-half, 0, z0, half, 4, z0 + 1, F.dk);
    const n = wide ? 4 : 2, pw = (2 * half) / n;
    for (let i = 0; i < n; i++) {
      const xa = Math.round(-half + i * pw + 3), xb = Math.round(-half + (i + 1) * pw - 3);
      for (const [ya, yb2] of [[8, 42], [48, 80]]) {
        s.box(xa, ya, z0, xb, yb2, z0 + 1, 0);
        s.box(xa, ya, z0 + 1, xb, yb2, z0 + 2, F.oak);
        s.box(xa, yb2 - 1, z0 + 1, xb, yb2, z0 + 2, F.md);
      }
    }
  }

  // handrails, balusters, newels
  const railC = (z) => noseY(Math.min(z, r[1])) + 31; // centre of the handrail (top ~32 above the noses)
  const zEnd = r[1] - ((60 - 8) * L.run) / RISE; // upper post: where the rail top reaches ~92
  const zN = wide ? Math.round(r[2] + (D / 2 - 1 - r[2]) / 2) : r[1] - 1; // newel centre
  const rx = wide ? [25, 30] : [12, 16]; // handrail x span (+X side)
  const bx = wide ? [26, 29] : [13, 15]; // baluster core
  const nx = wide ? [25, 30] : [12, 16]; // newel post
  const nd = wide ? 5 : 4;
  const rTh = wide ? 2 : 1.5; // half height of the rail
  for (const sg of [1, -1]) {
    const [ra, rb] = side(sg, ...rx);
    region(wide ? F.md : F.oak,
      ra, 0, Math.floor(zEnd), rb, 96, zN + 1, (x, y, z) => Math.abs(y - railC(z)) <= rTh);
    // balusters every ~7 voxels between the newel and the upper post
    for (let zb = zN - 6; zb > zEnd + 3; zb -= wide ? 8 : 7) {
      const zi = Math.round(zb), y0 = yTop(zi), y1 = Math.floor(railC(zi + 1) - rTh);
      const [xa, xb] = side(sg, ...bx);
      s.box(xa, y0, zi, xb, y1, zi + (wide ? 3 : 2), F.md);
      if (wide) { // carved vase baluster: square block, belly, neck ring
        const [qa, qb] = side(sg, 25, 30), h = y1 - y0;
        s.box(qa, y0, zi - 1, qb, y0 + 3, zi + 4, F.dk);
        s.box(qa, y0 + 5, zi - 1, qb, y0 + Math.round(h * 0.5), zi + 4, F.oak); // belly
        s.box(qa, y0 + 5, zi - 1, qb, y0 + 6, zi + 4, F.dk);
        s.box(qa, y0 + Math.round(h * 0.62), zi - 1, qb, y0 + Math.round(h * 0.62) + 2, zi + 4, F.dk);
      } else {
        s.box(xa, y0, zi, xb, y0 + 2, zi + 2, F.dk);
        const [ca, cb] = side(sg, 12, 16);
        s.box(ca, y0 + 5, zi, cb, y0 + 7, zi + 2, F.oak); // turned collar
      }
    }
    // upper post (ends the handrail where it meets the upper floor at y = 96)
    {
      const [pa, pb] = side(sg, ...nx), z0 = Math.round(zEnd - nd / 2);
      s.box(pa, yTop(z0) - 1, z0, pb, 93, z0 + nd, F.md);
      s.box(pa, 90, z0, pb, 92, z0 + nd, F.dk);
      s.box(pa, 92, z0, pb, 96, z0 + nd, BRASS.md);
      s.box(pa, 95, z0, pb, 96, z0 + nd, BRASS.lt);
    }
    // newel at the foot (outside the walking width)
    const [pa, pb] = side(sg, ...nx), z0 = Math.round(zN - nd / 2 + 0.5), z1 = z0 + nd;
    if (wide) {
      // stone plinth on the starter, panelled oak newel, brass collar, a small lantern cap (glow)
      const [qa, qb] = side(sg, 24, 31);
      s.box(qa, 8, z0 - 1, qb, 15, z1 + 1, STONE.md);
      s.box(qa, 8, z0 - 1, qb, 9, z1 + 1, STONE.dk);
      s.box(qa, 14, z0 - 1, qb, 15, z1 + 1, STONE.lt);
      s.box(pa, 15, z0, pb, 50, z1, F.md);
      s.box(pa, 15, z0, pb, 18, z1, F.dk);
      // recessed carved panels on the outward faces
      const fx = sg > 0 ? pb - 1 : pa;
      s.box(fx, 21, z0 + 1, fx + 1, 44, z1 - 1, F.dk);
      s.box(pa + 1, 21, z1 - 1, pb - 1, 44, z1, F.dk);
      s.box(pa, 44, z0, pb, 46, z1, F.oak);
      s.box(pa - 1, 46, z0 - 1, pb + 1, 49, z1 + 1, F.dk);
      s.box(pa - 1, 48, z0 - 1, pb + 1, 49, z1 + 1, F.lt);
      // lantern: brass base, four corner posts, a hood and a finial; the glass core glows
      s.box(pa, 49, z0, pb, 51, z1, BRASS.dk);
      for (const xx of [pa, pb - 1]) for (const zz of [z0, z1 - 1]) s.box(xx, 51, zz, xx + 1, 57, zz + 1, BRASS.md);
      s.box(pa, 57, z0, pb, 59, z1, BRASS.md);
      s.box(pa + 1, 59, z0 + 1, pb - 1, 60, z1 - 1, BRASS.lt);
      s.box(pa + 2, 60, z0 + 2, pb - 2, 62, z1 - 2, BRASS.lt);
      g.box(pa + 1, 51, z0 + 1, pb - 1, 57, z1 - 1, LAMP.core);
      g.box(pa + 2, 52, z0 + 2, pb - 2, 56, z1 - 2, LAMP.hot);
    } else {
      s.box(pa, 0, z0, pb, 43, z1, F.md);
      s.box(pa, 0, z0, pb, 3, z1, F.dk);
      s.box(pa, 10, z0, pb, 12, z1, F.dk);
      s.box(pa, 38, z0, pb, 40, z1, F.dk);
      s.box(pa, 40, z0, pb, 43, z1, F.oak);
      s.box(pa, 42, z0, pb, 43, z1, F.lt);
      // small brass cap
      s.box(pa + 1, 43, z0 + 1, pb - 1, 45, z1 - 1, BRASS.md);
      s.box(pa + 1, 45, z0 + 1, pb - 1, 46, z1 - 1, BRASS.lt);
    }
  }
  return g ? { body: { grid: s.grid, min: s.min }, glow: { grid: g.grid, min: g.min } } : { body: { grid: s.grid, min: s.min } };
}

// ---- down: the upstairs stairwell ----
function stairwell(L, F) {
  const { W, D, r, half, runner: R, width } = L;
  const wide = width === 2;
  const s = sculpt(-W / 2, 0, -D / 2, W / 2, 28, D / 2);
  const g = wide ? sculpt(-W / 2, 0, -D / 2, W / 2, 28, D / 2) : null;
  const e = 3; // curb / rail band
  const ix0 = -W / 2 + e, ix1 = W / 2 - e, iz1 = D / 2 - e;
  // dark well over the opening, a rim just inside the curb
  s.box(ix0, 0, -D / 2, ix1, 2, iz1, WELL);
  s.box(ix0, 1, -D / 2, ix0 + 1, 2, iz1, RIM); s.box(ix1 - 1, 1, -D / 2, ix1, 2, iz1, RIM);
  s.box(ix0, 1, iz1 - 1, ix1, 2, iz1, RIM);
  // the top treads stepping down towards +Z, darker with depth (drawn flat at y 0..2)
  const wood = [F.oak, F.md, FADE1, FADE2, WELL];
  const runC = [F.run, F.runDk, FADE2, WELL, WELL];
  const edgeC = [F.edge, BRASS.dk, FADE1, FADE2, WELL];
  for (let i = 0; i < 5; i++) {
    const k = RISERS - i, z0 = r[k + 1], z1 = Math.min(r[k], iz1);
    if (z0 >= iz1) break;
    s.box(-half, 0, z0, half, 2, z1, wood[i]);
    s.box(-R, 1, z0, R, 2, z1, runC[i]);
    s.box(-R, 1, z0, -R + 1, 2, z1, edgeC[i]); s.box(R - 1, 1, z0, R, 2, z1, edgeC[i]);
    if (wide && i < 4) s.box(-R - 1, 1, z0, R + 1, 2, z0 + 1, i < 2 ? BRASS.md : BRASS.dk);
    // riser shadow: the drop at the front of each tread reads as a dark band on the tread below
    if (i < 4 && z1 < iz1) s.box(-half, 0, z1, half, 2, Math.min(z1 + 2, iz1), i < 1 ? FADE2 : WELL);
    // nosing lip one voxel proud on the top two steps
    if (i < 3 && z1 < iz1) { s.box(-half, 2, z1 - 1, half, 3, z1, [F.lt, F.oak, FADE1][i]); s.box(-R, 2, z1 - 1, R, 3, z1, [F.run, F.runDk, FADE2][i]); }
    // stringer tops beside the treads
    for (const xs of [[ix0, -half], [half, ix1]]) if (xs[1] > xs[0]) s.box(xs[0], 0, z0, xs[1], 2, z1, i < 1 ? F.md : i < 3 ? FADE1 : FADE2);
  }
  // curb on +X, -X and +Z (the -Z edge stays flush: the player steps on there)
  const cMain = wide ? STONE.md : F.md, cTop = wide ? MARBLE.md : F.oak;
  for (const [x0, x1, z0, z1] of [[-W / 2, ix0, -D / 2, D / 2], [ix1, W / 2, -D / 2, D / 2], [-W / 2, W / 2, iz1, D / 2]]) {
    s.box(x0, 0, z0, x1, 3, z1, cMain);
    s.box(x0, 2, z0, x1, 3, z1, cTop);
  }
  // balustrade on the curb: posts at the corners and every ~32 voxels, balusters every 7, a handrail at y ~24
  const railY = 21, postTop = wide ? 22 : 24;
  const post = (x0, z0, lantern) => {
    const n = 4;
    if (wide) {
      s.box(x0 - 1, 3, z0 - 1, x0 + n + 1, 7, z0 + n + 1, STONE.md);
      s.box(x0 - 1, 6, z0 - 1, x0 + n + 1, 7, z0 + n + 1, STONE.lt);
    }
    s.box(x0, 3, z0, x0 + n, postTop, z0 + n, F.md);
    s.box(x0, postTop - 2, z0, x0 + n, postTop, z0 + n, F.dk);
    if (lantern) {
      s.box(x0, postTop, z0, x0 + n, postTop + 1, z0 + n, BRASS.dk);
      for (const xx of [x0, x0 + n - 1]) for (const zz of [z0, z0 + n - 1]) s.box(xx, postTop + 1, zz, xx + 1, postTop + 5, zz + 1, BRASS.md);
      s.box(x0, postTop + 5, z0, x0 + n, postTop + 6, z0 + n, BRASS.md);
      s.box(x0 + 1, 27, z0 + 1, x0 + n - 1, 28, z0 + n - 1, BRASS.lt);
      g.box(x0 + 1, postTop + 1, z0 + 1, x0 + n - 1, postTop + 5, z0 + n - 1, LAMP.core);
    } else {
      s.box(x0 + 1, postTop, z0 + 1, x0 + n - 1, postTop + 2, z0 + n - 1, BRASS.md);
      s.box(x0 + 1, postTop + 2, z0 + 1, x0 + n - 1, postTop + 3, z0 + n - 1, BRASS.lt);
    }
  };
  // handrails
  const rail = (x0, z0, x1, z1) => {
    s.box(x0, railY, z0, x1, railY + 3, z1, F.md);
    s.box(x0, 3, z0, x1, 5, z1, F.md); // bottom rail on the curb
  };
  rail(-W / 2, -D / 2, -W / 2 + e, D / 2);
  rail(W / 2 - e, -D / 2, W / 2, D / 2);
  rail(-W / 2, D / 2 - e, W / 2, D / 2);
  // balusters
  const bal = (x, z) => {
    s.box(x, 5, z, x + 2, railY, z + 2, F.md);
    if (wide) s.box(x - (x < 0 ? 0 : 1), 10, z - 0, x + (x < 0 ? 3 : 2), 14, z + 2, F.oak);
  };
  for (let z = -D / 2 + 9; z < D / 2 - 7; z += 7) { bal(-W / 2 + 1, z); bal(W / 2 - 3, z); }
  for (let x = -W / 2 + 9; x < W / 2 - 7; x += 7) bal(x, D / 2 - 2);
  // posts last so they sit over the rails
  const cells = Math.round(D / 32);
  for (const xs of [-W / 2, W / 2 - 4]) {
    post(xs, D / 2 - 4, false);
    post(xs, -D / 2, wide);
    for (let i = 1; i < cells; i++) post(xs, Math.round(-D / 2 + i * 32 - 2), false);
  }
  if (wide) post(-2, D / 2 - 4, false);
  return g ? { body: { grid: s.grid, min: s.min }, glow: { grid: g.grid, min: g.min } } : { body: { grid: s.grid, min: s.min } };
}

function mixc(a, b, t = 0.5) {
  const p = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const x = p(a), y = p(b);
  return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('');
}

export const straight1 = { id: 'straight-1xN', build: (o = {}) => build({ ...o, width: 1 }) };
export const straight2 = { id: 'straight-2xN', build: (o = {}) => build({ ...o, width: 2 }) };
export default { id: 'straight', build };
