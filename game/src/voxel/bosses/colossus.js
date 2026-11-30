// The Colossus (January, Frozen peak) as a voxel boss: an ice giant rising from a snow bank, beard of frost, glowing eyes.
// 2D twin: src/assets/bosses/colossus.js. Contract: docs/ranked-game-voxel.md "Boss module".
//
// Parts: bank (root), torso > head > beard, torso > armR/armL > foreR/foreL. Idle: breathing, slow nod, beard sway,
// eyes and cracks pulse, frost glints twinkle. Hit: recoils with a white flash. Attack: raises the right fist and
// slams it into the bank. Defeated: on states 3..1 the giant crumples; on state 0 the pieces (chest chunks, arms, head,
// beard) fall from where they stood and lie in a heap with the head on its side, X eyes. State n = heroes still to
// strike: 3 whole, 2 cracks and a spike gone, 1 cracks glow and the right eye dims, 0 the heap.
import {
  Grid3, fill, set, Sup, Box, Ext, AND, OR, NOT, hex, INK, CYAN, WHITE, glowCell, glowKit, flash, clamp, lerp, seg, smooth, easeOut,
  bounce, pulse, Taper, recolor, inlay, scar, dots, surf, part,
} from './lib/glacier.js';

const SNOW = () => hex('gBeard'), ROCK = () => hex('gRock');
const CAP = (g, test, y0, mat = SNOW()) => recolor(g, (x, y, z, m) => (y >= y0 && test(x + 0.5, y + 0.5, z + 0.5) ? mat : undefined));

// ---- grids ----
// Built for few triangles (the budget counts the outline hull too): rounded boxes (Sup) and flat plates instead of
// ellipsoids and cones, big single-colour planes, a handful of seams.
const plate = (g, mat, pts, z0, z1) => fill(g, mat, Ext(pts, z0, z1)); // a flat spike: triangle / polygon in x-y, extruded in z
function bankGrid() {
  const g = Grid3(80, 12, 48), c = hex('gSnowB'), up = (y0, y1) => (x, y, z) => y >= y0 && y < y1;
  fill(g, c, AND(Sup(40, 0, 24, 37, 60, 21, 3), up(0, 6)));
  fill(g, hex('gSnowB', 0), AND(Sup(40, 0, 24, 29, 60, 15, 3), up(0, 9)));
  fill(g, c, AND(Sup(17, 0, 37, 12, 60, 8, 3), up(0, 4))); fill(g, c, AND(Sup(64, 0, 36, 11, 60, 8, 3), up(0, 3)));
  for (const [x, y, z] of [[12, 5, 36], [66, 4, 40], [28, 7, 40], [53, 7, 40], [6, 6, 24], [74, 6, 26]]) set(g, x, Math.max(0, surf(g, x, z, 'y')), z, WHITE);
  return g;
}

const TORSO = { w: 52, h: 24, d: 28, cx: 26, cz: 14 };
function torsoGrid(L, mask) {
  const g = Grid3(TORSO.w, TORSO.h, TORSO.d), { cx, cz } = TORSO, base = hex('gI1'), seam = hex('gI2');
  const hw = (y) => 23 - 7 * (y / 24), hd = (y) => 12 - 3 * (y / 24);
  fill(g, base, (x, y, z) => (!mask || mask(x, y, z)) && (Math.abs(x - cx) / hw(y)) ** 4 + (Math.abs(z - cz) / hd(y)) ** 4 <= 1);
  recolor(g, (x, y) => (y === 8 || y === 16 ? seam : undefined)); // two strata lines
  // rock patches with snow on top (the grey boulders of the 2D art)
  for (const [x, y, z, rx, ry, rz] of [[cx - 12, 8, 24, 5, 4.5, 4], [cx + 13, 5, 23, 6, 4, 4.5]]) {
    const e = Sup(x, y, z, rx, ry, rz, 3);
    fill(g, ROCK(), (px, py, pz) => (!mask || mask(px, py, pz)) && e(px, py, pz) && Math.abs(px - cx) < hw(py) + 3);
    CAP(g, e, y + ry * 0.35);
  }
  if (L >= 1) crack(g, [[cx + 9, 22], [cx + 10, 17], [cx + 8, 13]], 'cr1', L >= 2);
  if (L >= 2) {
    crack(g, [[cx - 10, 21], [cx - 9, 16], [cx - 11, 12], [cx - 9, 7]], 'cr2', true);
    crack(g, [[cx + 6, 19], [cx + 7, 14], [cx + 5, 10], [cx + 6, 5]], 'cr3', true);
    crack(g, [[cx - 1, 23], [cx, 20]], 'cr4', false);
  }
  return g;
}
// A crack: dark line, and with glow a cyan line of light right beside it (like the 2D ln2).
function crack(g, pts, id, glow, axis = 'z') {
  scar(g, pts, INK, axis, 2);
  if (glow) scar(g, pts.map(([a, b]) => [a + 2, b]), glowCell(id, CYAN), axis);
}

