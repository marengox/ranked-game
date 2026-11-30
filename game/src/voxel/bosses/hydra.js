// The Hydra (March, Frozen peak) as a voxel boss: an ice serpent with three necks rising from a frozen lake, one live
// head per hero still to strike. 2D twin: src/assets/bosses/hydra.js. Contract: docs/ranked-game-voxel.md "Boss module".
//
// Parts: lake (root); per neck i (0 left, 1 centre, 2 right) six segments n<i>s<j> chained root to tip, a head h<i> on
// the last one and its lower jaw j<i>; state 0 adds three ice crystals. The curve of every neck lives in animate()
// (each segment is rotated a little more than the one before), so idle is a travelling wave along the neck.
// Idle: necks sway in a wave, heads turn, jaws twitch, eyes glow. Hit: the live heads snap back with a flash. Attack:
// the heads lunge at the viewer one after another, jaws wide. Defeated: the necks droop onto the lake. State n = heroes
// still to strike = live heads: a struck head freezes (pale ice blue, X eyes) and lies slumped; 0 = all three frozen and
// ice crystals break through the hole.
import {
  Grid3, fill, set, Sup, Box, Ext, AND, hex, INK, CYAN, WHITE, glowCell, glowKit, flash, clamp, lerp, seg, smooth, easeOut,
  bounce, pulse, recolor, inlay, scar, dots, surf,
} from './lib/glacier.js';

const NSEG = 6, PITCH = 7, SIDE = [-1, 0, 1];
// per neck: angle from vertical of each segment (cumulative, radians, + = outward) and forward lean, alive and slumped
const ALIVE = [[0.3, 0.6, 0.75, 0.6, 0.3, 0.0], [0, 0, 0, 0, 0, 0], [0.3, 0.6, 0.75, 0.6, 0.3, 0.0]];
const ALIVE_X = [[0.05, 0.1, 0.15, 0.2, 0.15, 0.05], [0.0, 0.1, 0.22, 0.32, 0.3, 0.2], [0.05, 0.1, 0.15, 0.2, 0.15, 0.05]];
// slumped: each neck arches over and drops its head onto the lake in front of it (a semicircle in a slightly outward plane)
const ARCH = [0, 0.45, 1.1, 1.8, 2.5, 3.0];
const SLUMP = [ARCH.map((a) => a * 0.78), ARCH.map(() => 0), ARCH.map((a) => a * 0.78)];
const SLUMP_X = [ARCH.map((a) => a * 0.4), ARCH.map((a) => a * 0.9), ARCH.map((a) => a * 0.4)];

const pal = (froz) => ({
  a: hex(froz ? 'gFroz' : 'gScale'), a2: hex(froz ? 'gFroz2' : 'gScale2'), aHi: hex(froz ? 'gFroz2' : 'gScale', froz ? 1 : 0), aLo: hex(froz ? 'gFroz' : 'gScale', 2),
  belly: hex(froz ? 'gFroz2' : 'gBelly'), horn: hex('gice'),
});

