// The Phoenix (September, Volcanic cavern), voxel version: a firebird facing the viewer with a fan of
// flame feathers on each wing, a flame crest and a bronze beak. One tail plume per hero still to strike (3 plumes, the
// centre one goes last), and the wings lose a feather once a hero has struck.
//   3   full strength   2   same, one plume fewer, one wing feather fewer per side
//   1   hurt: dimmed and charred, wings droop to the sides, only the centre plume, feathers falling
//   0   beaten: the bird has burnt down to a mound of ash and cinders with a glowing egg in it (it will be reborn)
// Parts: body > head > crest; body > wingL/wingR > fL0..4 / fR0..4 (the feather fan); body > plume0..2; drop0..3 (falling
// feathers, hurt only); mound, egg, halo, ashF0..2, motes (the beaten look; hidden until the bird burns down).
// Clips: idle (hovers, wings breathe and fan, crest and plumes sway, embers), hit (recoil, wings snap, flash),
// attack (wings sweep up wide, then a dive forward with a flare), defeated (flares, the feathers burn away and drop,
// the ash mound rises and the egg appears; holds). Every state's model can play every clip.
import {
  RAMPS as R, sculpt, rig, Tube, Ell, Box, Q, hash3, mix,
  poser, light, flash, osc, pulse, seg, easeIn, easeOut, lerp, clamp01,
} from './lib/volcano.js';

const pal = (hurt) => ({ fireO: hurt ? R.fireOd : R.fireO, lava: hurt ? R.lavaD : R.lava, fireI: hurt ? R.fireId : R.fireI });
const SWEEP = 0.3;   // wings sweep back a little so they read as wings, not a flat fan

// A leaf-shaped feather in a plane: from S, direction `dir` (unit), width direction `p`, thickness direction `n`.
const Leaf3 = (S, dir, p, n, len, w, th) => (x, y, z) => {
  const rx = x - S[0], ry = y - S[1], rz = z - S[2];
  const u = rx * dir[0] + ry * dir[1] + rz * dir[2];
  if (u < -0.5 || u > len) return false;
  const t = Math.max(0, u / len), hw = w * Math.sin(Math.min(1, t * 1.08 + 0.1) * Math.PI) ** 0.75 * (1 - 0.2 * t) + (t < 0.1 ? w * 0.5 : 0);
  const v = rx * p[0] + ry * p[1] + rz * p[2], q = rx * n[0] + ry * n[1] + rz * n[2];
  return Math.abs(v) <= hw && Math.abs(q) <= th * (1 - 0.3 * Math.abs(v) / (hw + 1e-6));
};
// direction frames of a wing plane for side sg and in-plane angle (degrees above horizontal-outward)
function frame(sg, deg) {
  const c = Math.cos(SWEEP), s = Math.sin(SWEEP), th = deg * Math.PI / 180;
  const d0 = [sg * c, 0, -s], n = [s, 0, sg * c];
  return { dir: [Math.cos(th) * d0[0], Math.sin(th), Math.cos(th) * d0[2]], p: [-Math.sin(th) * d0[0], Math.cos(th), -Math.sin(th) * d0[2]], n };
}

