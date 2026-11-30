// The Dragon (August, Volcanic cavern), voxel version: a compact magma dragon on a stacked coil, S-neck and horned head
// in front, wings behind, three back spines that stay lit per hero still to strike, ash rocks floating around it.
//   3, 2  full strength (2: one spine dark)   1  hurt: dim scales, right wing torn with stone patches, fire down to an ember
//   0     beaten: cooled to obsidian, slumped over its coil, head resting on it, wings folded, cracks still glowing
// Parts: coil > body > belly, spineA/B/C, neck1 > neck2 > head > jaw, eyes, fire; body > wingL > wingTipL (and R);
// coil > tail1 > tail2 > tail3; ash0..3 float. Every part has a stone twin ('x~') that takes over as the dragon cools
// (mid-way through `defeated`, or from the start in state 0). All states can play all clips.
// Clips: idle (breathes, head sways, wings and tail move, fire flickers), hit (head snaps back, wings flare, flash),
// attack (head rears, then lunges with a gout of fire), defeated (roars up, slumps, cools to obsidian, holds).
import {
  RAMPS as R, sculpt, rig, addTwins, Tube, Pyr, Flame, Ell, Box, OR, AND, NOT, hash3, Q,
  poser, light, flash, syncTwins, osc, pulse, seg, easeOut, easeIn, lerp, clamp01,
} from './lib/volcano.js';

// ---- palettes (2D: dragonArt's rp)
const SPINE_L = ['#ffd890', '#f0a030', '#c86a14', '#8a3a0a', '#2a0c04']; // the 2D dragon's spineL ramp
const LIVE = {
  scale: ['#d85a20', '#982a0e', '#721a08', '#4a0e04'], scaleB: ['#ee6c28', '#b83614', '#8e2410', '#5e1606'],
  belly: R.belly, spine: SPINE_L, wing: '#dc3e0e', wingHi: '#ee5a1c', bone: R.bone, rock: R.ash, glowCol: '#ff7a1f',
};
const HURT = {
  scale: ['#c0561e', '#92301a', '#6a1c0c', '#401006'], scaleB: ['#d06424', '#a03a1c', '#78220e', '#481208'],
  belly: ['#d8b070', '#c08430', '#a05a1c', '#703010'], spine: ['#d8a860', '#b87a28', '#8e5014', '#5e300a'], wing: '#a8300e', wingHi: '#bc3c14', bone: R.bone, rock: R.ash,
};
const STONE = { // obsidian: lilac-grey with a cool rim, like the 2D beaten art
  scale: ['#d0c4ea', '#7a6c94', '#54466c', '#34284c'], scaleB: ['#d8ccf0', '#8a7ca4', '#5e5078', '#3a2c4c'],
  belly: ['#c8b8e8', '#8e80a8', '#6a5c86', '#483c60'], spine: ['#8a7ca8', '#54466c', '#3a2c4c', '#241a38'], wing: '#6e5e8a', wingHi: '#8a7aa8', bone: ['#f0e8ff', '#cfc2e6', '#a898c0', '#6e5e8a'], rock: R.ash,
};
const SPINE_DARK = R.obs;
const CRACK = '#ff8a1f';

// bounding window around some points (plus padding): a Sculpt for them
const around = (pts, pad) => {
  const lo = [0, 1, 2].map((a) => Math.min(...pts.map((p) => p[a])) - pad), hi = [0, 1, 2].map((a) => Math.max(...pts.map((p) => p[a])) + pad);
  return sculpt(lo, hi);
};