function lakeGrid(dead) {
  const g = Grid3(76, 8, 64), up = (y0, y1) => (x, y) => y >= y0 && y < y1;
  fill(g, hex('gSnowB'), AND(Sup(38, 0, 32, 37, 60, 31, 2.6), up(0, 5)));
  fill(g, hex(dead ? 'gLake2' : 'gLake', 3), AND(Sup(38, 0, 32, 33, 60, 27, 2.6), up(0, 4)));
  fill(g, 0, AND(Sup(38, 0, 30, 19, 60, 14, 2.6), up(1, 8))); // the hole: carve ...
  fill(g, hex(dead ? 'gLake2' : 'gHole', dead ? 2 : 1), AND(Sup(38, 0, 30, 19, 60, 14, 2.6), up(0, 1))); // ... and floor it
  if (dead) { scar(g, [[22, 36], [30, 34], [36, 38], [44, 35], [52, 37], [60, 34]], WHITE, 'y'); scar(g, [[32, 20], [36, 26]], WHITE, 'y'); }
  for (const [x, z] of [[8, 34], [14, 46], [64, 46], [70, 36], [28, 52], [52, 54], [12, 20], [66, 18]]) { const y = surf(g, x, z, 'y'); if (y >= 0) set(g, x, y, z, WHITE); }
  return g;
}
function segGrid(c, r0, r1) {
  const g = Grid3(14, 11, 14), cx = 7, cz = 7;
  fill(g, c.a, (x, y, z) => { const r = lerp(r0, r1, y / 9); return y < 9.5 && (x - cx) ** 2 + (z - cz) ** 2 <= r * r; });
  fill(g, c.a, Sup(cx, 9, cz, r1, 1.6, r1, 2)); // a joint cap so bent segments close up
  recolor(g, (x, y) => (y < 4 ? c.a2 : undefined)); // scale bands, as in the 2D art
  return g;
}
const HEAD = { w: 16, h: 16, d: 28, cx: 8, py: 5, pz: 6 };
function headGrid(c, dead, i) {
  const g = Grid3(HEAD.w, HEAD.h, HEAD.d), { cx } = HEAD;
  fill(g, c.a, Sup(cx, 7, 10, 5.4, 4.4, 6.6, 3)); // skull
  fill(g, c.a, Sup(cx, 5.8, 19, 3.8, 3, 7, 3)); // snout
  fill(g, c.aHi, (x, y, z) => y > 9.2 && Sup(cx, 7, 10, 5.4, 4.4, 6.6, 3)(x, y, z));
  fill(g, c.belly, (x, y, z) => y < 4.6 && z > 10 && Sup(cx, 5.8, 19, 3.8, 3, 7, 3)(x, y, z));
  // swept-back horns (flat plates)
  for (const sx of [-1, 1]) fill(g, dead ? c.a2 : c.horn, Ext([[6, 9.5], [dead ? 3 : 0.5, dead ? 13 : 15.5], [10, 11]], cx + sx * 3.4 - 1, cx + sx * 3.4 + 1, 'x'));
  // eyes
  for (const [x0, id] of [[cx - 5, 'eye' + i + 'a'], [cx + 3, 'eye' + i + 'b']]) {
    inlay(g, x0, 7, x0 + 2, 10, INK, 2);
    if (dead) { for (const [a, b] of [[0, 7], [1, 8], [0, 9], [1, 7], [0, 8], [1, 9]].filter((_, n) => n < 3)) { const s = surf(g, x0 + a, b, 'z'); if (s >= 0) set(g, x0 + a, b, s, '#0c2654'); } continue; }
    for (const [a, b] of [[0, 7], [1, 7], [0, 8], [1, 8]]) { const s = surf(g, x0 + a, b, 'z'); if (s >= 0) set(g, x0 + a, b, s, glowCell(id, a === 1 && b === 8 ? WHITE : CYAN)); }
  }
  dots(g, [[cx - 2, 8, 25, INK], [cx + 1, 8, 25, INK]]);
  if (!dead) dots(g, [[cx - 3, 3, 25, c.horn], [cx + 2, 3, 25, c.horn], [cx - 3, 2, 25, c.horn], [cx + 2, 2, 25, c.horn]]);
  return g;
}
function jawGrid(c, dead) {
  const g = Grid3(12, 8, 22);
  fill(g, c.a2, Sup(6, 2.6, 11, 3.2, 2.2, 9.5, 3)); fill(g, c.belly, (x, y, z) => y < 2.2 && Sup(6, 2.6, 11, 3.2, 2.2, 9.5, 3)(x, y, z));
  fill(g, '#0a1a3c', (x, y, z) => y >= 3.6 && Sup(6, 3.2, 10, 2.6, 1.6, 8, 3)(x, y, z));
  if (!dead) dots(g, [[3, 5, 18, c.horn], [8, 5, 18, c.horn]]);
  return g;
}
function crystal(x0, x1, tx, ty, mat) {
  const w = x1 - x0 + 4, g = Grid3(w, ty + 2, 10), a = 2;
  fill(g, hex('gI3'), Ext([[a, 0], [x1 - x0 + a, 0], [tx - x0 + a, ty]], 1, 9));
  fill(g, hex('gI1'), (x, y, z) => x > tx - x0 + a - 0.3 + (1 - y / ty) * 0.8 && Ext([[a, 0], [x1 - x0 + a, 0], [tx - x0 + a, ty]], 1, 9)(x, y, z));
  return g;
}