function bird(lit, hurt) {
  const r = rig(), P = pal(hurt);
  // ---- body: an upright flame oval, glowing belly
  const bo = sculpt([-10, 7, -9], [10, 33, 9]);
  bo.fill(Q(Ell(0, 20, 0, 7.8, 11.5, 6.8), 2), P.fireO[2]);
  bo.fill(Q(Ell(0, 19.5, 4.2, 5.0, 8.6, 3.2), 2), P.fireO[1]);
  bo.fill(Q(Ell(0, 19.8, 5.4, 2.9, 6, 2.0), 2), P.lava[1]);
  bo.fill(Q(Ell(0, 20.2, 6.4, 1.6, 4, 1.0), 2), P.fireI[1]);
  // layered breast feathers: scalloped rows on the front
  bo.tint((x, y, z) => z > 3 && Math.floor(y) % 4 === 0 && Math.abs(x) < 6.5 && Math.abs(x) > 2.6, P.fireO[3]);
  r.add('body', bo, [0, 20, 0]);

  // ---- head, beak, eyes, crest
  const he = sculpt([-8, 28, -6], [8, 42, 17]);
  he.fill(Ell(0, 34.2, 2.2, 5.6, 5.4, 5.2), P.fireO[1]);
  he.fill(Ell(0, 33.6, 5.0, 3.9, 3.6, 2.6), P.lava[2]);
  he.fill(Tube([[0, 33.4, 6.5], [0, 32.6, 12]], [2.3, 0.4]), '#d89a4a');             // beak (bronze)
  he.fill(Tube([[0, 32.3, 6.5], [0, 31.7, 10]], [1.3, 0.3]), '#a8682a');             // lower beak
  for (const sg of [1, -1]) {                                                          // eyes: white with a dark pupil
    const x = sg > 0 ? 3.0 : -4.4;
    he.fill(Box(x, 34.4, 4.2, x + 1.4, 36.2, 6.4), '#ffffff');
    he.dot(sg > 0 ? 4.0 : -4.0, 35, 5.6, '#2a0602'); he.dot(sg > 0 ? 4.0 : -4.0, 34, 5.6, '#2a0602');
  }
  r.add('head', he, [0, 29.5, 1], 'body');
  const cr = sculpt([-12, 36, -8], [12, 54, 5]);
  const tongues = [
    [[[0, 38.5, 0.5], [0, 45, -1.5], [0, 51.5, -3.5]], [3.0, 1.9, 0.25]],
    [[[2.4, 38.5, 0.5], [5.5, 44, -1.5], [8, 48.5, -3.5]], [2.1, 1.3, 0.25]],
    [[[-2.4, 38.5, 0.5], [-5.5, 44, -1.5], [-8, 48.5, -3.5]], [2.1, 1.3, 0.25]],
    [[[1, 38.5, 0.5], [2.6, 42, -2], [3.6, 45.5, -4.5]], [1.6, 1.0, 0.2]],
    [[[-1, 38.5, 0.5], [-2.6, 42, -2], [-3.6, 45.5, -4.5]], [1.6, 1.0, 0.2]],
  ];
  const layer = (k) => (x, y, z) => tongues.some(([pp, w]) => Tube(pp, w.map((v) => v * k))(x, y, z));
  cr.fill(layer(1), P.fireO[1]); cr.fill(layer(0.6), P.lava[1]); cr.fill(layer(0.28), P.fireI[1]);
  r.add('crest', cr, [0, 38, 0.5], 'head');

  // ---- wings: a shoulder tuft with a fan of five flame feathers (angles/lengths from the 2D art)
  const angs = hurt ? { L: [-2, -17, -32], R: [-2, -17, -32] } : { L: [12, 31, 51, 71, 88], R: [12, 31, 51, 71, 88] };
  const lens = hurt ? { L: [19, 19, 16], R: [13, 12, 9] } : { L: [23, 25, 25, 23.5, 19], R: [23, 25, 25, 23.5, 19] };
  for (const [sg, side] of [[1, 'L'], [-1, 'R']]) {
    const S = [sg * 6.5, 26.5, 0];
    const tuft = sculpt([S[0] - 6, S[1] - 6, -6], [S[0] + 6, S[1] + 6, 6]);
    tuft.fill(Ell(S[0], S[1], 0, 5.2, 5.4, 4.2), P.fireO[2]); tuft.fill(Ell(S[0] + sg * 0.5, S[1], 1.2, 3.2, 3.6, 2.6), P.fireO[1]);
    r.add('wing' + side, tuft, S, 'body');
    let list = angs[side].map((a, i) => [a, lens[side][i], i]);
    if (!hurt && lit < 3) list = list.slice(0, 4);   // one fewer wing feather per side once a hero has struck
    for (const [a, len, i] of list) {
      const { dir, p, n } = frame(sg, a), L = len + 5;
      const sc = sculpt([S[0] - L, S[1] - L, S[2] - L], [S[0] + L, S[1] + L, S[2] + L]);
      const w = hurt ? 3.0 : 3.9, test = Leaf3(S, dir, p, n, len, w, 1.1);
      sc.fill(test, (x, y, z) => {
        const rx = x - S[0], ry = y - S[1], rz = z - S[2], u = (rx * dir[0] + ry * dir[1] + rz * dir[2]) / len, v = Math.abs(rx * p[0] + ry * p[1] + rz * p[2]);
        const hw = w * Math.sin(Math.min(1, u * 1.08 + 0.1) * Math.PI) ** 0.75;
        const e = v / (hw + 1e-6);
        if (u > 0.12 && u < 0.72 && e < 0.26) return P.fireI[1];
        if (u > 0.06 && u < 0.88 && e < 0.58) return P.lava[1];
        if (u > 0.04 && u < 0.9 && e < 0.8) return P.fireO[1];
        return P.fireO[2];
      });
      r.add('f' + side + i, sc, S, 'wing' + side);
    }
  }

  // ---- tail plumes (the health): centre one goes last
  const plumes = [
    [[[0, 12, -2], [0, 6.5, -4.5], [0, 1, -9]], [3.8, 2.9, 0.4]],
    [[[2, 12, -2], [6.5, 6.5, -4], [11, 1, -6.5]], [3.0, 2.3, 0.4]],
    [[[-2, 12, -2], [-6.5, 6.5, -4], [-11, 1, -6.5]], [3.0, 2.3, 0.4]],
  ];
  plumes.forEach(([pts, w], i) => {
    if (i >= lit) return;
    const sc = sculpt([-16, 0, -13], [16, 15, 2]);
    sc.fill(Tube(pts, w), P.fireO[1]); sc.fill(Tube(pts, w.map((v) => v * 0.55)), P.lava[1]);
    r.add('plume' + i, sc, [0, 12, -2], 'body');
  });

  // ---- falling feathers (hurt): small drifting leaves
  if (hurt) {
    for (let i = 0; i < 4; i++) {
      const sc = sculpt([-6, -6, -4], [6, 6, 4]), { dir, p, n } = frame(1, 40 + i * 12);
      sc.fill(Leaf3([-3, -3, 0], dir, p, n, 8, 2, 0.9), (x, y, z) => (Math.abs(x - y) < 1.2 ? '#ffb02e' : '#e0702a'));
      r.add('drop' + i, sc, [0, 0, 0]);
    }
  }
  return r;
}