const HEAD = { w: 40, h: 34, d: 26, cx: 20, cz: 11 };
function headGrid(L, dead) {
  const g = Grid3(HEAD.w, HEAD.h, HEAD.d), { cx, cz } = HEAD, ice = hex('gI3'), brow = hex('gI2');
  const hw = (y) => lerp(10, 14.5, y / 18);
  fill(g, ice, (x, y, z) => y < 18 && (Math.abs(x - cx) / hw(y)) ** 4 + (Math.abs(z - cz) / 9.5) ** 4 <= 1);
  fill(g, brow, AND(Box(cx - 14, 10.5, cz - 2, cx + 14, 13.5, cz + 11.8), (x, y, z) => (Math.abs(x - cx) / (hw(y) + 1.6)) ** 4 + (Math.abs(z - cz) / 11.6) ** 4 <= 1));
  fill(g, brow, Ext([[cz + 6, 12.5], [cz + 13.5, 8], [cz + 13, 5], [cz + 7, 5]], cx - 2.5, cx + 2.5, 'x'));
  for (const sx of [-1, 1]) fill(g, ice, Sup(cx + sx * 8, 6.5, cz + 6.5, 4.5, 3.6, 3.6, 3));
  // crown: flat ice plates
  const spike = (x0, x1, y0, y1, xt, tip, hw2) => plate(g, ice, [[x0, y0], [x1, y0], [xt + tip, y1 - 0.01], [xt, y1]], cz - hw2, cz + hw2);
  const tri = (cxs, y0, w, yt, dx, h) => plate(g, ice, [[cxs - w, y0], [cxs + w, y0], [cxs + dx, yt]], cz - h, cz + h);
  tri(cx, 15, 5.5, 33, 0, 3); // centre
  tri(cx - 9, 15, 4.2, 29, -3, 2.6); // inner left
  tri(cx + 9, 15, 4.2, L < 2 ? 30 : 20, L < 2 ? 3 : 1, 2.6); // inner right (snapped off from state 1)
  tri(cx - 14, 10, 3.6, 23, -5, 2); tri(cx + 14, 10, 3.6, 22, 5, 2); // outer
  tri(cx - 5, 15, 3, 27, -1, 2); tri(cx + 5, 15, 3, 26, 1, 2); // back row (same plates shifted behind)
  // eyes: dark sockets, glowing pupils (lifted into glow meshes), or X marks when beaten
  const sock = (x0, id, lit) => {
    inlay(g, x0 - 1, dead ? 5 : 6, x0 + 6, 10, INK, 2);
    if (dead) { // beaten: a pale X (6 x 5, two voxels thick) on a dark socket, readable at game distance
      for (let i = 0; i < 5; i++) for (const a of [i, i + 1, 4 - i, 5 - i]) { const s = surf(g, x0 + a, 5 + i, 'z'); if (s >= 0) set(g, x0 + a, 5 + i, s, '#e4f6ff'); }
      return;
    }
    if (!lit) return;
    for (let b = 6; b < 9; b++) for (let a = 0; a < 5; a++) { const s = surf(g, x0 + a, b, 'z'); if (s >= 0) set(g, x0 + a, b, s, glowCell(id, (a === 2 || a === 1) && b === 8 ? WHITE : b >= 7 ? CYAN : '#3cc4e0')); }
  };
  sock(cx - 10, 'eyeR', true); sock(cx + 5, 'eyeL', L < 2);
  if (L >= 1) crack(g, [[cx - 9, 16], [cx - 8, 14], [cx - 10, 11]], 'cr5', L >= 2);
  if (L >= 2) crack(g, [[cx + 3, 17], [cx + 4, 15], [cx + 3, 13]], 'cr6', true);
  return g;
}