function wingParts(r, pal, sg, side, torn, stone) {
  const S = [sg * 7.5, 25, -3], a = 0.28, c = Math.cos(a), s = Math.sin(a);
  const toModel = (u, v, w) => [S[0] + sg * c * u + s * w, S[1] + v, S[2] - s * u + sg * c * w];
  const uvw = (x, y, z) => { const dx = x - S[0], dz = z - S[2]; return [sg * c * dx - s * dz, y - S[1], s * dx + sg * c * dz]; };
  const full = [[0, 2], [15, 15], [34, 18], [29, 10], [33, 3], [26, -1], [25, -9], [18, -6], [14, -13], [4, -14], [0, -6]];
  const tornP = [[0, 2], [14, 14], [25, 16], [21, 10], [28, 7], [19, 1], [20, -7], [11, -6], [6, -11], [3, -9], [0, -6]];
  const poly = torn ? tornP : full, tips = torn ? [[25, 16], [28, 7], [20, -7], [6, -11]] : [[34, 18], [33, 3], [25, -9], [14, -13]], wrist = torn ? [14, 14] : [15, 15];
  const inPoly = (u, v) => { let ins = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if ((yi > v) !== (yj > v) && u < (xj - xi) * (v - yi) / (yj - yi) + xi) ins = !ins; } return ins; };
  const segDist = (u, v, [ax, ay], [bx, by]) => { const dx = bx - ax, dy = by - ay, t = clamp01(((u - ax) * dx + (v - ay) * dy) / (dx * dx + dy * dy)); return Math.hypot(u - ax - t * dx, v - ay - t * dy); };
  const corners = []; for (const u of [-2, 37]) for (const v of [-16, 20]) for (const w of [-2, 2]) corners.push(toModel(u, v, w));
  const mk = (u0, u1) => {
    const cs = []; for (const u of [u0, u1]) for (const v of [-16, 20]) for (const w of [-2, 2]) cs.push(toModel(u, v, w));
    const sc = around(cs, 1);
    sc.fill((x, y, z) => { const [u, v, w] = uvw(x, y, z); return u >= u0 && u < u1 && Math.abs(w) <= 0.9 && inPoly(u, v); }, (x, y, z) => {
      const [u, v] = uvw(x, y, z);
      if (segDist(u, v, [0, 2], wrist) < 1.15 || segDist(u, v, wrist, tips[0]) < 1.15) return stone ? pal.bone[1] : '#e8cfa0';          // the leading edge bone
      for (const t of tips) if (segDist(u, v, wrist, t) < 0.75) return stone ? '#3a2c4c' : '#701404';                                  // finger bones
      if (segDist(u, v, [1, -6], tips[3]) < 0.7) return stone ? '#3a2c4c' : '#701404';
      // hurt: stone patches on the torn wing
      if (torn && !stone && hash3(Math.floor(u / 3), Math.floor(v / 3), 3) < 0.28) return '#463a58';
      return v > 3 + u * 0.1 ? pal.wingHi : pal.wing;
    });
    return sc;
  };
  const inner = mk(-2, 15.5), tip = mk(15.5, 37);
  const sh = [S[0], S[1], S[2]], wr = toModel(wrist[0], wrist[1], 0);
  r.add('wing' + side, inner, sh, 'body');
  r.add('wingTip' + side, tip, wr, 'wing' + side);
}