// the beaten look: ash mound + egg + halo + charred feathers + rising embers (built once per model, hidden until needed)
function ashes() {
  const r = rig();
  const mo = sculpt([-28, 0, -20], [28, 12, 20]);
  mo.fill(Q(Ell(0, 0, 0, 26, 8, 17), 2), R.cinder);
  mo.tint((x, y, z) => hash3(Math.floor(x), Math.floor(y), Math.floor(z), 3) < 0.13, (x, y, z) => (hash3(Math.floor(x), Math.floor(y), Math.floor(z), 4) < 0.55 ? '#cfc2c6' : '#7a6a72'));
  mo.tint((x, y, z) => hash3(Math.floor(x), Math.floor(y), Math.floor(z), 5) < 0.07 && y > 2, (x, y, z) => (hash3(Math.floor(x), Math.floor(y), Math.floor(z), 6) < 0.5 ? '#ff7a1f' : '#ffc23a'));
  r.add('mound', mo, [0, 0, 0]);
  const eg = sculpt([-9, 6, -9], [9, 28, 9]);
  eg.fill(Ell(0, 15, 0, 6.6, 9.2, 6.6), R.lava[2]);
  eg.fill(Ell(0, 15.5, 1.2, 5.0, 7.6, 5.0), R.lava[1]);
  eg.fill(Ell(0, 16, 2.6, 3.0, 5.2, 3.2), R.fireI[1]);
  eg.fill(Ell(0, 16.4, 4.0, 1.5, 3.2, 1.6), '#ffffff');
  eg.tint((x, y, z) => y < 9, R.fireO[1]);
  r.add('egg', eg, [0, 15, 0]);
  const ha = sculpt([-15, 4, -2], [15, 30, 2]);
  ha.fill((x, y, z) => { const dx = x, dy = y - 17, rr = Math.hypot(dx, dy * 0.9), an = Math.atan2(dy, dx); return rr > 11 && rr < 12.6 && Math.sin(an * 7) > -0.2 && Math.abs(z) < 1.2 && y > 6; }, (x, y) => (y > 18 ? '#e0701c' : '#c4501a'));
  r.add('halo', ha, [0, 17, 0]);
  for (let i = 0; i < 3; i++) {
    const a = [-0.5, 0.35, 2.7][i], S = [[-17, 1, 11], [12, 1, 13], [-4, 1, 17]][i], dir = [Math.cos(a), 0, Math.sin(a)], p = [-Math.sin(a), 0, Math.cos(a)];
    const sc = sculpt([S[0] - 6, 0, S[2] - 6], [S[0] + 6, 6, S[2] + 6]), rr = [3.6, 3.0, 2.6][i];
    sc.fill((x, y, z) => ((x - S[0]) / rr) ** 2 + ((y - 0.5) / (rr * 0.65)) ** 2 + ((z - S[2]) / rr) ** 2 + (hash3(Math.floor(x), Math.floor(y), Math.floor(z), i) - 0.5) * 0.35 <= 1, (x, y, z) => (hash3(Math.floor(x), Math.floor(y), Math.floor(z), 2) < 0.12 ? '#ff7a1f' : '#54464e'));
    r.add('ashF' + i, sc, S);
  }
  for (let i = 0; i < 4; i++) {
    const sc = sculpt([-1, -1, -1], [2, 2, 2]);
    sc.fill(Box(-1, -1, -1, 1, 1, 1), ['#ffc23a', '#ff8a1f', '#fff2b0', '#ff5a14'][i]);
    r.add('mote' + i, sc, [0, 0, 0]);
  }
  return r;
}