const BEARD = { w: 36, h: 28, d: 11, cx: 18 };
function beardGrid() {
  const g = Grid3(BEARD.w, BEARD.h, BEARD.d);
  const poly = [[6, 26], [30, 26], [34, 20], [31, 13], [29, 9], [27, 4], [25, 10], [22, 6], [20, 0], [18, 9], [15, 2], [13, 10], [10, 6], [8, 12], [5, 9], [3, 15], [2, 21]];
  const shrink = (kx, ky) => poly.map(([x, y]) => [18 + (x - 18) * kx, 26 - (26 - y) * ky]);
  fill(g, SNOW(), Ext(poly, 0, 7)); // three layers, each narrower and shorter: a beard with a jagged hem and a bulky front
  fill(g, SNOW(), Ext(shrink(0.82, 0.8), 7, 9));
  fill(g, SNOW(), Ext(shrink(0.6, 0.5), 9, 11));
  for (const [x, x2] of [[18, 18], [13, 11], [23, 25], [8, 5], [28, 31]]) scar(g, [[x, 22], [x2, 5]], hex('gBeard', 2), 'z'); // strands
  return g;
}

const ARM = { w: 28, h: 56, d: 28, px: 14, py: 40, pz: 14 }; // pivot = the shoulder
const ELBOW = [14, 28, 19];
function armGrid(withFore = false) {
  const g = Grid3(ARM.w, ARM.h, withFore ? 50 : ARM.d), [px, py, pz] = [ARM.px, ARM.py, ARM.pz];
  const pauld = Sup(px, py, pz, 10, 7, 9.5, 3.4);
  fill(g, hex('gI3'), pauld);
  tri(g, px + 1, py + 5, 4, py + 16, 2, 2.6); tri(g, px - 6, py + 5, 3.2, py + 12, -2, 2.2); tri(g, px + 8, py + 3, 2.6, py + 8, 4, 2);
  fill(g, hex('gI1'), Sup(14, 33, 16.5, 7.4, 10, 7.8, 4)); // upper arm and elbow: one block
  CAP(g, pauld, py + 3.2);
  recolor(g, (x, y) => (y === 29 ? hex('gI2') : undefined));
  dots(g, [[px + 7, py + 6, pz + 5, WHITE]]);
  if (withFore) merge2(g, foreGrid(), ELBOW[0] - FORE.ex, ELBOW[1] - FORE.ey, ELBOW[2] - FORE.ez);
  return g;
}
const tri = (g, cxs, y0, w, yt, dx, h) => plate(g, hex('gI3'), [[cxs - w, y0], [cxs + w, y0], [cxs + dx, yt]], ARM.pz - h, ARM.pz + h);
const FORE = { w: 28, h: 30, d: 34, ex: 14, ey: 24, ez: 8 }; // pivot = the elbow
function foreGrid() {
  const g = Grid3(FORE.w, FORE.h, FORE.d);
  fill(g, hex('gI1'), Sup(14, 22, 15.5, 7.2, 4.8, 9.5, 4));
  const fist = Sup(14, 19, 24, 8.5, 7.5, 8, 3.4);
  fill(g, ROCK(), AND(fist, Box(0, 0, 0, 28, 30, 31))); CAP(g, fist, 22.5);
  plate(g, hex('gI3'), [[8.5, 25], [13.5, 25], [10, 31]], 22, 25); plate(g, hex('gI3'), [[15, 25], [19.5, 25], [19, 30]], 24, 27);
  recolor(g, (x, y, z, m) => (m === ROCK() && z > 27 && x % 5 === 2 ? hex('gRock', 2) : undefined));
  return g;
}
function merge2(dst, src, dx, dy, dz) {
  for (let z = 0; z < src.d; z++) for (let y = 0; y < src.h; y++) for (let x = 0; x < src.w; x++) { const m = src.v[(z * src.h + y) * src.w + x]; if (m) set(dst, x + dx, y + dy, z + dz, m); }
}
const mirror = (g) => { const o = Grid3(g.w, g.h, g.d); for (let z = 0; z < g.d; z++) for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) o.v[(z * g.h + y) * g.w + (g.w - 1 - x)] = g.v[(z * g.h + y) * g.w + x]; return o; };
const mirrorGlow = (g) => { for (let i = 0; i < g.v.length; i++) if (typeof g.v[i] === 'string' && g.v[i][0] === '@') g.v[i] = g.v[i].replace('R#', 'L#'); return g; };