function dragon(pal, mode) {
  const stone = mode === 'stone', hurt = mode === 'hurt';
  const r = rig();
  // ---- coil: two stacked rings of scales, solid
  const co = sculpt([-23, 0, -20], [23, 17, 20]);
  co.fill(Q(Ell(0, 5.2, 0, 21.5, 5.6, 18), 4), pal.scale);
  co.fill(Q(Ell(0, 11.2, -1.5, 16, 4.6, 13.5), 4), pal.scaleB);
  // belly scutes along the front of the coil
  co.tint((x, y, z) => z > 12 && Math.abs(x) < 6 && y < 8, (x, y, z) => (Math.floor(y / 2) % 2 ? pal.belly[1] : pal.belly[2]));
  if (!stone) co.tint((x, y, z) => hash3(Math.floor(x), Math.floor(y), Math.floor(z), 5) < (hurt ? 0.012 : 0.03), (x, y, z) => (hash3(Math.floor(x), Math.floor(y), Math.floor(z), 6) < 0.5 ? '#ff7a1f' : '#ffb02e'));
  else {
    co.stroke([[-14, 9, 11], [-8, 12, 8], [-4, 9, 10], [2, 12, 6]], CRACK, 0.8);
    co.stroke([[12, 6, 12], [16, 9, 6], [14, 12, 0]], CRACK, 0.8);
  }
  r.add('coil', co, [0, 0, 0]);

  // ---- chest / body
  const bo = sculpt([-12, 8, -12], [12, 28, 12]);
  bo.fill(Q(Q(Ell(0, 18, 0.5, 8.4, 10.5, 7.8), 3), 2, 'xz'), pal.scale);
  r.add('body', bo, [0, 12, 0], 'coil');
  const be = sculpt([-6, 9, 3], [6, 28, 11]);
  be.fill(Q(Ell(0, 18, 5.6, 4.2, 10, 3.4), 3), pal.belly);
  be.tint((x, y) => Math.floor(y) % 3 === 0, (x, y, z, c) => (stone ? '#34284c' : '#b04010'));
  if (stone) be.stroke([[-2, 12, 9], [1, 17, 9.5], [-1, 22, 9]], CRACK, 0.6);
  r.add('belly', be, [0, 18, 6], 'body');

  // ---- back spines (the health): amber when lit, obsidian when out
  const spines = [['spineA', [0, 28, -4], [0, 38, -9]], ['spineB', [0, 21, -7.5], [0, 29, -14.5]], ['spineC', [0, 13, -9.5], [0, 19, -17.5]]];
  spines.forEach(([name, a, b], i) => {
    const on = !stone && i < pal.lit;
    const ramp = on ? pal.spine : stone ? STONE.spine : SPINE_DARK;
    const sc = around([a, b], 3);
    sc.fill(Tube([a, b], [2.8, 0.3]), ramp);
    r.add(name, sc, a, 'body');
  });

  // ---- neck: three segments of an S, then the head
  const n1 = [[0, 25, 0], [0, 31, -1.5]], n2 = [[0, 31, -1.5], [0, 36, 6.5]];   // an S: back, then forward
  const nk1 = around(n1, 7); nk1.fill(Q(Q(Tube(n1, [5.2, 4.4]), 3), 2, 'xz'), pal.scale); r.add('neck1', nk1, [0, 25, 0], 'body');
  const nk2 = around(n2, 7); nk2.fill(Q(Q(Tube(n2, [4.6, 4.0]), 2), 2, 'xz'), pal.scaleB);
  nk2.tint((x, y, z) => z > 1 && Math.floor(y) % 2 === 0 && Math.abs(x) < 2.2, (x, y, z) => (stone ? pal.belly[2] : pal.belly[1]));
  r.add('neck2', nk2, [0, 31, -1.5], 'neck1');

  const hd = sculpt([-10, 30, 0], [10, 56, 28]);
  hd.fill(Q(Ell(0, 40.5, 12, 5.6, 4.6, 6.8), 2, 'xyz'), pal.scale);                  // skull (blocky: clean planes)
  hd.fill(Q(Ell(0, 39.6, 19.5, 3.7, 2.7, 6.0), 2, 'xyz'), pal.scale);                 // upper snout
  hd.fill(Q(Ell(0, 40.6, 24, 3.2, 2.4, 2.6), 2, 'xyz'), pal.scaleB);                  // snout tip
  hd.fill(Q(Ell(0, 36.3, 16.5, 4.2, 1.6, 4.8), 2, 'xyz'), pal.scaleB);                // cheek / jaw base
  // horns (bone) sweeping up and back, small cheek spikes
  const hornB = stone ? STONE.bone : R.bone;
  for (const sg of [1, -1]) {
    hd.fill(Tube([[sg * 3.6, 43.5, 9], [sg * 5.2, 49, 6], [sg * 5.4, 53.5, 1.5]], [1.9, 1.3, 0.3]), hornB);
    hd.fill(Tube([[sg * 5, 38.5, 10], [sg * 8.4, 37.5, 6.5]], [1.2, 0.25]), hornB);
    hd.fill(Tube([[sg * 2.6, 44.3, 14], [sg * 3.2, 46.8, 12.5]], [0.9, 0.2]), hornB);
    // brow ridge
    hd.fill(Box(sg * 3.2 - 1.4, 43.2, 13, sg * 3.2 + 1.4, 44.4, 17), pal.scaleB);
  }
  // nostrils and teeth
  hd.dot(1, 41, 26, '#1a0402'); hd.dot(-2, 41, 26, '#1a0402');
  for (const sg of [1, -1]) for (const z of [18, 21, 23.5]) hd.dot(sg * 3 + (sg > 0 ? 0 : -1), 37.5, z, stone ? '#cfc2e6' : '#f6e8d0');
  if (stone) hd.stroke([[-3, 43, 10], [-1, 41, 15], [-3, 40, 20]], CRACK, 0.5);
  r.add('head', hd, [0, 36.5, 6.5], 'neck2');

  const jw = sculpt([-6, 30, 6], [6, 40, 30]);
  jw.fill(Ell(0, 35.8, 18.5, 3.0, 1.5, 6.4), pal.scaleB);
  jw.fill(Ell(0, 36.6, 17.5, 2.0, 0.8, 5.0), stone ? '#34284c' : '#ff8a1f');   // the mouth glows
  for (const sg of [1, -1]) for (const z of [18, 21.5]) jw.dot(sg * 2 + (sg > 0 ? 0 : -1), 37.4, z, stone ? '#cfc2e6' : '#f6e8d0');
  r.add('jaw', jw, [0, 36.5, 12.5], 'head');

  // eyes: two small glowing slits
  const ey = sculpt([-8, 38, 12], [8, 46, 20]);
  const eyeC = stone ? '#a898c0' : '#fff2a0';
  for (const sg of [1, -1]) {
    ey.fill(Box(sg * 4.6 - (sg > 0 ? 0 : 1.2), 41.2, 15, sg * 4.6 + (sg > 0 ? 1.2 : 0), 42.4, 18.6), eyeC);
    if (!stone) ey.dot(sg * 4.6 - (sg > 0 ? 0 : 1), 42, 18, '#ffb02e');
  }
  r.add('eyes', ey, [0, 41.5, 16], 'head');

  // fire (live only): a flame laid along the way the dragon faces, from the mouth
  if (!stone) {
    const fr = sculpt([-12, 33, 24], [12, 52, 52]);
    // three tongues (a long one and two that flare away from it), red outside, yellow inside, white-hot core
    const tongues = [
      [[[0, 40, 25], [0, 40.5, 35], [0.5, 41.5, 46]], [3.9, 2.8, 0.3]],
      [[[1.5, 40, 25], [6, 41.5, 33], [9.5, 44, 38]], [2.4, 1.7, 0.25]],
      [[[-1.5, 40, 25], [-6, 41.5, 33], [-9.5, 44, 38]], [2.4, 1.7, 0.25]],
      [[[0, 41, 25], [0, 45, 31], [0, 49.5, 36]], [2.3, 1.5, 0.25]],
    ];
    const layer = (k) => (x, y, z) => tongues.some(([p, w]) => Tube(p, w.map((v) => v * k))(x, y, z));
    fr.fill(Q(layer(1), 2, 'xyz'), R.fireO[1]);
    fr.fill(Q(layer(0.62), 2, 'xyz'), R.lava[1]);
    fr.fill(Q(layer(0.3), 2, 'xyz'), R.fireI[1]);
    r.add('fire', fr, [0, 40, 25], 'head');
  }

  // ---- wings
  wingParts(r, pal, 1, 'L', false, stone);
  wingParts(r, pal, -1, 'R', hurt, stone);

  // ---- tail: three segments, spade tip
  const t1 = [[14, 8, -9], [22, 9, -13], [26.5, 13, -11]], t2 = [[26.5, 13, -11], [27, 20, -7], [25, 26, -3]];
  const tl1 = around(t1, 6); tl1.fill(Q(Tube(t1, [5.2, 4.2, 3.4]), 2, 'xyz'), pal.scale); r.add('tail1', tl1, [14, 8, -9], 'coil');
  const tl2 = around(t2, 5); tl2.fill(Q(Tube(t2, [3.4, 2.6, 1.8]), 2, 'xyz'), pal.scaleB); r.add('tail2', tl2, [26.5, 13, -11], 'tail1');
  const tl3 = sculpt([20, 22, -9], [32, 36, 3]);
  tl3.fill(Tube([[25, 26, -3], [24.5, 29, -1.5]], [1.8, 1.4]), pal.scale);
  const spade = stone ? STONE.bone : pal.scale;
  tl3.fill(Tube([[24.5, 29, -1.5], [24, 34.5, 0.5]], [2.2, 0.2]), spade);
  tl3.fill(Tube([[24.5, 28.5, -1.5], [27.5, 31, -1.5]], [1.2, 0.2]), spade);
  tl3.fill(Tube([[24.5, 28.5, -1.5], [21.5, 31, -1.5]], [1.2, 0.2]), spade);
  r.add('tail3', tl3, [25, 26, -3], 'tail2');

  // ---- ash rocks floating around (live) / lying beside the coil (stone)
  const rocks = [['ash0', -24, 47, 6, 2.8], ['ash1', -17, 55, -4, 2.2], ['ash2', 27, 49, 3, 2.4], ['ash3', -31, 40, -3, 1.9]];
  rocks.forEach(([name, x, y, z, rr], i) => {
    const sc = sculpt([x - rr - 1, y - rr - 1, z - rr - 1], [x + rr + 1, y + rr + 1, z + rr + 1]);
    sc.fill((X, Y, Z) => ((X - x) / rr) ** 2 + ((Y - y) / (rr * 0.75)) ** 2 + ((Z - z) / rr) ** 2 + (hash3(Math.floor(X), Math.floor(Y), Math.floor(Z), i) - 0.5) * 0.4 <= 1, stone ? R.cinder : R.ash);
    r.add(name, sc, [x, y, z]);
  });
  return r;
}

