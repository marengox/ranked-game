// The Gatekeeper (November, Haunted tower), as a voxel boss: an iron knight with a portcullis in his chest, a burning
// visor, spiked pauldrons and a ring of keys on his fist (one key per hero still to strike). 2D twin:
// src/assets/bosses/gatekeeper.js. Contract: docs/ranked-game-voxel.md "Boss module".
//   3 / 2  whole (2: one key fewer)   1  weak: bars bend and one is gone, a visor eye goes out, plates crack, the furnace flickers
//   0      beaten: he has collapsed forward onto his knees, arms hanging to the ground, the helm dropped to one side with the visor dark;
//          the portcullis lies almost flat on the ground in front of him (propped about 28 degrees so it still reads), the keys lie flat around it
// All states share one part hierarchy, so the 'defeated' clip plays on any state and ends in the state-0 pose.
// Parts: hips > (torso > (head > eyeR, eyeL; gate; heart; padR; padL; armR > fistR; armL > fistL > key0-2), legR > shinR, legL > shinL).
import { rig, col, tone, mix, Ell, Box, Cap, AND, OR, NOT, Cone, Taper, Rb, hero,
  seg, lerp, easeOut, easeIn, easeInOut, bounceOut, pulse, flick } from './lib/haunted.js';
import { BOSS_VOXEL } from '../contract.js';