const FEATH = (side) => [0, 1, 2, 3, 4].map((i) => 'f' + side + i);
const MOTES = [[-4, 0.0], [5, 0.7], [0, 1.4], [-7, 2.1]];

function build(lit) {
  const beaten = lit === 0, hurt = lit === 1;
  const root = rig();
  if (!beaten) Object.assign(root.parts, bird(lit, hurt).parts);
  Object.assign(root.parts, ashes().parts);
  const plumeNames = [0, 1, 2].map((i) => 'plume' + i);

  const animate = (parts, { clip, t, k = 0 }, { scale }) => {
    const S = poser(parts, scale), has = (n) => n in parts;
    const d = beaten ? 1 : clip === 'defeated' ? k : 0;
    const burn = seg(d, 0.18, 0.62), shown = d < 0.62 && !beaten;
    const flare = clip === 'defeated' ? pulse(d, 0, 0.3) : 0;
    const hover = osc(t, 1.9), flick = osc(t, 8.7) * 0.5 + osc(t, 12.9) * 0.5;
    let lungeX = 0, lungeZ = 0, headX = 0, wingUp = 0, wingBack = 0, flarePose = flare, recoil = 0, spread = 0;
    if (clip === 'hit') {
      const e = pulse(k, 0, 0.7), ee = pulse(k, 0, 0.2);
      lungeX = -0.3 * e; lungeZ = -2 * e; headX = -0.4 * e; wingUp = -0.5 * ee + 0.2 * e; flarePose = ee; spread = 0.1 * ee;
    } else if (clip === 'attack') {
      const wind = seg(k, 0, 0.36), strike = seg(k, 0.36, 0.5), back = seg(k, 0.6, 1), a = 1 - back;
      lungeX = (-0.22 * wind + 0.75 * strike) * a; lungeZ = (-2 * wind + 7 * strike) * a; headX = (-0.2 * wind + 0.5 * strike) * a;
      wingUp = (0.55 * wind - 0.9 * strike) * a; wingBack = 0.4 * strike * a; flarePose = (wind * 0.6 + strike) * a; spread = 0.12 * wind * a;
    } else if (clip === 'defeated' && !beaten) {
      const rise = seg(d, 0, 0.16) * (1 - seg(d, 0.16, 0.4));
      wingUp = 0.8 * rise; headX = -0.3 * rise; lungeX = -0.15 * rise;
    }
    const sink = easeIn(burn);
    // ---- the bird
    S('body', { p: [0, Math.max(0, 0.9 + 0.9 * hover) * (1 - burn) - sink * 17, lungeZ], r: [lungeX + (hurt ? 0.12 : 0) + 0.02 * osc(t, 1.3), 0.05 * osc(t, 0.8), 0.02 * osc(t, 1.1)], s: [1 - 0.5 * sink, 1 - 0.6 * sink, 1 - 0.5 * sink], hide: !shown });
    S('head', { s: 1.25, r: [headX + (hurt ? 0.25 : 0) + 0.04 * hover, 0.3 * osc(t, 0.7), 0.05 * osc(t, 0.9)] });
    S('crest', { r: [0.08 * flick, 0, 0.12 * osc(t, 3.1)], s: [1 + 0.04 * flick, (hurt ? 0.75 : 1) * (1 + 0.14 * flarePose + 0.06 * flick), 1 + 0.04 * flick] });
    for (const [sg, side] of [[1, 'L'], [-1, 'R']]) {
      const flap = 0.1 * osc(t, 2.2, side === 'L' ? 0 : 0.4) + wingUp * 0.5 - (hurt ? 0.12 : 0);
      S('wing' + side, { r: [0, sg * wingBack * 0.5, sg * flap] });
      FEATH(side).forEach((n, i) => {
        const fan = 0.06 * osc(t, 3.0, i * 0.6 + (side === 'L' ? 0 : 0.5)) + spread * (i - 2) * 0.4 + wingUp * (i - 2) * 0.12 + (hurt ? -0.05 : 0);
        const burnFall = burn * (1.2 + i * 0.15);                           // each feather burns away and swings down
        S(n, { r: [0, 0, sg * (fan - burnFall)], s: Math.max(0.001, 1 + 0.08 * flarePose - burn * 0.95), hide: !shown });
      });
    }
    S('wingL', { hide: !shown }); S('wingR', { hide: !shown });
    plumeNames.forEach((n, i) => S(n, { r: [0.08 * osc(t, 2.4, i * 1.1), 0, 0.12 * osc(t, 2.1, i) * (i ? 1 : 0.3) + (i === 1 ? 0.1 : i === 2 ? -0.1 : 0) * flarePose], s: [1, Math.max(0.01, 1 - burn), 1], hide: !shown }));
    // falling feathers (hurt)
    for (let i = 0; i < 4; i++) {
      const ph = ((t * 0.28 + i * 0.25) % 1), x0 = [-18, 17, -9, 11][i], z0 = [3, 5, 8, -3][i];
      S('drop' + i, { p: [x0 + 4 * Math.sin(ph * 9 + i), 40 - 38 * ph, z0], r: [ph * 4, ph * 3, Math.sin(ph * 8 + i) * 0.9], s: ph > 0.95 ? 0.01 : 1, hide: d > 0.2 });
    }
    // ---- light
    const heat = (hurt ? 0.4 : 0.8) * (1 - burn);
    light(parts, 'body', '#ff6a14', (0.38 + 0.08 * flick + 0.25 * flarePose) * heat);
    light(parts, 'head', '#ff8a1f', (0.34 + 0.2 * flarePose) * heat);
    light(parts, 'crest', '#ffa030', (0.55 + 0.1 * flick + 0.3 * flarePose) * heat);
    for (const side of ['L', 'R']) { light(parts, 'wing' + side, '#ff6a14', 0.4 * heat); FEATH(side).forEach((n) => light(parts, n, '#ff8a1f', (0.5 + 0.1 * flick + 0.3 * flarePose) * heat)); }
    plumeNames.forEach((n) => light(parts, n, '#ff8a1f', (0.5 + 0.1 * flick) * heat));
    for (let i = 0; i < 4; i++) light(parts, 'drop' + i, '#ff8a1f', 0.35);

    // ---- the ash mound, egg, halo, charred feathers, motes: rise as the bird burns down
    const rise = beaten ? 1 : seg(d, 0.36, 0.78), eggK = beaten ? 1 : seg(d, 0.62, 0.95), over = beaten ? 1 : 1 + 0.1 * Math.sin(clamp01((d - 0.5) / 0.32) * Math.PI);
    S('mound', { s: [Math.max(0.01, rise), Math.max(0.01, rise * over), Math.max(0.01, rise)], hide: rise < 0.02 });
    const eggPulse = 1 + 0.04 * osc(t, 2.2);
    S('egg', { p: [0, -9 * (1 - eggK), 0], s: Math.max(0.01, eggK * eggPulse), hide: eggK < 0.02 });
    S('halo', { r: [0, 0, t * 0.25], s: Math.max(0.01, eggK), hide: eggK < 0.1 });
    for (let i = 0; i < 3; i++) S('ashF' + i, { s: Math.max(0.01, seg(d, 0.35 + i * 0.06, 0.7 + i * 0.06) + (beaten ? 1 : 0)), p: [0, 6 * (1 - seg(d, 0.35 + i * 0.06, 0.7 + i * 0.06)), 0], hide: d < 0.35 && !beaten });
    MOTES.forEach(([x0, off], i) => {
      const ph = ((t * 0.35 + off * 0.3) % 1);
      S('mote' + i, { p: [x0 + 3 * Math.sin(ph * 6 + i), 20 + 26 * ph, 3 * Math.cos(ph * 5 + i)], s: Math.max(0.01, (1 - ph) * Math.min(1, eggK * 3)), hide: eggK < 0.4 });
      light(parts, 'mote' + i, '#ffc23a', 0.9);
    });
    light(parts, 'egg', '#ff9a30', (0.4 + 0.12 * osc(t, 2.2)) * eggK);
    light(parts, 'halo', '#ff8a1f', 0.8 * eggK);
    light(parts, 'mound', '#ff5a14', 0.12 + 0.05 * osc(t, 1.7));
    for (let i = 0; i < 3; i++) light(parts, 'ashF' + i, '#ff5a14', 0.1);
    const f = clip === 'defeated' && !beaten ? pulse(d, 0.1, 0.28) * 0.18 + pulse(d, 0.52, 0.68) * 0.2 : clip === 'hit' ? pulse(k, 0, 0.3) * 0.2 : 0;
    if (f > 0.001) flash(parts, f);
  };
  return { parts: root.parts, animate };
}

export default {
  id: 'phoenix',
  states: { 3: () => build(3), 2: () => build(2), 1: () => build(1), 0: () => build(0) },
  fx: { glow: '#ffc23a', particles: 'embers', float: true },
};
