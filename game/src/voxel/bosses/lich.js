// The Lich (October, Haunted tower), as a voxel boss: a crowned skeleton in a tattered purple robe, a phylactery orb in
// one hand, a raised bone hand in the other, and one soul-flame circling it per hero still to strike.
// 2D twin: src/assets/bosses/lich.js. Contract: docs/ranked-game-voxel.md "Boss module".
//   3 / 2  whole (2: one crown gem and one flame gone)   1  weak: crown slips, eyes and orb go red and crack, robe frays
//   0      beaten: the robe slumps into a heap, the ribcage and skull lie in front of it, crown and orb roll off, lights out
// All states share one part hierarchy, so the 'defeated' clip plays on any state and ends in the state-0 pose.
// Parts: robe > chest > (head > jaw, crown > gems, eyes), armO > handO > orb, armH > handH, collarR, collarL; soul0-2, bolt.
import { rig, col, tone, mix, Ell, Box, Cyl, Cap, Ext, AND, OR, NOT, Cone, Rot, Taper, Rb, hero,
  seg, lerp, easeOut, easeIn, easeInOut, bounceOut, overshoot, pulse, flick, clamp01 } from './lib/haunted.js';
import { BOSS_VOXEL } from '../contract.js';

const GREEN = col('spec'), RED = col('specR');