function build(n) {
  const weak = n === 1, dead = n === 0, hurt = weak || dead;
  const r = rig({ voxel: BOSS_VOXEL });
  const iron = (s, x, y, z) => tone('ironG', s, x, y, z), IRON_D = (s, x, y, z) => tone('ironD', s, x, y, z);
  const crack = (p, list, c = '#0a0a16') => {
    for (const [x0, y0, x1, y1] of list) for (let i = 0; i <= 9; i++) {
      const x = lerp(x0, x1, i / 9) + (i % 2) * 0.5, y = lerp(y0, y1, i / 9), z = p.front(x, y);
      if (z !== null) { p.put(x, y, z, c); p.put(x + 1, y, z, c); }
    }
  };
  const rivets = (p, list) => { for (const [x, y] of list) p.paintFront(x, y, '#d8dcec', 1); };
  const ARCH = (x, y) => Math.abs(x) < 8.3 && y > 18.5 && (y < 23.2 || x * x + (y - 23.2) ** 2 <= 8.3 * 8.3);

  // ---- hips: pelvis, leather belt, tassets ----
  r.part('hips', { box: [-14, 10, -8, 14, 19, 8], joint: [0, 14, 0] }, (p) => {
    p.fill((x, y, z) => iron(1.4 + (z < 0 ? 0.5 : 0), x, y, z), Rb(0, 13.2, 0, 11, 3.4, 6.4, 4));
    p.fill((x, y, z) => tone('leatherG', 1.0 + (z < 0 ? 0.6 : 0.1), x, y, z), Rb(0, 16.4, 0, 12.6, 1.8, 7.8, 5));
    p.fill(col('gold', 1), Box(-2.5, 14.9, 7, 2.5, 18, 8.3)); p.fill(col('gold', 0), Box(-1.5, 15.7, 8, 1.5, 17.2, 8.6)); p.carve(Box(-0.5, 16, 8, 0.5, 16.9, 9));
    for (const sx of [-1, 1]) p.fill((x, y, z) => IRON_D(0.7 + (14 - y) * 0.1, x, y, z), Box(sx > 0 ? 3 : -9, 9.5, 5.5, sx > 0 ? 9 : -3, 15, 7.4)); // tassets
  });

  // ---- legs: thigh at the hip, greave and boot at the knee ----
  for (const [side, nm, sn] of [[-1, 'legR', 'shinR'], [1, 'legL', 'shinL']]) {
    const cx = side * 6.8;
    r.part(nm, { box: [cx - 5, 7, -5, cx + 5, 15, 5], joint: [cx, 13.5, 0], parent: 'hips' }, (p) => {
      p.fill((x, y, z) => iron(1.2 + (z < 0 ? 0.5 : 0) + (side * (x - cx) > 2 ? 0.2 : 0), x, y, z), Rb(cx, 11, 0, 4.7, 4, 4.7, 6));
      p.fill((x, y, z) => iron(0.2, x, y, z), Rb(cx, 8.8, 3.5, 3.6, 2.8, 1.8, 3)); // knee cop
    });
    r.part(sn, { box: [cx - 6, 0, -6, cx + 6, 9, 10], joint: [cx, 8, 0.5], parent: nm }, (p) => {
      p.fill((x, y, z) => iron(1.3 + (z < 0 ? 0.5 : 0), x, y, z), Rb(cx, 5.2, 0, 4.4, 3.6, 4.4, 6));
      p.fill((x, y, z) => iron(1.0 + (3 - y) * 0.15, x, y, z), Rb(cx, 1.8, 2, 5.3, 1.9, 6.6, 4)); // boot
      p.fill(col('ironD', 2), Box(cx - 5, 0, -3, cx + 5, 0.01 + 0.5, 8)); p.carve(Box(cx - 5, 0, -3, cx + 5, 0.4, 8));
      if (hurt) crack(p, [[cx - 2, 7, cx, 3]]);
    });
  }

  // ---- torso: iron chest with a recessed arch, collar, spiked pauldrons ----
  r.part('torso', { box: [-16, 15, -9, 16, 36, 10], joint: [0, 16, 0], parent: 'hips' }, (p) => {
    const body = Rb(0, 25, 0, 13, 9.2, 7.8, 5);
    p.fill((x, y, z) => iron(1.0 + (z < 0 ? 0.6 : 0) + (y > 30 ? -0.5 : 0) + (Math.abs(x) > 10.5 ? 0.3 : 0), x, y, z), body);
    // recessed arch with a dark furnace behind it, and a bevelled frame
    p.fill((x, y, z) => iron(0.1 + (y > 28 ? 0 : 0.5), x, y, z), (x, y, z) => z > 6 && ARCH(x / 1.17, y - 0.2 * (y > 23 ? 1 : 0)) && !ARCH(x, y) && body(x, y, z));
    p.carve((x, y, z) => z > 4.2 && ARCH(x, y));
    p.fill(col('voidH'), (x, y, z) => z > 2.6 && z <= 4.2 && ARCH(x, y) && body(x, y, z));
    p.fill((x, y, z) => IRON_D(0.9 + (z < 0 ? 0.5 : 0), x, y, z), Rb(0, 33.6, 0, 6.8, 1.8, 5.8, 3)); // gorget
    rivets(p, [[-11.5, 28], [11.5, 28], [-11, 21], [11, 21], [-4, 33], [4, 33], [-11.5, 24.5], [11.5, 24.5]]);
    if (hurt) crack(p, [[-11, 31, -9.5, 27], [-9.5, 27, -11, 22], [10, 30, 8.5, 25], [8.5, 25, 10.5, 20]]);
  });
  r.part('gate', { box: [-11, 17, 3, 11, 37, 9], joint: [0, 26, 6], parent: 'torso' }, (p) => {
    // the portcullis: five bars and rails inside the arch (bent when weak, one bar gone). Beaten, it has come off the chest: it
    // is drawn taller, with a pointed arch and a heavy frame of its own, so it reads as a portcullis standing on the ground.
    const POINT = (x, y) => Math.abs(x) < 8.3 && y > 18.5 && y < 23.2 + 10.5 * Math.pow(1 - Math.abs(x) / 8.3, 0.9);
    const GA = dead ? POINT : ARCH;
    const bars = weak ? [[-6, 0.4], [-3, 1.8], [0, -1.2], [3, 2.6], [6, 0]] : [[-6, 0], [-3, 0], [0, 0], [3, 0], [6, 0]];
    bars.forEach(([bx, bend], i) => { if (weak && i === 3) return;
      for (let y = 18.5; y < 36; y++) { if (!GA(bx, y)) continue; const x = bx + bend * Math.sin(((y - 18.5) / 13) * Math.PI) - 0.5; p.fill((X, Y, Z) => tone('ironB', 0.8 + (Z > 6.5 ? -0.3 : 0.4), X, Y, Z), Box(x, y, 4.6, x + 1.8, y + 1.01, 6.8)); }
    });
    for (const ry of dead ? [20.4, 25.6, 30.6] : [21.2, 27]) p.fill((X, Y, Z) => tone('ironG', 0.8, X, Y, Z), (x, y, z) => y >= ry && y < ry + 1.8 && z >= 5.6 && z < 7 && GA(x, y - 0.2));
    for (const bx of [-6, -3, 0, 3, 6]) p.paintFront(bx, 18.8, col('ironD', 2), 1);
    if (weak) crack(p, [[-7, 30, -5, 26]], '#0a0714');
    if (dead) {
      p.fill((x, y, z) => tone('ironG', 0.5 + (y > 28 ? -0.3 : 0.4) + (z > 6.4 ? 0 : 0.5), x, y, z), (x, y, z) => z >= 4.4 && z < 7.4 && POINT(x / 1.18, y - 1.6 * (y > 23 ? 1 : 0)) && !POINT(x, y));
      rivets(p, [[-9.4, 22], [9.4, 22], [-8.4, 27], [8.4, 27], [0, 35]]);
    }
  });
  r.part('heart', { box: [-8, 18, 1, 8, 32, 6], joint: [0, 25, 3], parent: 'torso' }, (p) => { // the furnace behind the bars
    const c = (x, y, z) => tone('lantern', 1.4 + Math.min(1.4, (Math.abs(x) + Math.abs(y - 25) * 0.5) * 0.18), x, y, z);
    p.fill(c, Ell(0, 24.6, 3.4, 4.8, 5.8, 1.1));
    p.fill(col('lantern', 0), Ell(0, 24.2, 3.8, 2, 2.6, 0.8));
  }, { glow: true });
  for (const [side, nm] of [[-1, 'padR'], [1, 'padL']]) {
    r.part(nm, { box: [side < 0 ? -24 : 9, 28, -8, side < 0 ? -9 : 24, 51, 8], joint: [side * 16, 32, 0], parent: 'torso' }, (p) => {
      const cx = side * 16.5;
      p.fill((x, y, z) => iron(0.9 + (z < 0 ? 0.6 : 0) + (y < 31 ? 0.5 : -0.2), x, y, z), Rb(cx, 33, 0, 7.4, 5.4, 6.4, 4));
      p.fill((x, y, z) => IRON_D(0.6, x, y, z), AND(Rb(cx, 31.4, 0, 8, 2, 7, 4), (x, y) => y < 31)); // rim
      for (const [bx, tx, ty, r0] of [[cx + side * 3.5, cx + side * 5.5, 45, 2.4], [cx - side * 2.5, cx - side * 2.5, 48, 2.3]]) p.fill((x, y, z) => iron(0.2 + (50 - y) * 0.05, x, y, z), Taper([bx, 36, 0], [tx, ty, 0], r0, 0.2));
      rivets(p, [[cx + side * 4, 34], [cx - side * 4, 34]]);
      if (hurt) crack(p, [[cx - 3, 37, cx, 32]]);
    });
  }

  // ---- head: helm with a visor slit, breath slits and a crown of portcullis teeth ----
  r.part('head', { box: [-9, 33, -8, 9, 55, 8], joint: [0, 34, 0], parent: 'torso' }, (p) => {
    const helm = Rb(0, 39.4, 0, 7.2, 6.3, 6.4, 6);
    p.fill((x, y, z) => iron(0.9 + (z < -1 ? 0.6 : 0) + (y > 43.5 ? -0.5 : 0), x, y, z), helm);
    p.fill(col('voidH'), (x, y, z) => z < 5.4 && z > 2 && Math.abs(x) < 5.6 && y >= 37.6 && y < 42.4 && helm(x, y, z)); // visor slit
    p.carve((x, y, z) => z >= 5.4 && Math.abs(x) < 5.6 && y >= 37.6 && y < 42.4);
    p.fill((x, y, z) => iron(0.1, x, y, z), (x, y, z) => z > 5 && Math.abs(x) < 6.4 && ((y >= 42.4 && y < 43.4) || (y >= 36.6 && y < 37.6)) && helm(x, y, z)); // visor lips
    for (const x of [-3.5, -1.5, 0.5, 2.5]) p.paintFront(x, 35.6, col('voidH'), 1); // breath slits
    for (const x of [-3.5, -1.5, 0.5, 2.5]) p.paintFront(x, 34.6, col('voidH'), 1);
    p.paintFront(0, 40, col('ironD', 2), 0);
    const teeth = [[0, 3, 7.5], [-3.6, 2.4, 6], [3.6, 2.4, 6], [-6, 0.6, 4.2], [6, 0.6, 4.2], [-2.2, -2.6, 5], [2.2, -2.6, 5], [0, -4.4, 4]];
    for (const [tx, tz, h] of teeth) p.fill((x, y, z) => iron(0.2 + (46 + h - y) * 0.04 + (z < -1 ? 0.5 : 0), x, y, z), Cone(tx, tz, 44.4, 45.4 + h, 1.7, 0.2));
    rivets(p, [[-6, 41], [6, 41]]);
    if (hurt) crack(p, [[3, 45, 4.5, 41], [4.5, 41, 3.4, 38.5]]);
  });
  for (const [side, nm] of [[-1, 'eyeR'], [1, 'eyeL']]) {
    const out = (weak || dead) && (dead || side > 0);
    r.part(nm, { box: [side * 5.4 - 3, 37, 2, side * 5.4 + 3, 43, 7], joint: [side * 3.2, 40, 4], parent: 'head' }, (p) => {
      const lit = (x, y, z) => (out ? tone('lanternX', 1, x, y, z) : tone('lantern', y > 40.3 ? 0.9 : 1.3, x, y, z));
      for (let y = 38; y < 42; y++) for (let x = 0; x < 4; x++) p.put(side * 3.2 - 2 + x, y, 5, lit(side * 3.2 - 2 + x, y, 5));
      if (!out) { p.put(side * 3.2 - 2, 41, 5, '#fffbe8'); p.put(side * 3.2 - 1, 41, 5, '#fffbe8'); p.put(side * 3.2 + 1, 38, 5, '#a85a08'); }
    }, { glow: true });
  }

  // ---- arms and fists ----
  for (const [side, nm, fn] of [[-1, 'armR', 'fistR'], [1, 'armL', 'fistL']]) {
    const sx = side * 17.2, lo = Math.min(sx - 6, sx + 6), hi = Math.max(sx - 6, sx + 6);
    r.part(nm, { box: [lo, 18, -6, hi, 32, 6], joint: [sx, 30, 0], parent: 'torso' }, (p) => {
      p.fill((x, y, z) => IRON_D(0.9 + (z < 0 ? 0.5 : 0) + (30 - y) * 0.04, x, y, z), Rb(sx, 26, 0, 3.8, 5, 3.8, 6)); // upper arm
      p.fill((x, y, z) => iron(1.0 + (z < 0 ? 0.5 : 0), x, y, z), Rb(sx, 21.6, 0.4, 4.4, 3, 4.2, 6)); // elbow guard
      rivets(p, [[sx - 2, 22.5], [sx + 2, 22.5]]);
    });
    r.part(fn, { box: [lo - 1, 5, -6, hi + 1, 21, 8], joint: [sx, 20, 0.5], parent: nm }, (p) => {
      p.fill((x, y, z) => iron(1.1 + (z < 0 ? 0.5 : 0), x, y, z), Rb(sx, 16.8, 0.8, 4.1, 3.6, 4, 6)); // gauntlet cuff
      p.fill((x, y, z) => iron(0.7 + (z < 0 ? 0.5 : 0) + (y < 12 ? 0.3 : 0), x, y, z), Rb(sx, 12.4, 1.6, 4.9, 4.2, 4.7, 5)); // fist
      for (const kx of [-2.4, 0, 2.4]) p.paintFront(sx + kx, 12.6, col('ironD', 2), 1); // knuckle lines
      if (side > 0) { // the key ring
        p.fill((x, y, z) => tone('gold', y > 9 ? 0.7 : 1.4, x, y, z), (x, y, z) => ((x - sx) / 4.2) ** 2 + ((y - 8.6) / 1.9) ** 2 + ((z - 1.6) / 4.2) ** 2 <= 1 && ((x - sx) / 2.6) ** 2 + ((z - 1.6) / 2.6) ** 2 >= 1);
      }
    });
  }
  const keys = dead ? 3 : n;
  for (let i = 0; i < keys; i++) {
    const kx = 17.2;
    r.part('key' + i, { box: [kx - 6, 0, -2, kx + 7, 10, 5], joint: [kx, 9, 1.6], parent: 'fistL' }, (p) => {
      const gold = (x, y, z) => tone('gold', 0.8 + (z < 1 ? 0.5 : 0) + (x > kx ? 0.4 : 0), x, y, z);
      p.fill(gold, Cap([kx, 7, 1.6], [kx, 1.2, 1.6], 0.8)); // shaft
      p.fill(gold, OR((x, y, z) => ((x - kx) / 2.6) ** 2 + ((y - 6.8) / 2.6) ** 2 <= 1 && Math.abs(z - 1.6) < 1 && !(((x - kx) / 1.4) ** 2 + ((y - 6.8) / 1.4) ** 2 <= 1))); // bow
      p.fill(gold, Box(kx, 0.6, 1, kx + 3, 1.8, 2.4)); p.fill(gold, Box(kx, 3, 1, kx + 3, 4.2, 2.4)); // bit
      p.fill(hero[i], Box(kx - 0.5, 6.2, 2.4, kx + 0.5, 7.4, 3)); // a tinted gem in the bow
    });
  }

  // ---- animation ----
  const DEAD = { // where the pieces end up (model space, voxels): [joint position, euler rotation]
    gate: [[0, 8, 20], [-1.2, 0, -0.1]],                  // lies almost flat on the ground in front of him, its far edge propped (28 degrees)                  // the portcullis stands on the ground in front of him, a little askew
    key0: [[-28, 2, 36], [-1.45, 0, 1.3]], key1: [[29, 2, 36], [-1.45, 0, -1.4]], key2: [[-33, 2, 22], [-1.45, 0, 1.75]],
  };
  // the collapsed pose (model space, radians): hips and legs, then the torso pitched forward about the hips, and the rest relative to it
  const P = { hipsY: 0, hipsZ: 6, thigh: 0.6, shin: 1.0, splay: 0.15, torso: 1.4, headX: 0.3, headY: 0.3, headZ: 0.45, armR: -0.95, armL: -1.05, armSplay: 0.3 };
  const anim = (A, { clip, t, k }) => {
    const kd = clip === 'defeated' ? k : dead ? 1 : 0, live = 1 - kd;
    const br = Math.sin(t * 1.5), sway = Math.sin(t * 0.7);
    let torsoX = 0.012 * br, torsoY = 0.05 * sway, headX = 0.04 * Math.sin(t * 0.9), headY = 0.18 * Math.sin(t * 0.55), armRX = 0.06 * Math.sin(t * 1.5 + 0.5), armLX = 0.06 * Math.sin(t * 1.5 + 1.5), armZ = 0.02 * br;
    let hipsY = 0, hipsZ = 0, shake = 0, heart = 0.85 + 0.25 * Math.sin(t * 2.2) + 0.2 * (flick(t, 4) - 0.5), eyes = 1 + 0.2 * (flick(t, 7) - 0.5), flash = 1, gateUp = 0.3 * Math.sin(t * 1.3), elbow = 0, keySwing = 1;
    if (weak) { heart = 0.45 + 0.4 * flick(t * 1.6, 3); torsoX += 0.05; headX += 0.12; shake = 0.1; eyes = 1 + 0.5 * Math.sin(t * 13) * Math.sin(t * 3); }
    if (clip === 'hit') {
      const e = Math.exp(-3.4 * k), w = Math.sin(k * Math.PI * 3.4);
      hipsZ = -2.4 * e; torsoX += -0.22 * e + 0.05 * w * e; headX += -0.3 * e; headY += 0.35 * w * e; armRX += 0.5 * e; armLX += 0.5 * e; shake += 1.2 * e; keySwing = 1 + 4 * e;
      flash = 1 + 1.6 * Math.max(0, 1 - k * 3.2); eyes += 1.3 * Math.max(0, 1 - k * 2.5); heart += 0.8 * e; gateUp += 2 * e * w;
    } else if (clip === 'attack') { // an overhead double slam
      const wind = easeOut(seg(k, 0, 0.38)), slam = easeIn(seg(k, 0.38, 0.52)), back = easeInOut(seg(k, 0.66, 1)), up = wind * (1 - slam), down = slam * (1 - back);
      armRX += -2.6 * up - 0.5 * down; armLX += -2.6 * up - 0.5 * down; torsoX += -0.2 * up + 0.38 * down; headX += -0.25 * up + 0.3 * down; hipsZ = 1.5 * down - 1 * up; hipsY = -1.6 * down; eyes += 1.4 * (wind * (1 - back)); heart += 1.6 * (wind * (1 - back));
      gateUp += 4 * up; keySwing = 1 + 3 * down; shake += 0.5 * seg(k, 0.5, 0.62) * (1 - back);
      elbow = 0;
    }
    const d = (a, b, f = easeInOut) => f(seg(kd, a, b));
    const sit = d(0.1, 0.65, easeIn), slump = d(0.35, 0.9, easeOut), drop = d(0.25, 0.85, bounceOut);
    const jit = shake * Math.sin(t * 47);
    // beaten: he collapses forward onto his knees and falls on the portcullis, arms hanging to the ground, the helm dropped to one side
    A.move('hips', jit * 0.3 * live, -P.hipsY * sit + hipsY * live, -P.hipsZ * sit + hipsZ * live);
    A.rot('hips', 0, 0, 0.012 * sway * live);
    for (const [s, nm, sn] of [[-1, 'legR', 'shinR'], [1, 'legL', 'shinL']]) {
      A.rot(nm, P.thigh * sit, 0, s * P.splay * sit);
      A.rot(sn, P.shin * sit, 0, 0);
    }
    A.rot('torso', torsoX * live + P.torso * slump, torsoY * live, armZ * live + 0.04 * slump);
    A.scl('torso', 1, 1 + 0.01 * br * live, 1);
    A.rot('head', headX * live + P.headX * slump, headY * live + P.headY * slump, P.headZ * slump);
    A.move('head', 0, 0, 0);
    for (const nm of ['eyeR', 'eyeL']) A.glow(nm, eyes * (1 - d(0.05, 0.4)));
    A.glow('heart', heart * (1 - d(0.05, 0.45)));
    A.rot('armR', armRX * live + P.armR * slump, 0, -0.04 * live - P.armSplay * slump);
    A.rot('armL', armLX * live + P.armL * slump, 0, 0.04 * live + P.armSplay * slump);
    A.rot('padR', 0, 0, 0.03 * br * live + 0.08 * slump); A.rot('padL', 0, 0, -0.03 * br * live - 0.08 * slump);
    A.move('gate', jit * 0.6 * live, gateUp * live, 0);
    A.scl('gate', 1 + 0.65 * drop);
    A.pin('gate', DEAD.gate[0], DEAD.gate[1], drop);
    for (let i = 0; i < keys; i++) {
      const a = Math.sin(t * 2.2 + i * 1.7) * 0.18 * keySwing;
      A.rot('key' + i, 0.1 * Math.sin(t * 1.9 + i) * keySwing * live, 0, (a + (i - 1) * 0.42) * live);
      A.scl('key' + i, 1 + 1.4 * d(0.2, 0.8));
      A.pin('key' + i, DEAD['key' + i][0], DEAD['key' + i][1], d(0.2 + i * 0.05, 0.8, bounceOut));
    }
    A.flash(flash);
  };
  return r.model(anim, { THREE: build.THREE });
}

const state = (n) => ({ THREE }) => { build.THREE = THREE; return build(n); };
export default {
  id: 'gatekeeper',
  voxel: BOSS_VOXEL,
  states: { 3: state(3), 2: state(2), 1: state(1), 0: state(0) },
  fx: { glow: '#ffbe50', particles: 'embers', float: false },
};