const ROCKS = ['ash0', 'ash1', 'ash2', 'ash3'];
const ROCK_REST = { ash0: [-24, 47, 6], ash1: [-17, 55, -4], ash2: [27, 49, 3], ash3: [-31, 40, -3] };
// where the rocks lie once it is over (relative to their rest: a drop to the ground beside the coil)
const ROCK_DEAD = { ash0: [-20, 2.5, 18], ash1: [-30, 2, 4], ash2: [34, 2.5, 12], ash3: [-36, 2, -8] };

function build(lit) {
  const beaten = lit === 0, hurt = lit === 1;
  const root = rig();
  if (!beaten) {
    const l = dragon({ ...(hurt ? HURT : LIVE), lit }, hurt ? 'hurt' : 'live');
    Object.assign(root.parts, l.parts);
  }
  const st = dragon({ ...STONE, lit: 0 }, 'stone');
  addTwins(root, st);

  const animate = (parts, { clip, t, k = 0 }, { scale }) => {
    const S0 = poser(parts, scale);
    const S = (n, o) => { S0(n, o); if (beaten) S0(n + '~', o); };   // the beaten model only has the stone twins; the others get theirs from syncTwins
    const d = beaten ? 1 : clip === 'defeated' ? k : 0;
    const rear = beaten ? 0 : seg(d, 0, 0.22) * (1 - seg(d, 0.22, 0.45));       // the death roar: head up and back
    const slump = seg(d, 0.3, 0.8);                                                // then it sags over the coil
    const breathe = osc(t, 1.9), sway = osc(t, 0.9), flick = osc(t, 8.3) * 0.5 + osc(t, 13.1) * 0.5;
    let neckF = 0, headF = 0, jawO = 0, wingU = 0, bodyX = 0, fireS = 1, firePow = 1, flarePose = 0, recoilZ = 0;
    if (clip === 'hit') {
      const e = pulse(k, 0, 0.65), ee = pulse(k, 0, 0.22);
      neckF = -0.32 * e; headF = -0.5 * e; jawO = 0.5 * ee; wingU = 0.7 * ee; bodyX = -0.1 * e; recoilZ = -1.5 * e; fireS = 0.5; flarePose = ee;
    } else if (clip === 'attack') {
      const wind = seg(k, 0, 0.36), strike = seg(k, 0.36, 0.5), back = seg(k, 0.62, 1);
      neckF = (-0.36 * wind + 0.8 * strike) * (1 - back); headF = (-0.5 * wind + 0.9 * strike) * (1 - back);
      jawO = (0.5 * wind + 0.45 * strike) * (1 - back); wingU = (0.65 * wind - 0.9 * strike) * (1 - back); bodyX = (-0.08 * wind + 0.2 * strike) * (1 - back);
      fireS = 1 + 2.4 * strike * (1 - back) * (1 - seg(k, 0.5, 0.62) * 0.4); firePow = 1 + strike * (1 - back); flarePose = wind * (1 - back);
    } else if (rear > 0 || d > 0) {
      neckF = -0.4 * rear; headF = -0.5 * rear; jawO = 0.7 * rear; wingU = 0.8 * rear; flarePose = rear;
    }
    // ---- body
    const dead = slump;
    S('coil', { p: [0, 0, recoilZ * 0.3], s: [1 + 0.01 * breathe, 1 - 0.015 * dead, 1 + 0.01 * breathe] });
    S('body', { p: [0, 0, recoilZ * 0.5], r: [bodyX + 0.1 * dead, 0, 0], s: [1 + 0.02 * breathe, 1 + 0.025 * breathe, 1 + 0.02 * breathe] });
    S('belly', { s: [1 + 0.03 * breathe, 1, 1] });
    S('neck1', { r: [0.07 * sway * (1 - dead) + neckF + (hurt ? 0.12 : 0) + 0.65 * dead, 0.12 * osc(t, 0.7), 0.04 * osc(t, 1.1)] });
    S('neck2', { r: [-0.05 * sway * (1 - dead) + neckF * 0.8 + (hurt ? 0.1 : 0) + 1.2 * dead, 0.12 * osc(t, 0.8 + 0.3), 0.03 * osc(t, 1.3)] });
    S('head', { s: 1.28, r: [0.04 * breathe * (1 - dead) + headF + (hurt ? 0.12 : 0) - 1.65 * dead, 0.35 * osc(t, 0.55) * (1 - dead) + 0.12 * dead, 0.06 * osc(t, 0.8) * (1 - dead) + 0.05 * dead] });
    S('jaw', { r: [0.05 + 0.04 * breathe * (1 - dead) + jawO * 0.9 + 0.22 * dead, 0, 0] });
    S('eyes', {});
    // ---- fire
    const fs = beaten ? 0.01 : d > 0.2 ? Math.max(0.01, 1 - seg(d, 0.2, 0.4)) : 1;
    const idleLen = hurt ? 0.12 : lit === 2 ? 0.26 : 0.34;
    S('fire', { s: [(0.5 + 0.1 * flick) * Math.min(firePow, 1.8) * (hurt ? 0.6 : 1) * fs, (0.5 + 0.1 * flick) * Math.min(firePow, 1.8) * (hurt ? 0.6 : 1) * fs, Math.max(0.01, (idleLen + 0.12 * flick) * fireS * fs)], hide: beaten || fs < 0.02 });
    // ---- wings: flap, the tip lags; folded down the flanks when beaten
    for (const [sg, side] of [[1, 'L'], [-1, 'R']]) {
      const flap = 0.14 * osc(t, 2.2, side === 'L' ? 0 : 0.5) + wingU * 0.45 + 0.1 * flarePose;
      const lag = 0.2 * osc(t, 2.2, (side === 'L' ? 0 : 0.5) - 1.1) + wingU * 0.5;
      const hang = hurt ? -0.35 : 0;
      S('wing' + side, { r: [0, sg * (-0.5 * dead), sg * (flap + hang - 1.15 * dead)] });
      S('wingTip' + side, { r: [0, sg * (-0.2 * dead), sg * (lag + (hurt && side === 'R' ? -0.3 : 0) - 0.95 * dead)] });
    }
    // ---- tail
    S('tail1', { r: [0, 0.25 * osc(t, 1.2) + 0.5 * dead, 0.03 * osc(t, 1.7)] });
    S('tail2', { r: [0.1 * osc(t, 1.2, -0.8), 0.2 * osc(t, 1.2, -0.6), -0.2 * osc(t, 1.2, -0.5) - 1.1 * dead] });
    S('tail3', { r: [0, 0.2 * osc(t, 1.2, -1.2), -0.15 * osc(t, 1.2, -1.0) - 0.8 * dead] });
    // ---- spines
    S('spineA', { r: [0.04 * osc(t, 2.1), 0, 0] });
    // ---- ash: bobbing around the dragon, then falling to rest on the ground
    ROCKS.forEach((n, i) => {
      const fallK = easeIn(seg(d, 0.1 + i * 0.05, 0.6 + i * 0.05)), bob = osc(t, 1.4, i * 1.7) * 1.8 * (1 - fallK), drift = osc(t, 0.6, i * 2.3) * 2.2 * (1 - fallK);
      const dx = ROCK_DEAD[n][0] - ROCK_REST[n][0], dy = ROCK_DEAD[n][1] - ROCK_REST[n][1], dz = ROCK_DEAD[n][2] - ROCK_REST[n][2];
      S(n, { p: [drift + dx * fallK, bob + dy * fallK, dz * fallK], r: [0.5 * osc(t, 0.8, i) * (1 - fallK) + fallK * 0.4, 0.6 * t * (1 - fallK) * 0.3, 0] });
    });
    // ---- light
    const heat = beaten ? 0 : hurt ? 0.5 : 1;
    const cool = 1 - seg(d, 0.35, 0.6);
    light(parts, 'coil', '#ff5a14', (0.1 * heat + 0.06 * flarePose) * cool);
    light(parts, 'body', '#ff5a14', (0.1 * heat + 0.06 * flarePose) * cool);
    light(parts, 'belly', '#ffa030', (0.6 + 0.2 * osc(t, 2.4) + 0.4 * flarePose) * heat * cool);
    light(parts, 'jaw', '#ff7a1f', (0.18 + 0.4 * jawO) * heat * cool);
    light(parts, 'eyes', '#ffe060', 1.0 * cool * (hurt ? 0.6 : 1));
    light(parts, 'fire', '#ff9030', (0.8 + 0.2 * flick) * heat);
    ['spineA', 'spineB', 'spineC'].forEach((n, i) => light(parts, n, '#ff9a30', i < lit && !beaten ? (0.55 + 0.25 * osc(t, 2.5, i)) * cool : 0));
    for (const side of ['L', 'R']) { light(parts, 'wing' + side, '#ff4a10', (0.12 + 0.1 * flarePose) * heat * cool); light(parts, 'wingTip' + side, '#ff4a10', (0.12 + 0.1 * flarePose) * heat * cool); }
    for (const n of ROCKS) light(parts, n, '#ff7a1f', 0.12 * (1 - d));
    for (const n of ['coil', 'body', 'belly', 'neck1', 'neck2', 'head', 'jaw', 'wingL', 'wingR', 'wingTipL', 'wingTipR', 'tail1', 'tail2', 'tail3']) light(parts, n + '~', '#ff6a1a', 0.1 + 0.04 * osc(t, 1.3, n.length));
    syncTwins(parts, beaten ? 1 : d < 0.5 ? 0 : 1);
    if (hurt && d < 0.5) ROCKS.slice(1).forEach((n) => { parts[n].visible = false; });   // 2D: one ash bit left when hurt
    const f = clip === 'defeated' && !beaten ? pulse(d, 0.42, 0.62) * 0.25 : clip === 'hit' ? pulse(k, 0, 0.3) * 0.22 : 0;
    if (f > 0.001) flash(parts, f);
  };
  return { parts: root.parts, animate };
}

export default {
  id: 'dragon',
  voxel: 1 / 17,
  states: { 3: () => build(3), 2: () => build(2), 1: () => build(1), 0: () => build(0) },
  fx: { glow: '#ff7a1f', particles: 'embers' },
};