// ---- the standing giant ----
function standing(L, THREE) {
  const glow = glowKit(THREE);
  const bank = { grid: bankGrid(), pivot: [40, 0, 24], at: [0, 0, 0] };
  const T = { grid: torsoGrid(L), pivot: [TORSO.cx, 0, TORSO.cz], at: [0, 5, 0], parent: 'bank' };
  const H = { grid: headGrid(L, false), pivot: [HEAD.cx, 0, HEAD.cz], at: [0, 23, 1], parent: 'torso' };
  const B = { grid: beardGrid(), pivot: [BEARD.cx, 26, 0], at: [0, 6, 3], parent: 'head' };
  const aR = armGrid(), fR = foreGrid();
  // frost glints on the pauldrons twinkle (glow markers)
  const sp = (g, list) => dots(g, list.map(([x, y, z, id]) => [x, y, z, glowCell(id, WHITE)]));
  sp(aR, [[ARM.px - 4, ARM.py + 8, ARM.pz + 4, 'sparkA'], [ARM.px + 4, ARM.py + 6, ARM.pz + 8, 'sparkB']]);
  const aL = mirrorGlow(mirror(aR)), fL = mirror(fR);
  const AR = { grid: aR, pivot: [ARM.px, ARM.py, ARM.pz], at: [-20, 19, 0], parent: 'torso' };
  const AL = { grid: aL, pivot: [ARM.w - ARM.px, ARM.py, ARM.pz], at: [20, 19, 0], parent: 'torso' };
  const FR = { grid: fR, pivot: [FORE.ex, FORE.ey, FORE.ez], at: [ELBOW[0] - ARM.px, ELBOW[1] - ARM.py, ELBOW[2] - ARM.pz], parent: 'armR' };
  const FL = { grid: fL, pivot: [FORE.w - FORE.ex, FORE.ey, FORE.ez], at: [-(ELBOW[0] - ARM.px), ELBOW[1] - ARM.py, ELBOW[2] - ARM.pz], parent: 'armL' };
  const parts = { bank, torso: T, head: H, beard: B, armR: AR, armL: AL, foreR: FR, foreL: FL };
  for (const [name, p] of Object.entries(parts)) glow.take(name, p.grid, p.pivot);
  const px = L >= 2 ? 1 : 0; // the left eye (viewer's right) is out from state 1 (L = 2)
  return {
    parts,
    animate(p, { clip, t, k = 0 }, { scale } = {}) {
      const s = scale ?? 1 / 16, off = (n, x, y, z) => { p[n].position.x += x * s; p[n].position.y += y * s; p[n].position.z += z * s; };
      const sin = Math.sin;
      const lv = { eyeR: 0.8 + 0.2 * sin(t * 2.1), eyeL: px ? 0 : 0.8 + 0.2 * sin(t * 2.1 + 1), '*': 0.6 + 0.4 * (0.5 + 0.5 * sin(t * 1.3)), sparkA: sin(t * 3.1) > 0.3 ? 1 : 0, sparkB: sin(t * 3.1 + 2.4) > 0.3 ? 1 : 0 };
      // idle layer (always): breathing, nodding, sway
      const br = 0.5 + 0.5 * sin(t * 1.5);
      p.torso.scale.y += 0.014 * br; p.torso.scale.x += 0.006 * br;
      p.head.rotation.x += 0.035 * sin(t * 1.1); p.head.rotation.y += 0.07 * sin(t * 0.55);
      p.beard.rotation.x += 0.05 * sin(t * 1.1 - 0.8); p.beard.rotation.z += 0.035 * sin(t * 0.9);
      p.armR.rotation.x += 0.03 * sin(t * 1.5 + 0.5); p.armL.rotation.x += 0.03 * sin(t * 1.5 + 1.1);
      p.armR.rotation.z += 0.015 * br; p.armL.rotation.z -= 0.015 * br;
      let fl = 0;
      if (clip === 'hit') {
        const e = k < 0.18 ? k / 0.18 : 1 - smooth(seg(k, 0.18, 1)); fl = e;
        p.torso.rotation.x -= 0.16 * e; off('torso', 0, -0.8 * e, -2.5 * e);
        p.head.rotation.x -= 0.2 * e; p.head.rotation.z += 0.12 * sin(k * 30) * (1 - k);
        p.armR.rotation.x += 0.25 * e; p.armL.rotation.x += 0.25 * e; p.armR.rotation.z -= 0.2 * e; p.armL.rotation.z += 0.2 * e;
        p.beard.rotation.x += 0.3 * e;
        lv.eyeR = lv.eyeL = px ? lv.eyeR : 1 + 2 * e; if (px) lv.eyeR = 1 + 2 * e;
        off('bank', 0, -0.4 * e, 0);
      } else if (clip === 'attack') {
        const wind = smooth(seg(k, 0, 0.4)), slam = easeOut(seg(k, 0.4, 0.5)), back = smooth(seg(k, 0.55, 1));
        const raise = wind * (1 - slam) + 0, down = slam * (1 - back);
        p.armR.rotation.x += -2.9 * raise + 0.25 * down; p.foreR.rotation.x += -0.5 * raise + 0.4 * down; p.armR.rotation.z -= 0.3 * raise;
        p.armL.rotation.x += -0.5 * wind * (1 - back); p.armL.rotation.z += 0.3 * wind * (1 - back);
        p.torso.rotation.x += -0.14 * wind * (1 - slam) + 0.2 * down; p.torso.rotation.y += 0.22 * wind * (1 - slam) - 0.12 * down; off('torso', 0, -1.2 * down, 2.2 * down);
        p.head.rotation.x += -0.25 * wind * (1 - slam) + 0.25 * down; p.beard.rotation.x += 0.4 * down;
        const roar = 0.8 * wind + 1.2 * (k > 0.4 && k < 0.7 ? 1 : 0); lv.eyeR = 1 + roar; if (!px) lv.eyeL = 1 + roar;
        lv['*'] = 1 + roar; fl = 0.2 * pulse(k, 0.38, 0.6);
        if (k > 0.44 && k < 0.8) off('bank', 0, -0.9 * sin((k - 0.44) / 0.36 * Math.PI * 3) * (1 - seg(k, 0.44, 0.8)), 0);
      } else if (clip === 'defeated') {
        const e = smooth(seg(k, 0, 0.75)), bo = bounce(seg(k, 0.1, 0.8));
        // (the real beaten pose is state 0, the heap; on a whole giant this is a stagger: he sags, the head drops, the arms hang)
        p.torso.rotation.x += 0.16 * bo; p.torso.scale.y -= 0.1 * e; off('torso', 0, -2.5 * bo, 1.5 * bo);
        p.head.rotation.x += 0.28 * e; p.head.rotation.z += 0.12 * e; off('head', 0, -1.5 * e, 2 * e);
        p.beard.rotation.x += 0.4 * e; p.armR.rotation.x += 0.35 * e; p.armL.rotation.x += 0.35 * e; p.armR.rotation.z -= 0.18 * e; p.armL.rotation.z += 0.18 * e;
        const out = 1 - smooth(seg(k, 0.1, 0.5)); lv.eyeR *= out; lv.eyeL *= out; lv['*'] *= out; lv.sparkA = lv.sparkB = 0;
      }
      flash(p, 0.3 * fl);
      glow.set(p, s, lv);
    },
  };
}