function build(n, THREE) {
  const glow = glowKit(THREE), parts = {}, add = (name, grid, pivot, at, parent) => { parts[name] = { grid, pivot, at, ...(parent ? { parent } : {}) }; };
  add('lake', lakeGrid(n === 0), [38, 0, 32], [0, 0, 0]);
  const alive = [0, 1, 2].map((i) => i < n), BASE = [[-9, 3, 4], [0, 3, -3], [9, 3, 4]];
  for (let i = 0; i < 3; i++) {
    const c = pal(!alive[i]);
    for (let j = 0; j < NSEG; j++) add(`n${i}s${j}`, segGrid(c, 5.2 - 0.38 * j, 4.8 - 0.38 * j), [7, 0, 7], j ? [0, PITCH, 0] : BASE[i], j ? `n${i}s${j - 1}` : 'lake');
    add('h' + i, headGrid(c, !alive[i], i), [HEAD.cx, HEAD.py, HEAD.pz], [0, PITCH + 1, 0], `n${i}s${NSEG - 1}`);
    add('j' + i, jawGrid(c, !alive[i]), [6, 3, 4], [0, 2 - HEAD.py + 1, 6 + 4 - HEAD.pz + 4], 'h' + i);
  }
  const crystals = [];
  if (n === 0) for (const [k, [x, z, w, h]] of [[-9, 2, 6, 30], [10, 4, 5, 24], [0, -9, 7, 36]].entries()) { const name = 'ice' + k; add(name, crystal(0, w * 2, w, h), [w + 2, 0, 5], [x, 1, z], 'lake'); crystals.push({ name, d: 0.35 + k * 0.1 }); }
  for (const [name, p] of Object.entries(parts)) glow.take(name, p.grid, p.pivot);

  return {
    parts,
    animate(p, { clip, t, k = 0 }, { scale } = {}) {
      const s = scale ?? 1 / 16, sin = Math.sin;
      const lv = {}; let fl = 0;
      for (let i = 0; i < 3; i++) {
        const frozen = !alive[i], side = SIDE[i], zdir = -side || 0;
        let slump = frozen ? 1 : 0, lunge = 0, recoil = 0, open = 0, eye = 1;
        if (clip === 'defeated' && !frozen) { slump = smooth(seg(k, 0.08 + 0.14 * i, 0.72 + 0.14 * i)); eye = 1 - smooth(seg(k, 0.05 + 0.1 * i, 0.4 + 0.1 * i)); }
        else if (clip === 'defeated') { slump = 1; }
        if (clip === 'attack' && !frozen) {
          const kk = k - 0.12 * i, wind = smooth(seg(kk, 0, 0.3)), strike = easeOut(seg(kk, 0.3, 0.45)), back = smooth(seg(kk, 0.6, 0.95));
          lunge = (strike - wind * 0.35) * (1 - back); open = (0.9 * strike + 0.3 * wind) * (1 - back); eye = 1 + 1.5 * wind * (1 - back); fl = Math.max(fl, 0.12 * pulse(kk, 0.25, 0.5));
          recoil = -0.35 * wind * (1 - strike);
        }
        if (clip === 'hit') { const e = k < 0.15 ? k / 0.15 : 1 - smooth(seg(k, 0.15, 1)); recoil = -0.7 * e * (frozen ? 0.25 : 1); open = frozen ? 0.1 * e : 0.5 * e; eye = frozen ? 1 : 1 + 2 * e; fl = e * 0.6; }
        const idle = frozen ? 0.15 : 1, br = 0.5 + 0.5 * sin(t * 1.6 + i);
        let cumZ = 0, cumX = 0, prevZ = 0, prevX = 0;
        for (let j = 0; j < NSEG; j++) {
          const w = (j + 1) / NSEG;
          let phi = lerp(ALIVE[i][j], SLUMP[i][j], slump), phx = lerp(ALIVE_X[i][j], SLUMP_X[i][j], slump);
          phi += idle * 0.06 * sin(t * 1.25 + i * 2.1 - j * 0.6) * w * (1 - slump * 0.8);
          phx += idle * 0.035 * sin(t * 0.9 + i * 1.3 - j * 0.45) * w + lunge * 1.1 * w + recoil * w;
          if (i === 1 && clip === 'attack' && !frozen) phi += 0;
          const seq = p[`n${i}s${j}`];
          seq.rotation.z += zdir * (phi - prevZ); seq.rotation.x += phx - prevX; prevZ = phi; prevX = phx; cumZ = phi; cumX = phx;
        }
        const h = p['h' + i], jw = p['j' + i];
        h.rotation.z += -zdir * cumZ * 0.95; h.rotation.x += -cumX * (0.8 + 0.12 * slump) + 0.12 * (1 - slump) + 0.3 * slump;
        h.rotation.y += side * 0.45 * (1 - slump * 0.35) + (frozen ? 0 : 0.18 * sin(t * 0.7 + i * 2)) + (i === 1 && !frozen ? 0 : 0);
        jw.rotation.x += (frozen ? 0.14 + 0.1 * slump * 0 : 0.05 + (sin(t * 1.7 + i * 2.2) > 0.82 ? 0.28 : 0) + open) * (frozen && clip === 'defeated' ? 1 : 1);
        if (!frozen) { lv['eye' + i + 'a'] = lv['eye' + i + 'b'] = (0.85 + 0.15 * sin(t * 2.2 + i)) * eye; }
      }
      for (const cr of crystals) { const e = clip === 'defeated' ? bounce(seg(k, cr.d, cr.d + 0.45)) : 1; p[cr.name].scale.y *= 0.05 + 0.95 * e; p[cr.name].scale.x *= 0.4 + 0.6 * e; p[cr.name].scale.z *= 0.4 + 0.6 * e; }
      if (clip === 'defeated') fl = Math.max(fl, 0.3 * pulse(k, 0, 0.25));
      flash(p, 0.3 * fl);
      glow.set(p, s, lv);
    },
  };
}

export default {
  id: 'hydra',
  voxel: 1 / 18,
  states: { 3: ({ THREE }) => build(3, THREE), 2: ({ THREE }) => build(2, THREE), 1: ({ THREE }) => build(1, THREE), 0: ({ THREE }) => build(0, THREE) },
  fx: { glow: '#5ccfc0', particles: 'snow' },
};
