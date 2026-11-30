// The Echo (December, Haunted tower), as a voxel boss: a hooded spirit in a melting lavender robe, a dark face with two
// green eyes and a wave of a mouth, three green flames on the hood, bone hands at the end of long sleeves. When it
// attacks it screams: rings of sound roll out of the hood. 2D twin: src/assets/bosses/echo.js.
// Contract: docs/ranked-game-voxel.md "Boss module".
//   3 / 2  whole (2: the left flame gutters)   1  weak: cracked, eyes and mouth red, one flame left, arms droop
//   0      beaten: a heap of grey mist with the hood on top, X eyes, a flat mouth, hands on the ground
// All states share one part hierarchy, so the 'defeated' clip plays on any state and ends in the state-0 pose.
// Parts (all roots, so the heap can squash the robe without squashing the hood): body; hood > eyeR, eyeL, mouthA-C,
// flame0-2; armR > handR; armL > handL; ring0, ring1 (the scream).
import { rig, col, tone, mix, Ell, Box, Cap, AND, OR, NOT, Cone, Taper, Rb,
  seg, lerp, easeOut, easeIn, easeInOut, bounceOut, overshoot, pulse, flick } from './lib/haunted.js';
import { BOSS_VOXEL } from '../contract.js';

function build(n) {
  const weak = n === 1, dead = n === 0, hurt = weak || dead;
  const KEY = dead ? 'echoX' : 'echoD';
  const r = rig({ voxel: BOSS_VOXEL });
  const crack = (p, list) => {
    for (const [x0, y0, x1, y1] of list) for (let i = 0; i <= 9; i++) {
      const x = lerp(x0, x1, i / 9) + (i % 2) * 0.5, y = lerp(y0, y1, i / 9), z = p.front(x, y);
      if (z !== null) { p.put(x, y, z, '#241450'); p.put(x + 1, y, z, '#241450'); }
    }
  };
  const robe = (hiY, loY) => (x, y, z) => tone(KEY, 0.7 + (hiY - y) / (hiY - loY) * 1.1 + (z < -1 ? 0.5 : 0), x, y, z);

  // ---- body: a bell of cloth that melts into pointed drips at the hem ----
  r.part('body', { box: [-18, 0, -13, 18, 27, 13], joint: [0, 0, 0] }, (p) => {
    const yq = (y) => Math.floor(y / 4) * 4 + 2; // radii change in 4-row bands: flat rings merge into few quads
    const rx = (y) => lerp(16.5, 9.5, yq(y) / 26), rz = (y) => lerp(11.5, 8, yq(y) / 26);
    const a = (x, z) => Math.atan2(z / 10, x / 15);
    const jag = (x, z) => Math.round(((hurt ? 6.5 : 5.5) * (0.5 + 0.5 * Math.sin(a(x, z) * 6 + 0.4)) ** 2) / 2) * 2;
    const drape = () => 1;
    p.fill(robe(26, 0), (x, y, z) => y < 26 && (x / rx(y)) ** 2 + (z / rz(y)) ** 2 <= drape(x, z) ** 2 && y >= jag(x, z));
    for (const fx of [-8, -2.5, 2.5, 8]) for (let y = 7; y < 25; y++) p.paintFront(fx + (y % 5 === 0 ? 1 : 0), y, col(KEY, 3), 1); // front folds, as in the 2D art
    if (hurt) crack(p, [[9, 24, 7, 17], [7, 17, 9, 10], [-9, 22, -6, 14]]);
  });

  // ---- hood: the hollow where the face is, a bright rim, flames on top ----
  r.part('hood', { box: [-14, 18, -12, 14, 47, 14], joint: [0, 25, 0] }, (p) => {
    const hood = OR(Ell(0, 32.4, 0, 12.4, 13, 10.8), Ell(0, 26, -1, 12, 6.5, 9.5));
    p.fill((x, y, z) => tone(KEY, 0.6 + (y < 40 ? 0.5 : 0) + (z < -2 ? 0.6 : 0) + (y < 24 ? 0.6 : 0), x, y, z), hood);
    const cavity = (x, y, z) => ((x) / 8.3) ** 2 + ((y - 31.2) / 9.6) ** 2 + ((z - 9.5) / 5.8) ** 2 <= 1 && z > 5;
    const rim = (x, y, z) => (x / 10) ** 2 + ((y - 31.2) / 11.3) ** 2 + ((z - 9.5) / 7) ** 2 <= 1 && z > 5.4;
    p.fill(col(KEY, 0), (x, y, z) => rim(x, y, z) && hood(x, y, z));
    p.carve(cavity);
    p.fill(col('voidH', 1), (x, y, z) => z > 2.4 && z < 5 && ((x / 8.6) ** 2 + ((y - 31.2) / 9.8) ** 2 <= 1) && hood(x, y, z)); // the dark behind the face (eyes and mouth sit at z = 5)
    if (hurt) crack(p, [[8, 41, 6, 37], [6, 37, 8.5, 34], [-9, 36, -7, 29]]);
  });
  for (const [side, nm] of [[-1, 'eyeR'], [1, 'eyeL']]) {
    r.part(nm, { box: [side * 4.4 - 3, 29, 2, side * 4.4 + 3, 38, 9], joint: [side * 4.4, 33, 5], parent: 'hood' }, (p) => {
      const c = dead ? '#9a96b0' : weak ? col('specR', 1) : col('spec', 1), cx = side * 4.4;
      if (dead) { // X eyes
        for (let i = 0; i < 5; i++) { p.put(cx - 2 + i, 31 + i, 5, c); p.put(cx - 2 + i, 35 - i, 5, c); }
      } else {
        for (let y = 30; y < 36; y++) for (let x = 0; x < 3; x++) p.put(cx - 1.5 + x, y, 5, y < 32 ? (weak ? col('specR', 2) : col('spec', 2)) : c);
        p.put(cx - 1, 35, 5, '#ffffff'); p.put(cx, 34, 5, '#ffffff'); p.put(cx - 1, 34, 5, '#ffffff');
      }
    }, { glow: true });
  }
  [-1, 0, 1].forEach((k, i) => r.part('mouth' + 'ABC'[i], { box: [k * 4.5 - 3, 21, 2, k * 4.5 + 3, 29, 9], joint: [k * 4.5, 25, 5], parent: 'hood' }, (p) => {
    const c = dead ? '#6a6680' : weak ? col('specR', 1) : col('spec', 1), cx = k * 4.5;
    for (let x = -2; x < 3; x++) p.put(cx + x - 0.5, 25 + (dead ? 0 : (x + k * 5) % 2 === 0 ? 0 : 1), 5, c);
  }, { glow: true }));
  for (let i = 0; i < 3; i++) {
    if (dead) break;
    const fx = (i - 1) * 7.5, tall = i === 1 ? 7 : 5.5;
    r.part('flame' + i, { box: [fx - 4, 38, -4, fx + 4, 52, 4], joint: [fx, 41.5, 0], parent: 'hood' }, (p) => {
      const c = weak ? col('spec', 2) : col('spec', 1), sc = weak ? 0.8 : (n === 2 && i === 0 ? 0.4 : 1);
      const sway = i - 1, H = (tall + 2) * sc;
      p.fill((x, y, z) => (y < 46 ? c : col('spec', 0)), OR(Taper([fx, 43, 0], [fx + sway * 0.6, 43 + H * 0.55, 0], 2.5, 1.7), Taper([fx + sway * 0.6, 43 + H * 0.55, 0], [fx - sway * 0.8, 43 + H + 1, 0], 1.7, 0.3)));
      p.fill(col('spec', 0), Taper([fx, 43, 0.4], [fx + sway * 0.4, 43 + H * 0.45, 0.4], 1.1, 0.5));
    }, { glow: true });
  }

  // ---- arms: long bell sleeves ending in bone hands ----
  for (const [side, nm, hn] of [[-1, 'armR', 'handR'], [1, 'armL', 'handL']]) {
    const sx = side * 11, wx = side * 21.5, lo = Math.min(sx, wx) - 7, hi = Math.max(sx, wx) + 7;
    r.part(nm, { box: [lo, 4, -8, hi, 29, 10], joint: [sx, 23.5, 0] }, (p) => {
      const sleeve = Taper([sx, 23.5, 0], [wx, 10.5, 3.2], 4.4, 5.6);
      p.fill((x, y, z) => tone(KEY, 0.8 + (24 - y) * 0.06 + (z < 0 ? 0.6 : 0) + (y < 14 ? 0.4 : 0), x, y, z), AND(sleeve, (x, y, z) => y > 6.4));
      p.fill(col(KEY, 2), AND(Taper([wx - side * 1, 12, 3], [wx, 9.5, 3.4], 5.6, 5.6), (x, y) => y < 13));
      if (hurt) crack(p, [[sx + side * 3, 21, sx + side * 6, 15]]);
    });
    r.part(hn, { box: [wx - 6, 2, -1, wx + 6, 14, 14], joint: [wx, 10, 3.4], parent: nm }, (p) => {
      const bone = (x, y, z) => tone(dead ? 'echoX' : 'bone', 0.6 + (z < 3 ? 0.5 : 0) + (y < 7 ? 0.5 : 0), x, y, z);
      p.fill(bone, Rb(wx, 8.2, 4.8, 4.6, 3.2, 3, 5));
      [-2.7, -0.9, 0.9, 2.7].forEach((dx, j) => p.fill(bone, Cap([wx + dx, 7.2, 6.6], [wx + dx * 1.1, 4.4, 11], 0.95)));
      p.fill(bone, Cap([wx + side * 3.4, 9, 5], [wx + side * 5.6, 6.2, 8.2], 0.8));
      for (const dx of [-2.7, -0.9, 0.9, 2.7]) p.put(wx + dx, 4, 11, dead ? '#6a6680' : col('bone', 3)); // claw tips
    });
  }

  // ---- the scream: rings of sound ----
  for (let i = 0; i < 2; i++) {
    r.part('ring' + i, { box: [-14, 20, 0, 14, 48, 4], joint: [0, 31.5, 2] }, (p) => {
      p.fill((x, y, z) => (z < 2 ? col('spec', 1) : col('spec', 0)), AND((x, y, z) => z >= 0 && z < 2 + 0.5 && ((x / 12) ** 2 + ((y - 31.5) / 12) ** 2) <= 1 && ((x / 10) ** 2 + ((y - 31.5) / 10) ** 2) >= 1));
    }, { glow: true });
  }

  const DEAD = { hood: [[0, 4, 9], [-0.2, 0, 0.1]], armR: [[-22, 2.5, 12], [0, 0.5, 1.2]], armL: [[22, 2.5, 12], [0, -0.5, -1.2]] };
  // ---- animation ----
  const anim = (A, { clip, t, k }) => {
    const kd = clip === 'defeated' ? k : dead ? 1 : 0, live = 1 - kd;
    const hov = (2.4 + 1.5 * Math.sin(t * 1.4) + 0.4 * Math.sin(t * 0.6)) * live, drift = Math.sin(t * 0.8);
    let bodyX = 0.03 * Math.sin(t * 1.4 + 0.5), bodyZ = 0.03 * drift, bodyFwd = 0, hoodX = 0.05 * Math.sin(t * 1.1 + 1), hoodY = 0.14 * Math.sin(t * 0.5), hoodZ = 0.04 * drift;
    let armZ = 0.1 * Math.sin(t * 1.4 + 1.2) + (weak ? -0.22 : 0), armX = 0.05 * Math.sin(t * 1.1), armY = 0, hand = 0.08 * Math.sin(t * 2.3), mouth = 1, eyes = 1 + 0.25 * (flick(t, 2) - 0.5) + (weak ? 0.35 * Math.sin(t * 12) * Math.sin(t * 2.6) : 0), flash = 1, ring = -1;
    if (weak) hoodX += 0.14;
    if (clip === 'hit') {
      const e = Math.exp(-3.2 * k), w = Math.sin(k * Math.PI * 3.2);
      bodyX += -0.32 * e; bodyFwd = -3 * e; hoodX += -0.4 * e; hoodY += 0.3 * w * e; armZ += 0.7 * e; armX += -0.3 * e; hand += 0.5 * e; mouth = 1 + 2.5 * e;
      flash = 1 + 1.7 * Math.max(0, 1 - k * 3.2); eyes += 1.4 * Math.max(0, 1 - k * 2.5);
    } else if (clip === 'attack') {
      const wind = easeOut(seg(k, 0, 0.32)), lunge = easeOut(seg(k, 0.32, 0.5)), back = easeInOut(seg(k, 0.68, 1)), a = wind * (1 - lunge), s = lunge * (1 - back);
      bodyX += -0.22 * a + 0.3 * s; bodyFwd = -2 * a + 5 * s; hoodX += -0.3 * a + 0.4 * s; armZ += 0.8 * a - 0.2 * s; armX += -0.4 * a + 0.9 * s; hand += 0.7 * a;
      mouth = 1 + 3 * (wind * (1 - back)); eyes += 1.4 * wind * (1 - back);
      ring = seg(k, 0.34, 1);
    }
    const d = (a, b, f = easeInOut) => f(seg(kd, a, b));
    const slump = d(0.08, 0.6, (v) => overshoot(easeOut(v), 0.8)), hd = d(0.15, 0.8, bounceOut), arm = d(0.2, 0.85, bounceOut), out = d(0.0, 0.35);
    A.move('body', 0, hov, bodyFwd * live);
    A.rot('body', bodyX * live, 0, bodyZ * live);
    A.scl('body', lerp(1 + 0.015 * Math.sin(t * 1.4), 1.5, slump), lerp(1, 0.38, slump), lerp(1 + 0.015 * Math.sin(t * 1.4), 1.45, slump));
    // the hood and arms are separate roots, so carry them along the body's lean (a rotation about the ground point)
    const lean = (h) => [-h * Math.sin(bodyZ * live), h * (Math.cos(bodyX * live) - 1), h * Math.sin(bodyX * live)];
    { const [lx, ly, lz] = lean(25); A.move('hood', lx, hov + ly + 0.5 * Math.sin(t * 1.4 + 0.4) * live, bodyFwd * live + lz); }
    A.rot('hood', (bodyX + hoodX) * live, hoodY * live, hoodZ * live);
    A.pin('hood', DEAD.hood[0], DEAD.hood[1], hd);
    for (const [s, nm, hn] of [[-1, 'armR', 'handR'], [1, 'armL', 'handL']]) {
      { const [lx, ly, lz] = lean(23.5); A.move(nm, lx, hov + ly, bodyFwd * live + lz); }
      A.rot(nm, -armX * live, armY * live * s, s * armZ * live); // armX: positive swings the arm forward
      A.rot(hn, hand * live * s, 0, 0);
      A.pin(nm, DEAD[nm][0], DEAD[nm][1], arm);
    }
    for (let i = 0; i < 3; i++) {
      if (dead) break;
      const lit = weak ? i === 1 : true, gut = n === 2 && i === 0;
      const f = Math.max(0.001, (lit ? 1 : 0.001) * (1 - out)) * (gut ? 0.7 + 0.25 * flick(t * 1.7, 9) : 1);
      A.rot('flame' + i, 0.12 * Math.sin(t * 5 + i * 2), 0, 0.2 * Math.sin(t * 4 + i * 1.3));
      A.scl('flame' + i, f * (1 + 0.1 * Math.sin(t * 9 + i)), f * (1.05 + 0.25 * Math.sin(t * 7 + i * 3)), f);
      A.glow('flame' + i, 0.9 + 0.3 * flick(t, i * 4));
    }
    A.glow('eyeR', eyes * (dead && clip !== 'defeated' ? 0.7 : 1 - 0.3 * kd)); A.glow('eyeL', eyes * (dead && clip !== 'defeated' ? 0.7 : 1 - 0.3 * kd));
    ['A', 'B', 'C'].forEach((c, i) => {
      A.move('mouth' + c, 0, Math.sin(t * 6 + i * 1.6) * 0.8 * live - (mouth - 1) * 1.2 * (i === 1 ? 1 : 0.6), 0);
      A.scl('mouth' + c, 1, mouth * (1 - 0.0), 1);
      A.glow('mouth' + c, (0.9 + 0.2 * Math.sin(t * 6 + i)) * (dead ? 0.8 : 1));
    });
    for (let i = 0; i < 2; i++) {
      const q = ring < 0 ? -1 : ring - i * 0.18, on = q > 0 && q < 1;
      A.vis('ring' + i, on);
      if (on) { const g = lerp(0.45, 2.3, easeOut(q)); A.move('ring' + i, 0, hov, 3 + 22 * easeOut(q)); A.scl('ring' + i, g, g, 1); A.glow('ring' + i, 1.5 * (1 - q * 0.8)); }
    }
    A.flash(flash);
  };
  return r.model(anim, { THREE: build.THREE });
}

const state = (n) => ({ THREE }) => { build.THREE = THREE; return build(n); };
export default {
  id: 'echo',
  voxel: BOSS_VOXEL,
  states: { 3: state(3), 2: state(2), 1: state(1), 0: state(0) },
  fx: { glow: '#6effb4', particles: 'wisps', float: false }, // 2D says float: true; the 3D echo hovers by itself (see animate)
};