// ---- the heap (beaten) ----
function heap(THREE) {
  const glow = glowKit(THREE), up = (n) => n;
  const lowMask = (x, y, z) => y < (x < 14 || (x > 30 && x < 38) ? 6 : 9), leftMask = (x, y) => y >= 9 && x >= 26, rightMask = (x, y) => y >= 9 && x < 26;
  const tp = { w: TORSO.w, h: TORSO.h, d: TORSO.d };
  const parts = {
    bank: { grid: bankGrid(), pivot: [40, 0, 24], at: [0, 0, 0] },
    chestLow: { grid: torsoGrid(2, lowMask), pivot: [TORSO.cx, 0, TORSO.cz], at: [0, 3, -5] },
    chestL: { grid: torsoGrid(2, leftMask), pivot: [TORSO.cx, 9, TORSO.cz], at: [19, 11, -16] },
    chestR: { grid: torsoGrid(2, rightMask), pivot: [TORSO.cx, 9, TORSO.cz], at: [-19, 10, -12] },
    head: { grid: headGrid(2, true), pivot: [HEAD.cx, 9, HEAD.cz], at: [0, 12, 22] },
    beard: { grid: beardGrid(), pivot: [BEARD.cx, 14, 5], at: [0, 8, 30] },
    armR: { grid: armGrid(true), pivot: [ARM.px, ARM.py, ARM.pz], at: [-30, 7, 4] },
    armL: { grid: mirror(armGrid(true)), pivot: [ARM.w - ARM.px, ARM.py, ARM.pz], at: [30, 7, 8] },
    blockA: { grid: iceBlock(10, 8, 9, 'gI1'), pivot: [5, 0, 4.5], at: [-20, 3, 27] },
    blockB: { grid: iceBlock(8, 7, 8, 'gI3'), pivot: [4, 0, 4], at: [22, 3, 26] },
    blockC: { grid: iceBlock(10, 13, 9, 'gI2'), pivot: [5, 0, 4.5], at: [-26, 4, -10] },
  };
  // standing pose (k = 0 of the defeated clip) and resting pose of each piece: at (voxels), rotation (radians), fall delay
  const rest = {
    bank: { r: [0, 0, 0], st: [0, 0, 0], d: 0 }, chestLow: { r: [0, 0.05, 0], st: [0, 5, 0], d: 0.3 },
    chestL: { r: [0.35, 0.5, -0.95], st: [0, 14, 0], d: 0.16 }, chestR: { r: [0.2, -0.5, 0.85], st: [0, 14, 0], d: 0.2 },
    head: { r: [-0.1, 0.1, 0.1], st: [0, 37, 1], d: 0.08 }, beard: { r: [-0.85, 0.0, 0.04], st: [0, 23, 9], d: 0.14 },
    armR: { r: [0, 0, -1.35], st: [-20, 24, 0], d: 0.1 }, armL: { r: [0, 0, 1.35], st: [20, 24, 0], d: 0.12 },
    blockA: { r: [0, 0.4, 0.1], st: [-8, 22, 6], d: 0.22 }, blockB: { r: [0.1, -0.5, 0], st: [10, 26, 8], d: 0.26 }, blockC: { r: [0, 0.8, -0.1], st: [-18, 18, 0], d: 0.18 },
  };
  for (const [name, p] of Object.entries(parts)) glow.take(name, p.grid, p.pivot);
  return {
    parts,
    animate(p, { clip, t, k = 0 }, { scale } = {}) {
      const s = scale ?? 1 / 16, sin = Math.sin;
      const kk = clip === 'defeated' ? k : 1; // the heap is the rest pose
      let fl = 0, shake = 0;
      for (const [name, r] of Object.entries(rest)) {
        const e = name === 'bank' ? 1 : bounce(seg(kk, r.d, r.d + 0.55)), j = p[name], base = parts[name].at;
        j.position.x += (r.st[0] - base[0]) * (1 - e) * s; j.position.y += (r.st[1] - base[1]) * (1 - e) * s; j.position.z += (r.st[2] - base[2]) * (1 - e) * s;
        j.rotation.x += r.r[0] * e; j.rotation.y += r.r[1] * e; j.rotation.z += r.r[2] * e;
        if (name === 'head') j.scale.multiplyScalar(1 + 0.22 * e);                      // the head is the focus of the heap
      }
      if (clip === 'defeated') { // before they fall the pieces tremble; the ground shakes as they land
        const trem = seg(k, 0, 0.12) * (1 - seg(k, 0.12, 0.2));
        for (const n of ['chestL', 'chestR', 'head', 'armR', 'armL', 'beard']) { p[n].position.x += sin(k * 160 + n.length) * 0.5 * trem * s; }
        shake = 0.6 * pulse(k, 0.3, 0.85) * sin(k * 90);
        fl = 0.5 * pulse(k, 0.04, 0.2);
      } else if (clip === 'hit') { fl = 0.4 * pulse(k, 0, 0.35); p.head.position.y += 0.5 * pulse(k, 0, 0.3) * s; }
      p.bank.position.y += shake * s;
      flash(p, fl);
      glow.set(p, s, { '*': 0 });
    },
  };
}
function iceBlock(w, h, d, mat) {
  const g = Grid3(w, h, d);
  fill(g, hex(mat), (x, y, z) => Math.abs(x - w / 2) / (w / 2) < 1 && y < h && Math.abs(z - d / 2) / (d / 2) < 1 && (Math.abs(x - w / 2) / (w / 2)) ** 3 + (y < h * 0.5 ? 0 : ((y - h * 0.5) / (h * 0.5)) ** 2) + (Math.abs(z - d / 2) / (d / 2)) ** 3 <= 1.15);
  scar(g, [[2, h - 3], [w - 3, 3]], hex('gI2', 3), 'z');
  return g;
}

export default {
  id: 'colossus',
  voxel: 1 / 18,
  states: {
    3: ({ THREE }) => standing(0, THREE),
    2: ({ THREE }) => standing(1, THREE),
    1: ({ THREE }) => standing(2, THREE),
    0: ({ THREE }) => heap(THREE),
  },
  fx: { glow: '#7ff6ff', particles: 'snow' },
};