function build(n) {
  const weak = n === 1, dead = n === 0, hurt = weak || dead;
  const robeKey = hurt ? 'robeW' : 'robeL';
  const r = rig({ voxel: BOSS_VOXEL });
  const crack = (p, list, c = '#0c0824', w = 1) => { // dark hairline cracks over the frontmost surface
    for (const [x0, y0, x1, y1] of list) for (let i = 0; i <= 9; i++) {
      const x = lerp(x0, x1, i / 9) + (i % 2) * 0.5, y = lerp(y0, y1, i / 9), z = p.front(x, y);
      if (z !== null) for (let j = 0; j < w; j++) p.put(x + j, y, z, c);
    }
  };

  // ---- robe: the tattered skirt, root of everything. Pointed tatters reach the ground. ----
  r.part('robe', { box: [-17, 0, -11, 17, 22, 11], joint: [0, 0, 0] }, (p) => {
    const yq = (y) => Math.floor(y / 3) * 3 + 1.5; // radii change in 3-row bands: flat rings merge into few quads
    const rx = (y) => lerp(15.5, 8, yq(y) / 21), rz = (y) => lerp(9.5, 5.6, yq(y) / 21);
    const jag = (x, z) => { const a = Math.atan2(z / 9, x / 15); return Math.round(((hurt ? 5 : 4) * (0.5 + 0.5 * Math.sin(a * 6 + 0.6)) ** 1.6) / 2) * 2; };
    const drape = () => 1;
    p.fill((x, y, z) => tone(robeKey, 1.0 + (21 - y) / 21 * 1.15 + (z < 0 ? 0.35 : 0) + 0.3 * Math.cos(Math.atan2(z / 9, x / 15) * 9), x, y, z),
      (x, y, z) => y < 21 && (x / rx(y)) ** 2 + (z / rz(y)) ** 2 <= drape(x, z) ** 2 && y >= jag(x, z));
    if (weak) crack(p, [[-10, 17, -7, 8], [6, 19, 9, 9], [-2, 14, 0, 4], [12, 12, 13, 5]], col('voidH', 1), 2);
  });

  // ---- chest: robe bust, open front with a ribcage, gold belt ----
  r.part('chest', { box: [-12, 18, -9, 12, 32, 9], joint: [0, 19, 0] }, (p) => {
    const torso = OR(Rb(0, 24.6, 0, 8.6, 5.6, 5.6, 2.6), Ell(-6.6, 27.4, 0, 4.3, 2.8, 4.3), Ell(6.6, 27.4, 0, 4.3, 2.8, 4.3));
    p.fill((x, y, z) => tone(robeKey, 1.0 + (31 - y) * 0.11 + (z < 0 ? 0.4 : 0), x, y, z), torso);
    p.fill((x, y, z) => tone('gold', 0.9 + (z < 0 ? 0.6 : 0), x, y, z), Rb(0, 20.6, 0, 8.9, 1.5, 6.1, 3));
    const open = (x, y, z) => y > 22.3 && y < 31 && Math.abs(x) < 3.6 - (y - 22) * 0.12; // the V in the robe
    p.carve((x, y, z) => z > 1.6 && open(x, y, z));
    p.fill(col('voidH'), (x, y, z) => z > 0.5 && z <= 1.6 && open(x, y, z) && torso(x, y, z));
    [[23.5, 3.2], [25.4, 3.0], [27.3, 2.6]].forEach(([ry, w]) => { for (let x = -3; x <= 2; x++) if (Math.abs(x + 0.5) < w) p.put(x, ry, 2.2 - Math.abs(x + 0.5) * 0.12, tone('bone', 0.4 + Math.abs(x) * 0.15, x, ry, 2)); });
    for (let y = 22; y < 31; y++) p.put(0, y, 1.6, col('bone', 2));
    p.fill(col('gold', 0), Box(-1.5, 20, 6, 1.5, 21.6, 7)); // buckle
    if (hurt) crack(p, [[5, 30, 7, 25], [-7, 29, -5, 23]]);
  });
  // collar wings: flat plates that frame the skull
  for (const [side, nm] of [[-1, 'collarR'], [1, 'collarL']]) {
    r.part(nm, { box: [side < 0 ? -19 : 3, 25, -5, side < 0 ? -3 : 19, 48, 1], joint: [side * 7.5, 28.5, -2], parent: 'chest' }, (p) => {
      const pts = [[5, 26], [16.5, 46], [16, 36], [14, 26]].map(([x, y]) => [side * x, y]);
      p.fill((x, y, z) => tone(robeKey, 0.7 + (46 - y) * 0.04 + (z < -2.5 ? 0.45 : 0), x, y, z), Ext(pts, -4, -1));
      p.fill((x, y, z) => tone(robeKey, 0.1, x, y, z), AND(Ext(pts, -4, -1), (x, y, z) => z >= -2 && Math.abs(x) > 5.4 && (y > 40.5 - (Math.abs(x) - 5) * 1.5 || Math.abs(x) > 13.2)));
    });
  }

  // ---- head: skull, jaw, crown, glowing eyes ----
  r.part('head', { box: [-9, 29, -8, 9, 45, 9], joint: [0, 30.5, 0], parent: 'chest' }, (p) => {
    const sk = OR(Ell(0, 36.6, 0.5, 7.3, 6.3, 6.4), Rb(0, 32.4, 2.2, 4.8, 2.3, 4.2, 3));
    p.fill((x, y, z) => tone('bone', 0.25 + (43 - y) * 0.05 + (z < -2 ? 0.55 : 0), x, y, z), sk);
    for (const sx of [-1, 1]) { // deep eye sockets: dark back wall, carved front (the glowing eye sits at z = 5)
      p.fill(col('voidH'), (x, y, z) => z < 5 && Ell(sx * 3.4, 36.9, 5, 2.9, 3.1, 2.8)(x, y, z) && sk(x, y, z));
      p.carve((x, y, z) => z >= 5 && Ell(sx * 3.4, 36.9, 6, 2.9, 3.1, 3)(x, y, z));
    }
    p.fill(col('voidH'), Box(-1, 33.2, 4, 1, 34.6, 8)); p.carve(Box(-1, 33.4, 5.8, 1, 34.6, 8)); // nose hole
    for (const sx of [-1, 1]) p.paintFront(sx * 5.8, 33.5, col('bone', 2), 1); // cheek bones
    for (const x of [-3, -1, 1, 3]) p.paintFront(x, 31.6, col('bone', 3), 1);
    if (hurt) crack(p, [[3, 42, 1, 38], [-6, 40, -4, 34], [6, 38, 6.5, 33]], col('bone', 4));
  });
  r.part('jaw', { box: [-6, 26, -4, 6, 33, 8], joint: [0, 32, -0.5], parent: 'head' }, (p) => {
    const jw = Rb(0, 29.8, 2.2, 4.3, 2.3, 3.5, 3);
    p.fill((x, y, z) => tone('bone', 0.5 + (31 - y) * 0.16, x, y, z), jw);
    p.carve(Rb(0, 32.2, 2, 3, 1.5, 2.2, 3));
    p.fill(col('bone', 0), (x, y, z) => y >= 31.2 && y < 32.2 && z > 3.2 && Math.abs(x) < 3.4 && jw(x, y, z));
    for (const x of [-2, 0, 2]) p.paintFront(x, 31.6, col('bone', 4), 1);
  });
  r.part('crown', { box: [-9, 39, -8, 9, 53, 9], joint: [0, 41, 0.5], parent: 'head' }, (p) => {
    const ring = AND(Ell(0, 41.6, 0.5, 6.9, 3, 6.5), (x, y) => y >= 39.8 && y < 43);
    p.fill((x, y, z) => tone('crownB', 0.3 + (z < 0 ? 0.7 : 0) + (y > 42 ? -0.4 : 0), x, y, z), ring);
    p.carve(AND(Ell(0, 42.5, 0.5, 5.1, 3, 4.8), (x, y) => y >= 41.6));
    const spikes = [[0, 7.5], [-38, 6], [38, weak ? 2 : 6], [-78, 5], [78, 4.5], [-122, 4], [122, 4]];
    for (const [deg, h] of spikes) {
      const a = deg * Math.PI / 180, px = 6.3 * Math.sin(a), pz = 0.5 + 5.9 * Math.cos(a);
      p.fill((x, y, z) => tone('crownB', 0.2 + (43 + h - y) * 0.04 + (z < 0 ? 0.6 : 0), x, y, z), Cone(px, pz, 42.5, 43 + h, 2, 0.15));
    }
    for (const dx of [-4.2, 0, 4.2]) for (let y = 40; y < 42; y++) for (let x = 0; x < 2; x++) p.paintFront(dx + x - 1 + (dx === 0 ? 0.5 : 0), y, col('orbD', 2), 1); // dull sockets (lit ones are in 'gems')
  });
  r.part('gems', { box: [-9, 39, -2, 9, 44, 9], joint: [0, 41, 0.5], parent: 'crown' }, (p) => {
    const lit = [n >= 3 || weak ? 1 : 0, n >= 2 ? 1 : 0, n >= 1 ? 1 : 0]; // n gems lit: left, middle, right
    [-4.2, 0, 4.2].forEach((dx, i) => {
      if (!lit[i]) return;
      for (let y = 40; y < 42; y++) for (let x = 0; x < 2; x++) { const X = dx + x - 1 + (dx === 0 ? 0.5 : 0), z = p.front ? 0 : 0; p.put(X, y, 7 - Math.abs(dx) * 0.2 - 0.5, weak ? RED : y === 41 && x === 0 ? col('spec', 0) : GREEN); }
    });
  }, { glow: true });
  r.part('eyes', { box: [-8, 33, 0, 8, 41, 9], joint: [0, 37, 3], parent: 'head' }, (p) => {
    const c = weak ? RED : GREEN, h = weak ? col('specR', 0) : col('spec', 0);
    for (const sx of [-1, 1]) { for (let y = 36; y < 38.6; y++) for (let x = 0; x < 2; x++) p.put(sx * 3.4 + x - 1, y, 5, c); p.put(sx * 3.4 - 1, 38, 5, h); }
  }, { glow: true });

  // ---- arms ----
  r.part('armO', { box: [-23, 18, -4, -4, 33, 14], joint: [-8.5, 28, 0], parent: 'chest' }, (p) => { // the orb arm (viewer's left)
    const sleeve = OR(Taper([-9, 28, 0], [-13.5, 22.6, 2.5], 3, 3.2), Taper([-13.5, 22.6, 2.5], [-14.5, 24.8, 8], 3.2, 4.3));
    p.fill((x, y, z) => tone(robeKey, 1.0 + (28 - y) * 0.13 + (z < 1 ? 0.4 : 0), x, y, z), sleeve);
    p.fill((x, y, z) => tone(robeKey, 2.2, x, y, z), AND(Taper([-14.2, 24.5, 7], [-14.5, 24.8, 8], 4.3, 4.3), (x, y, z) => z > 7.4));
  });
  r.part('handO', { box: [-22, 22, 2, -7, 36, 16], joint: [-14.5, 25, 8.4], parent: 'armO' }, (p) => {
    const cx = -14.5, cz = 9, bone = (x, y, z) => tone('bone', 0.3 + (29 - y) * 0.14, x, y, z);
    p.fill(bone, Rb(cx, 25.8, cz, 3.3, 1.3, 3.3, 3));
    for (const th of [0.2, 1.75, 3.3, 4.6]) { const c = Math.cos(th), s = Math.sin(th); p.fill(bone, Cap([cx + 3.3 * c, 26.2, cz + 3.3 * s], [cx + 5.7 * c, 29.8, cz + 5.7 * s], 0.85)); }
  });
  r.part('orb', { box: [-22, 24, 3, -7, 37, 15], joint: [-14.5, 30.8, 9], parent: 'handO' }, (p) => {
    const c = dead ? 'orbD' : weak ? 'specR' : 'spec', cx = -14.5, cy = 30.8, cz = 9, o = Ell(cx, cy, cz, 5.2, 5.2, 5.2);
    p.fill((x, y, z) => tone(c, 1.0 + ((cx - x) * 0.07 + (cy - y) * 0.14 + (cz - z) * 0.05) + 0.25, x, y, z), o);
    p.fill((x, y, z) => tone(c, 0.5, x, y, z), Ell(cx, cy, cz, 3.2, 3.2, 3.2));
    p.fill((x, y, z) => tone(c, 0, x, y, z), Ell(cx, cy, cz, 1.7, 1.7, 1.7));
    for (const [x, y, z] of [[-16.6, 34.6, 12], [-15.6, 34.8, 12.4], [-17.3, 33.4, 12]]) p.put(x, y, z, '#ffffff');
    for (let i = 0; i < 14; i++) { const a = i * 0.75, y = 27.6 + i * 0.5, x = cx + Math.cos(a) * 4.8 * (1 - i / 24), z = cz + Math.sin(a) * 4.8 * (1 - i / 24); if (Math.sin(a) > -0.1) { const zz = p.front(x, y); if (zz !== null && zz > 10.5) p.put(x, y, zz, col(c, 2)); } } // swirl
    if (hurt) crack(p, [[-12, 35.4, -15, 31], [-11, 33, -9.4, 29.5], [-16, 29.4, -13, 26.5]], '#0c1c14', 2);
  }, { glow: true });
  r.part('armH', { box: [4, 18, -4, 24, 36, 14], joint: [8.5, 28, 0], parent: 'chest' }, (p) => { // the raised hand (viewer's right)
    const sleeve = OR(Taper([9, 28, 0], [14.5, 23, 1.5], 3, 3.2), Taper([14.5, 23, 1.5], [18, 27.5, 5.6], 3.2, 4.2));
    p.fill((x, y, z) => tone(robeKey, 1.0 + (28 - y) * 0.13 + (z < 1 ? 0.4 : 0), x, y, z), sleeve);
    p.fill((x, y, z) => tone(robeKey, 2.2, x, y, z), AND(Taper([18, 27.2, 5.3], [18, 27.5, 5.6], 4.2, 4.2), (x, y, z) => y > 27.3));
  });
  r.part('handH', { box: [12, 24, 2, 28, 46, 12], joint: [18, 27.8, 5.8], parent: 'armH' }, (p) => {
    const bone = (x, y, z) => tone('bone', 0.2 + (38 - y) * 0.08 + (z < 5.6 ? 0.5 : 0), x, y, z);
    p.fill(bone, Cap([18, 27, 6], [18, 31, 6], 1.5)); // wrist
    p.fill(bone, Rb(18, 33.4, 6, 3.7, 2.6, 1.5, 3));
    [[14.5, 4.2], [16.5, 5.6], [18.5, 6], [20.5, 4.8]].forEach(([fx, len], i) => p.fill(bone, Cap([fx + 0.5, 34.5, 6], [fx + 0.5 + (i - 1.5) * 0.35, 34.5 + len, 6.2], 0.62)));
    p.fill(bone, Cap([21.2, 32.4, 6], [24.6, 35.4, 6.3], 0.7));
    for (const [x, y] of [[14.5, 4.2], [16.5, 5.6], [18.5, 6], [20.5, 4.8]]) p.put(x + 0.5, 34.5 + y + 0.3, 7, col('bone', 0));
  });

  // ---- one soul flame per hero still to strike, and the strike's bolt ----
  for (let i = 0; i < n; i++) {
    r.part('soul' + i, { box: [-4, 14, -4, 4, 28, 4], joint: [0, 18, 0] }, (p) => {
      const c = hero[i], hot = mix(c, '#ffffff', 0.55);
      p.fill((x, y) => (y > 21 ? c : mix(c, '#ffffff', 0.2)), OR(Ell(0, 19.5, 0, 2.8, 3, 2.8), Cone(0, 0, 20, 26, 2.7, 0)));
      p.fill(hot, OR(Ell(0, 19.2, 0.6, 1.5, 1.8, 1.5), Cone(0, 0.4, 20, 23.4, 1.2, 0)));
      p.put(-1, 20, 2, '#1c1030'); p.put(1, 20, 2, '#1c1030'); // a little ghost face
    }, { glow: true });
  }
  r.part('bolt', { box: [13, 26, 3, 24, 37, 14], joint: [18, 31, 8] }, (p) => {
    p.fill((x, y, z) => tone('spec', 0.4, x, y, z), Ell(18, 31, 8, 3.4, 3.4, 3.4));
    p.fill(col('spec', 0), Ell(18, 31, 8, 1.8, 1.8, 1.8));
  }, { glow: true });

  // Where the pieces lie once beaten: model-space [joint position, euler rotation] in voxels.
  const DEAD = {
    chest: [[-3, 5.5, -1], [-0.85, 0, 0.2]], head: [[2, 1, 17], [-0.45, 0.35, -0.1]], crown: [[17, 5.5, 22], [1.25, 0, -0.5]],
    armH: [[10, 3, 14], [0.1, 0.5, -1.45]], armO: [[-14, 3, 9], [0.1, 0, 1.4]], orb: [[-21, 5.4, 14], [0, 0, 0]],
  };
  // ---- animation ----
  const anim = (A, { clip, t, k }) => {
    const kd = clip === 'defeated' ? k : dead ? 1 : 0, live = 1 - kd;
    const hov = (1.4 + Math.sin(t * 1.7) * 1.1 + Math.sin(t * 0.7) * 0.4) * live, br = Math.sin(t * 1.7 + 1);
    const trem = weak ? Math.sin(t * 31) * 0.012 + Math.sin(t * 17) * 0.01 : 0;
    // channels (alive pose + overlays)
    let chestX = 0.02 * br + trem, headX = 0.03 * Math.sin(t * 0.8 + 1) + (weak ? 0.14 : 0), headY = 0.16 * Math.sin(t * 0.6), headZ = 0.03 * Math.sin(t * 0.5) + trem * 2, jaw = 0.06 + 0.4 * Math.max(0, Math.sin(t * 0.7) - 0.75) + (weak ? 0.22 + 0.1 * Math.sin(t * 9) : 0);
    let armHz = 0.05 * Math.sin(t * 1.3), armHx = 0, armHy = 0, handZ = 0.1 * Math.sin(t * 2.1), armOx = 0.04 * Math.sin(t * 1.1), armOz = 0.03 * Math.sin(t * 1.5), robeZ = 0.02 * Math.sin(t * 0.9), robeFwd = 0;
    let orb = (1 + 0.18 * Math.sin(t * 3) + 0.1 * (flick(t, 1) - 0.5)) * (weak ? 0.85 + 0.3 * flick(t * 1.4, 2) : 1), eyes = 1 + 0.25 * (flick(t, 3) - 0.5) + (weak ? 0.3 * Math.sin(t * 11) : 0), flash = 1, bolt = 0;
    if (clip === 'hit') {
      const e = Math.exp(-3.2 * k), w = Math.sin(k * Math.PI * 3.2);
      chestX += -0.3 * e * (k < 0.12 ? k / 0.12 : 1) + 0.06 * w * e; headX += -0.35 * e; headY += 0.3 * w * e; jaw += 0.6 * e; armHz += 0.4 * e; armOx += -0.3 * e; robeFwd = -2.5 * e; robeZ += 0.06 * w * e;
      flash = 1 + 1.7 * Math.max(0, 1 - k * 3.2); eyes += 1.4 * Math.max(0, 1 - k * 2.5); orb += 0.8 * e;
    } else if (clip === 'attack') {
      const wind = easeOut(seg(k, 0, 0.32)), strike = easeOut(seg(k, 0.32, 0.5)), back = easeInOut(seg(k, 0.62, 1)), a = wind * (1 - strike), s = strike * (1 - back);
      chestX += -0.3 * a + 0.28 * s; headX += -0.3 * a + 0.1 * s; jaw += 0.9 * (wind * (1 - back)); armHz += 0.9 * a - 0.5 * s; armHx += -0.5 * a + 1.5 * s; armHy += -0.3 * s;
      armOx += -0.4 * a + 0.5 * s; handZ += 0.4 * a; robeFwd = 3 * s - 1.5 * a; orb += 1.6 * Math.max(0, wind * (1 - 0.8 * back)); eyes += 1.5 * wind * (1 - back);
      bolt = seg(k, 0.4, 1);
    }
    // soul flames
    for (let i = 0; i < 3; i++) {
      if (i >= n) continue;
      const a = t * 0.55 + i * 2.0944, R = 24 + 1.5 * Math.sin(t * 0.8 + i), vy = 7 + 4.5 * Math.sin(t * 1.1 + i * 2) + hov * 0.5;
      const out = clip === 'defeated' ? 1 - easeIn(seg(k, 0, 0.4)) : 1;
      A.move('soul' + i, Math.sin(a) * R, vy + (clip === 'defeated' ? 14 * seg(k, 0, 0.4) : 0), Math.cos(a) * R * 0.75);
      A.rot('soul' + i, 0.15 * Math.sin(t * 5 + i), 0, 0.18 * Math.sin(t * 4 + i * 2));
      const so = 1.25 * Math.max(0.001, out);
      A.scl('soul' + i, so * (1 + 0.1 * Math.sin(t * 9 + i)), so * (1.1 + 0.18 * Math.sin(t * 7 + i * 3)), so);
      A.glow('soul' + i, 0.9 + 0.3 * flick(t, i * 5));
    }
    // dead pose (state 0, and the 'defeated' clip): the robe slumps into a heap, the ribcage drops in front of it, the
    // skull rolls off, the crown and orb land beside it. Parts are pinned to model-space poses, staggered in time.
    const d = (a, b, f = easeInOut) => f(seg(kd, a, b));
    const slump = d(0.05, 0.6, easeInOut), fall = d(0.0, 0.5, easeInOut), hd = d(0.2, 0.8, bounceOut), cr = d(0.25, 0.9, bounceOut), ob = d(0.3, 0.95, bounceOut), sp = d(0.1, 0.5);
    A.move('robe', 0, hov, robeFwd * live * 0.3);
    A.rot('robe', 0, 0, robeZ * live);
    A.scl('robe', lerp(1, 1.5, slump), lerp(1, 0.4, slump), lerp(1, 1.5, slump));
    A.move('chest', 0, hov, robeFwd * live);
    A.rot('chest', chestX * live, 0, 0);
    A.scl('chest', 1, 1 + 0.012 * br * live, 1);
    A.pin('chest', DEAD.chest[0], DEAD.chest[1], fall);
    A.rot('head', headX * live, headY * live, headZ * live);
    A.pin('head', DEAD.head[0], DEAD.head[1], hd);
    A.rot('jaw', jaw * live + 0.8 * kd, 0, 0);
    A.rot('crown', 0, 0, weak ? -0.34 : 0);
    A.move('crown', weak ? -1 : 0, weak ? 0.5 : 0, 0);
    A.pin('crown', DEAD.crown[0], DEAD.crown[1], cr);
    A.glow('gems', (0.9 + 0.4 * flick(t, 8)) * live);
    A.glow('eyes', eyes * (1 - sp));
    A.rot('armH', armHx * live, armHy * live, armHz * live);
    A.rot('handH', 0, 0, handZ * live);
    A.rot('armO', armOx * live, 0, armOz * live);
    A.pin('armH', DEAD.armH[0], DEAD.armH[1], fall);
    A.pin('armO', DEAD.armO[0], DEAD.armO[1], fall);
    A.pin('orb', DEAD.orb[0], DEAD.orb[1], ob);
    A.glow('orb', dead && clip !== 'defeated' ? 0.5 + 0.12 * Math.sin(t * 2) : orb * (1 - 0.6 * ob));
    A.rot('collarR', 0, 0, 0.05 * Math.sin(t * 1.9) * live + 0.05 * (clip === 'hit' ? -Math.exp(-3 * k) : 0));
    A.rot('collarL', 0, 0, -0.05 * Math.sin(t * 1.9 + 1) * live);
    if (clip === 'attack') { A.rot('collarR', 0, 0, 0.35 * pulse(k)); A.rot('collarL', 0, 0, -0.35 * pulse(k)); }
    A.vis('bolt', bolt > 0 && bolt < 1);
    if (bolt > 0) { A.move('bolt', 3 * bolt, -2 * bolt, 34 * bolt); const s = 1 - 0.5 * seg(bolt, 0.6, 1); A.scl('bolt', s * (0.6 + 0.8 * seg(bolt, 0, 0.2))); A.glow('bolt', 1.05); }
    A.flash(flash);
  };
  return r.model(anim, { THREE: build.THREE });
}

const state = (n) => ({ THREE }) => { build.THREE = THREE; return build(n); };
export default {
  id: 'lich',
  voxel: BOSS_VOXEL,
  states: { 3: state(3), 2: state(2), 1: state(1), 0: state(0) },
  fx: { glow: '#8cffbe', particles: 'wisps', float: false }, // 2D says float: true; the 3D lich hovers by itself (see animate)
};
