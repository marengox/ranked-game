// The Void (May, Meadow route), voxel version: a tear in the bright meadow with one eye; its size is its health and
// the grass creeps back over its edges as heroes strike. A hovering lens-shaped slab: a glowing lavender rim (jagged,
// with crystal spikes), a black recess with stars, and a big eye floating in it. Torn-off meadow chunks orbit it.
// States (heroes still to strike): 3 full size, 2 a fifth smaller with grass on the rim, 1 small, the eye half shut and
// grass all round, 0 sealed: a short stitched seam with gold stitches, hedges and flowers. Parts: pool (ground
// shadow, root), rift (the slab, root), eye, lid, spikes, sparks (twinkling crosses), grass, chunks (orbit), wave (attack
// shockwave). Same ramps as src/assets/bosses/void.js. Facing +z, floats (fx.float), ~49 voxels tall.
import { makeModel, Ell, Taper, both, not, rigFor, flashAll, lerp, smooth, easeOut, pulse, rng } from './lib/meadow.js';

const SC = { 3: 1, 2: 0.8, 1: 0.58 };
const FLOWERS = [['#ff6a4a', '#ffe27a'], ['#ffffff', '#ffd34d'], ['#6a9cff', '#ffd34d'], ['#ffc4dc', '#ffd34d'], ['#ffe27a', '#e07a2a'], ['#b99cff', '#ffd34d'], ['#ffffff', '#ffd34d']];
const GRASS = ['#2f8f3c', '#4cb454', '#82d46c'];

function build(n) {
  const m = makeModel(), sealed = n === 0, hurt = n === 1, sc = SC[n] ?? 1, grow = 3 - n;
  const Wh = 14 * sc, Ht = 46 * sc, y0 = 3, cyc = y0 + Ht / 2, EZ = 4;      // tear: half width, height, bottom, centre height, rim depth
  const cx = (y) => 2.4 * sc * Math.sin(y / 9);
  const t = (y) => (y - y0) / Ht;
  const half = (y, extra = 0) => { const u = t(y); if (u < 0 || u > 1) return -1; const j = (((Math.floor(y) * 7) % 5) - 2) * 0.9; return Wh * Math.pow(Math.sin(Math.PI * u), 1.05) + j * Math.min(1, sc + 0.2) + extra + (Math.floor(y) * 3 % 11 === 0 ? 2 : 0); };

  // ---- ground pool (root) ----
  const pr = sealed ? 12 : 8 + 14 * sc;
  const pool = m.part('pool', { box: [-pr - 3, 0, -pr * 0.6 - 3, pr + 3, 2, pr * 0.6 + 3], pivot: [0, 0, 0] });
  const pd = (x, z) => Math.hypot(x / pr, z / (pr * 0.58));
  if (!sealed) {
    pool.fill('#1e0e38', (x, y, z) => y < 1 && pd(x, z) < 0.62);
    pool.fill('#3c2266', (x, y, z) => y < 1 && pd(x, z) >= 0.62 && pd(x, z) < 0.88);
    pool.fill('#5a4a9a', (x, y, z) => y < 1 && pd(x, z) >= 0.88 && pd(x, z) < 1 && Math.floor(Math.atan2(z, x) * 4) % 2 === 0);
  } else {
    pool.fill('#4cb454', (x, y, z) => y < 1 && pd(x, z) < 0.7);
    pool.fill('#2f8f3c', (x, y, z) => y < 1 && pd(x, z) >= 0.7 && pd(x, z) < 0.9 && Math.floor(Math.atan2(z, x) * 3) % 2 === 0);
  }

  // ---- the tear itself ----
  let rift;
  if (!sealed) {
    rift = m.part('rift', { box: [-Wh - 9, y0 - 1, -EZ - 2, Wh + 9, y0 + Ht + 1, EZ + 2], pivot: [0, cyc, 0] });
    const inside = (x, y) => half(y, 0) >= 0 && Math.abs(x - cx(y)) <= half(y, 0);
    const rimIn = (x, y) => half(y, 3) >= 0 && Math.abs(x - cx(y)) <= half(y, 3);
    // rim bands: glowing inner edge, lavender body, purple outer edge; full depth
    rift.fill('#7c52c0', (x, y, z) => z >= -EZ && z < EZ && rimIn(x, y));
    rift.fill('#c8a4f6', (x, y, z) => z >= -EZ + 1 && z < EZ - 0.5 && half(y, 2) >= 0 && Math.abs(x - cx(y)) <= half(y, 2));
    rift.fill('#efe0ff', (x, y, z) => z >= -EZ + 1 && z < EZ && half(y, 1) >= 0 && Math.abs(x - cx(y)) <= half(y, 1));
    // the recess: carve out the front and back, leave a 2-voxel black wall in the middle
    rift.carve((x, y, z) => inside(x, y) && (z >= 0.8 || z < -1.2));
    rift.fill('rift', (x, y, z) => inside(x, y) && z >= -1.2 && z < 0.8);
    // stars on both faces of the wall: the sprite's twinkle palette, deterministic
    const r = rng(7 + n);
    for (let y = Math.ceil(y0 + 2); y < y0 + Ht - 1; y++) for (let x = -Wh - 2; x <= Wh + 2; x++) {
      if (!inside(x + cx(y), y) || half(y, 0) < 1.5) continue;
      const q = r(); if (q > 0.035) continue;
      const c = q < 0.01 ? '#ffffff' : q < 0.02 ? '#9be8ff' : q < 0.028 ? '#ffb8e8' : '#5a4a9a';
      const X = Math.floor(x + cx(y));
      rift.put(X, y, 0, c); if (r() < 0.5) rift.put(X, y, -1, c);
    }
    // crystal spikes: a few long shards on the rim break the outline (own part so they can flicker)
    const sp = m.part('spikes', { box: [-Wh - 12, y0 - 2, -9, Wh + 12, y0 + Ht + 6, 9], pivot: [0, cyc, 0], parent: 'rift', shade: 0.4 });
    const r2 = rng(31 + n);
    for (let i = 0; i < (hurt ? 5 : 8); i++) {
      const y = y0 + Ht * (0.12 + 0.76 * (i + r2() * 0.5) / (hurt ? 5 : 8)), side = i % 2 ? 1 : -1, bx = cx(y) + side * (half(y, 2.5) - 0.5);
      const len = (3 + r2() * 5) * (0.6 + 0.4 * sc), dy = (r2() - 0.3) * len, dz = (r2() - 0.5) * 5;
      sp.fill(i % 3 ? '#c8a4f6' : '#efe0ff', Taper([bx, y, dz * 0.2], [bx + side * len, y + dy, dz], 1.6, 0.4));
    }
  }
  const eyeY = Math.round(cyc), es = hurt ? 0.7 : 1, u = 0.82;
  const EX = cx(eyeY);
  let eye = null, lid = null;
  if (!sealed) {
    const rx = 14 * u * es + 1, ry = 9 * u * es + 0.6, rz = 7.4 * es + 0.5;
    eye = m.part('eye', { box: [EX - rx - 1, eyeY - ry - 1, -rz - 1, EX + rx + 1, eyeY + ry + 1, rz + 1], pivot: [EX, eyeY, 0], parent: 'rift', shade: 0 });
    eye.fill('eyew', Ell(EX, eyeY, 0, rx, ry, rz));
    eye.stain('viris', both((x, y, z) => ((x - EX - 0.4) / (7 * u * es)) ** 2 + ((y - eyeY) / (7.6 * u * es + 0.4)) ** 2 <= 1, (x, y, z) => Math.abs(z) > 3));
    eye.stain('pup', both((x, y, z) => ((x - EX - 0.4) / 1.6) ** 2 + ((y - eyeY) / (7 * u * es + 0.3)) ** 2 <= 1, (x, y, z) => Math.abs(z) > 3));
    for (const side of [1, -1]) for (const [dx, dy] of [[-2, 2], [-1, 2], [-2, 1]]) { const z = side > 0 ? eye.frontZ(EX + dx, eyeY + dy) : null; if (z !== null) eye.put(EX + dx, eyeY + dy, z, '#ffffff'); }
    // upper lid: a black cap over the eye (half shut when hurt, blinks otherwise)
    lid = m.part('lid', { box: [EX - rx - 3, eyeY - 2, -rz - 3, EX + rx + 3, eyeY + ry + 3, rz + 3], pivot: [EX, eyeY, 0], parent: 'rift', shade: 0 });
    const o = Ell(EX, eyeY, 0, rx + 1.3, ry + 1.3, rz + 1.2), inn = Ell(EX, eyeY, 0, rx + 0.2, ry + 0.2, rz + 0.1);
    lid.fill('rift', both(o, not(inn), (x, y, z) => y > eyeY + 0.3 && z > -1));
    // sparkles twinkling in the recess
    [[-0.55, 0.62], [0.5, -0.5], [0.42, 0.45]].forEach(([fx, fy], i) => {
      const x = EX + fx * Wh * 0.9, y = cyc + fy * Ht * 0.4, c = i === 1 ? '#c8b0ff' : '#ffffff';
      const P = m.part(`spark${i}`, { box: [x - 3, y - 3, -1, x + 3, y + 3, 3], pivot: [x, y, 1.2], parent: 'rift', shade: 0 });
      P.paint([[x, y, 1, '#ffffff'], [x - 1, y, 1, c], [x + 1, y, 1, c], [x, y - 1, 1, c], [x, y + 1, 1, c], [x, y + 2, 1, c], [x, y - 2, 1, c], [x - 2, y, 1, '#8a6ad8'], [x + 2, y, 1, '#8a6ad8']]);
    });
    // grass creeping over the edges as heroes strike
    if (grow > 0) {
      const g = m.part('grass', { box: [-Wh - 12, y0 - 1, -7, Wh + 12, y0 + Ht + 8, 7], pivot: [0, cyc, 0], parent: 'rift', shade: 0 });
      const rg = rng(3 + n);
      for (let y = Math.ceil(y0 + 3); y < y0 + Ht - 4; y += 3) for (const sd of [-1, 1]) {
        if (((y * 5 + sd + 9) % 3) >= grow) continue;
        const X = Math.round(cx(y) + sd * (half(y, 3) + 0.6)), h = 4 + Math.floor(rg() * 3);
        for (const z of [-2, 1]) for (let k = 0; k < h; k++) {
          g.put(X - sd * (k > 2 ? 1 : 0), y + k, z, k > 2 ? GRASS[2] : GRASS[1]); g.put(X + sd - sd * (k > 2 ? 1 : 0), y + k, z, k > 2 ? GRASS[1] : GRASS[0]);
        }
      }
      for (const [x, c] of [[-0.3, 0], [0.45, 1]].slice(0, grow)) g.flower(Math.round(cx(y0 + 3) + x * Wh), y0 + 2, 5, FLOWERS[c === 0 ? 1 : 3][0], '#ffd34d', 2);
    }
  } else {
    // ---- sealed: a short stitched seam, hedges and flowers ----
    const h = 15, sw = (y) => 3.6 * Math.pow(Math.sin(Math.PI * Math.max(0, Math.min(1, y / (2 * h)))), 0.8) + 0.8 + ((Math.floor(y) * 7) % 5 === 0 ? 1 : 0);
    const sx = (y) => 1.4 * Math.sin(y / 5);
    rift = m.part('rift', { box: [-9, 1, -5, 9, 2 * h + 3, 5], pivot: [0, h, 0] });
    rift.fill('rim', (x, y, z) => y >= 1 && y < 2 * h + 1 && Math.abs(x - sx(y)) <= sw(y - 1) && z >= -3 && z < 3);
    rift.fill('rift', (x, y, z) => y >= 1 && y < 2 * h + 1 && Math.abs(x - sx(y)) <= sw(y - 1) - 1.5 && z >= -3.5 && z < 3.5);
    for (let y = 5; y < 2 * h - 1; y += 4) for (let k = -3; k <= 3; k++) if (Math.abs(k) <= sw(y) + 0.5) { rift.put(Math.round(sx(y)) + k, y + (k % 2 ? 0 : 1), 3, '#ffe27a'); rift.put(Math.round(sx(y)) + k, y + (k % 2 ? 0 : 1), -4, '#ffe27a'); }
    for (const [x, y] of [[-1, 14], [2, 21], [-2, 9]]) rift.put(x, y, 3, '#ffffff');
    const hedge = m.part('hedges', { box: [-20, 0, -12, 20, 8, 14], pivot: [0, 0, 0], shade: 0.7 });
    hedge.fill('hedge', Ell(-10, 2, 0, 8, 3.6, 5.5)); hedge.fill('hedge', Ell(10, 2, 0, 8, 3.6, 5.5)); hedge.fill('hedge', Ell(0, 1.4, 8, 6.5, 2.8, 4));
    hedge.fill('hedge2', Ell(-12, 4, 1, 3, 1.5, 2.5)); hedge.fill('hedge2', Ell(11, 4.5, -1, 3, 1.5, 2.5));
    const flora = m.part('flora', { box: [-18, 0, -10, 18, 20, 16], pivot: [0, 0, 0], shade: 0 });
    const rf = rng(11);
    [[-8, 0, 12], [8, -2, 14], [-7, 3, 15], [9, 3, 11], [-12, -3, 9], [6, 5, 8], [-5, 8, 7], [13, 4, 6], [-14, 3, 6]].forEach(([x, z, hh], i) => {
      for (let k = 0; k < hh - 2; k++) { flora.put(x, 4 + k, z, '#58b43e'); if (k % 3 === 1) flora.put(x + (x < 0 ? 1 : -1), 4 + k, z, '#8ede5e'); }
      flora.flower(x, 4 + hh, z, FLOWERS[i % FLOWERS.length][0], FLOWERS[i % FLOWERS.length][1], 2.1);
    });
    flora.flower(-17, 2, 7, '#ffc4dc', '#ffd34d', 2.4); flora.flower(17, 2, 8, '#ffffff', '#ffd34d', 2.4);
    for (let i = 0; i < 3; i++) { const P = m.part(`spark${i}`, { box: [-3, -3, -3, 3, 3, 3], pivot: [0, 0, 0], shade: 0 }); P.paint([[0, 0, 0, '#ffffff'], [-1, 0, 0, '#fff3b0'], [1, 0, 0, '#fff3b0'], [0, 1, 0, '#fff3b0'], [0, -1, 0, '#fff3b0']]); }
  }
  // ---- torn-off meadow chunks orbiting the tear (fewer as it weakens) ----
  const chunks = sealed ? 0 : n + 1;
  for (let i = 0; i < chunks; i++) {
    const s = hurt ? 0.8 : 1, r = rng(50 + i), c = m.part(`chunk${i}`, { box: [-5, 0, -5, 5, 8, 5], pivot: [0, 4, 0], shade: 0.8 });
    c.fill('wood', Ell(0, 3, 0, 3.4 * s, 2.6 * s, 3 * s)); c.fill('hedge', both(Ell(0, 4, 0, 3.8 * s, 2.2 * s, 3.4 * s), (x, y) => y > 4)); c.fill('hedge2', Ell(0.3, 6, 0, 1.4, 1, 1.4));
    if (i % 2 === 0) c.flower(0.5, 7.4, 0, FLOWERS[(i * 2 + 1) % 7][0], '#ffd34d', 1.5);
    c.fill('rim', Ell(0, 0.6, 0, 1.5, 1.2, 1.5));
  }
  // ---- attack shockwave on the ground ----
  const wave = !sealed ? m.part('wave', { box: [-26, 0, -16, 26, 2, 16], pivot: [0, 0, 0], shade: 0 }) : null;
  if (wave) wave.fill('#c8a4f6', (x, y, z) => y < 1 && Math.abs(Math.hypot(x / 25, z / 15) - 0.9) < 0.07);

  return m.build((parts, { clip = 'idle', t = 0, k = 0 }, { scale } = {}) => {
    const R = rigFor(parts, scale ?? 1 / 16), tt = t;
    const h = clip === 'hit' ? pulse(k, 0.15) : 0;
    const slump = clip === 'defeated' ? easeOut(k) : 0;
    let roar = 0;                                                           // attack: gather (negative), burst open
    if (clip === 'attack') roar = k < 0.3 ? -0.5 * Math.sin(Math.PI * k / 0.3) : smooth((k - 0.3) / 0.15) * (1 - smooth((k - 0.55) / 0.45));
    const bob = Math.sin(tt * 1.3), flick = Math.sin(tt * 9) * Math.sin(tt * 5.3);
    if (sealed) {
      const stitch = clip === 'defeated' ? 1 - slump : 0;                     // the seam is stitched shut: starts open, closes
      R.scale('rift', 1 + 0.25 * stitch, 1 + 0.5 * stitch + 0.02 * bob, 1 + 0.5 * stitch);
      R.move('rift', 0, 0, 0);
      for (let i = 0; i < 3; i++) { const f = (tt * 0.3 + i * 0.34) % 1; R.move(`spark${i}`, [-7, 6, 1][i] + 2 * Math.sin(tt + i * 2), 4 + 30 * f, [4, 5, 7][i]); R.scale(`spark${i}`, Math.sin(Math.PI * f) * 1.1 + 0.05); }
      R.scale('flora', 1, 1 + 0.02 * Math.sin(tt * 1.6), 1);
      flashAll(parts, 0.5 * h, 0xffffff);
      return;
    }
    // the tear: hovers, breathes, sways; strike = stretches wide and bulges; hit = jerks back and flashes
    const lift = (clip === 'defeated' ? -6 * slump : 0);
    R.move('rift', 0, 1.1 * bob + lift, -3.5 * h + 2 * roar);
    R.rot('rift', -0.1 * h, 0.35 * Math.sin(tt * 0.5) * 0.3, 0.035 * Math.sin(tt * 0.9) + 0.06 * h * Math.sin(k * 24));
    R.scale('rift', 1 + 0.03 * Math.sin(tt * 1.7) + 0.28 * roar - 0.14 * h - 0.5 * slump, 1 + 0.015 * Math.sin(tt * 1.7 + 1) + 0.08 * roar + 0.08 * h - 0.55 * slump, 1 + 0.35 * roar);
    R.scale('pool', 1 + 0.04 * Math.sin(tt * 1.7) + 0.3 * roar - 0.4 * slump, 1, 1 + 0.04 * Math.sin(tt * 1.7) + 0.3 * roar - 0.4 * slump);
    // the eye looks around (it also follows a strike), narrows when hit, closes when beaten
    const look = clip === 'attack' ? 0.2 : 1;
    R.rot('eye', 0.18 * Math.sin(tt * 0.43 + 1) * look, 0.32 * Math.sin(tt * 0.6) * look, 0);
    R.move('eye', 0, 0, 3.5 * Math.max(0, roar));
    const open = hurt ? -0.45 : -1.3, blink = hurt ? 0 : smooth(1 - Math.abs(((tt % 5.2) - 5.05) / 0.12)) * (tt % 5.2 > 4.9 ? 1 : 0);
    R.rot('lid', lerp(open + 0.04 * Math.sin(tt * 1.4) - 0.3 * Math.max(0, roar), 1.45, Math.max(blink, 0.8 * h, slump)), 0, 0);
    R.rot('spikes', 0, 0, 0.012 * flick); R.scale('spikes', 1 + 0.05 * flick + 0.25 * roar);
    for (let i = 0; i < 3; i++) if (parts[`spark${i}`]) { const s = 0.6 + 0.6 * Math.abs(Math.sin(tt * (1.6 + i * 0.7) + i * 2)); R.scale(`spark${i}`, s, s, s); R.rot(`spark${i}`, 0, 0, tt * 0.4); }
    // orbiting chunks: a ring around the tear, faster when it strikes
    for (let i = 0; i < chunks; i++) {
      const a = tt * (0.55 + 0.12 * i) * (i % 2 ? -1 : 1) + i * (6.283 / chunks) + 2.5 * Math.max(0, roar), rr = 1 + 0.06 * Math.max(0, roar);
      R.move(`chunk${i}`, Math.cos(a) * (Wh + 11) * rr, cyc - 4 + 7 * Math.sin(a * 1.7 + i) + (i - 1) * 3 - 12 * slump, Math.sin(a) * 15 * rr);
      R.rot(`chunk${i}`, 0.3 * Math.sin(tt + i), tt * 0.7 + i, 0.25 * Math.cos(tt * 0.8 + i));
    }
    if (parts.wave) { const ws = clip === 'attack' ? 0.35 + 1.1 * smooth((k - 0.25) / 0.75) : 0.01; R.scale('wave', ws, 1, ws); R.show('wave', clip === 'attack' && k > 0.25 && k < 0.98); }
    flashAll(parts, clip === 'hit' ? 0.4 * pulse(k, 0.15) : clip === 'attack' ? 0.16 * Math.max(0, roar) : 0, clip === 'attack' ? 0xa858ff : 0xffffff);
  });
}

export default {
  id: 'void',
  states: { 3: () => build(3), 2: () => build(2), 1: () => build(1), 0: () => build(0) },
  fx: { glow: '#a858ff', particles: 'sparks', float: true },
};
