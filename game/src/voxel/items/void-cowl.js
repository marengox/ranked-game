// Cowl of the Void (head, epic): the Void's trophy, voxel version. A deep hood of violet-black cloth with a pointed peak that
// flops back, a pointed mantle over the shoulders (three points in front, two behind, a tail down the back) and, where the face
// should be, a recessed window of black with a field of tiny stars and a rim of violet light, like the rift the boss stands in.
// It hides the crown of the hair and the face. The wearer is still in there: two pale eyes glint in the dark at the real eye
// positions, and the hair (the player's own, taken from what is under the hood) hangs out in two locks at the temples.
// Seen from behind it is plain cloth with a hanging tail. Same ramps and star colours as src/assets/items/void-cowl.js.
import { get, set } from '../engine.js';

const RAMPS = {
  cowl: ['#6a46b0', '#2a1a4c', '#1e1238', '#120a26', '#04020a'],    // the cloth
  cowl2: ['#7a56c0', '#34205c', '#26164a', '#160c2e', '#04020a'],   // the mantle, a little lighter
  rift: ['#1a1238', '#0a0818', '#0a0818', '#05030d', '#05030d'],    // the void inside
  fold: ['#8a62d0', '#4a2c86', '#3a2268', '#24144a', '#04020a'],     // seams and trims: the cloth catching a little light
  nebula: ['#241650', '#150c34', '#150c34', '#0a0620', '#0a0620'],  // a faint nebula band
};
const LIT = '#b48cff', LIT_D = '#7a2cd0';                         // violet rim light on the opening
const STAR = { w: '#ffffff', c: '#9be8ff', p: '#ffc4dc', y: '#ffe27a', l: '#c8b0ff' };
const GLINT = '#d8f6ff', GLINT_HI = '#ffffff', GLINT_D = '#8fb8d8';

// Head grid: gx = x + 13 (cell index; x is the model column, 0 = the face's centre line), gy = y - 23, gz = z + 12.
const CX = 13, WIN_Y0 = 6, WIN_Y1 = 17;           // the window: 15 columns, rows gy 6..17 (model y 29..40)
const winHalf = (gy) => (gy === 17 ? 4 : gy === 16 ? 6 : gy === 6 ? 6 : 7); // an arch: narrower at the top, a hair at the bottom
const inWin = (gx, gy) => gy >= WIN_Y0 && gy <= WIN_Y1 && Math.abs(gx - CX) <= winHalf(gy);

// stars as [column offset from the centre line, row above the window's bottom, colour]; two four-pointed crosses
const STARS = [[-6, 8, 'c'], [-2, 10, 'w'], [5, 9, 'p'], [1, 8, 'y'], [-6, 3, 'l'], [6, 3, 'c'], [0, 5, 'w'], [-4, 1, 'p'], [-6, 1, 'w'], [3, 0, 'c'], [0, 11, 'y'], [6, 7, 'l']];
const CROSSES = [[-3, 9, 'w'], [0, 2, 'c']];

// the most common non-skin material of the low hair under the hood (the player's hair), or null
function hairMaterial(below, body) {
  const n = new Map();
  for (let z = 0; z < below.d; z++) for (let y = 0; y < 14; y++) for (let x = 0; x < below.w; x++) {
    const m = get(below, x, y, z);
    if (m && m !== get(body, x, y, z)) n.set(m, (n.get(m) ?? 0) + 1);
  }
  let best = null, bn = 0;
  for (const [m, c] of n) if (c > bn) { best = m; bn = c; }
  return best;
}

function head(kit) {
  const mat = () => 'cowl';
  const g = kit.shell((x, y) => y + 23 >= 24.5, 2, mat);
  // the peak: layers of a square cone, leaning back, flopping at the tip (gy 23..28; the grid ends at 29)
  const half = [5.5, 4.5, 3.5, 2.5, 1.5, 0.5], zc = [12.5, 12, 11.5, 10.5, 9.5, 8];
  half.forEach((h, i) => kit.fill(g, 'cowl', kit.Box(CX + 0.5 - h, 23 + i, zc[i] - h, CX + 0.5 + h, 24 + i, zc[i] + h)));
  // the window: carve the cloth in front of the skull, paint the black plane on the skull, then rim, stars, glints
  const zs = {}, ys = {};
  for (let gy = WIN_Y0; gy <= WIN_Y1; gy++) for (let gx = CX - 7; gx <= CX + 7; gx++) {
    if (!inWin(gx, gy)) continue;
    const z = kit.frontZ(gx, gy); // the bare skull's surface here (the face is hidden)
    if (z < 0) continue;
    zs[gx + ',' + gy] = z;
    for (let k = z + 1; k < g.d; k++) set(g, gx, gy, k, 0);
    set(g, gx, gy, z, 'rift');
  }
  const surf = (gx, gy) => zs[gx + ',' + gy];
  for (let gy = WIN_Y0 - 1; gy <= WIN_Y1 + 1; gy++) for (let gx = CX - 8; gx <= CX + 8; gx++) {
    if (inWin(gx, gy) || surf(gx, gy) !== undefined) continue;
    const lit = inWin(gx, gy - 1) || inWin(gx + 1, gy); // the rim facing up or to the viewer's left catches the light
    const nb = [[0, 1], [0, -1], [1, 0], [-1, 0]].map(([a, b]) => surf(gx + a, gy + b)).filter((z) => z !== undefined);
    if (!nb.length) continue;
    const zTop = Math.max(...nb) + 2;
    for (let z = zTop; z >= zTop - 1; z--) if (get(g, gx, gy, z)) set(g, gx, gy, z, lit ? LIT : LIT_D);
  }
  const plane = (u, v) => ({ gx: CX + u, gy: WIN_Y0 + v });
  const star = (u, v, c) => { const { gx, gy } = plane(u, v), z = surf(gx, gy); if (z !== undefined && inWin(gx, gy)) set(g, gx, gy, z, c); };
  for (let v = 0; v <= 11; v++) for (let u = -7; u <= 7; u++) { // a faint nebula band running up to the right
    const { gx, gy } = plane(u, v), z = surf(gx, gy);
    if (z !== undefined && Math.abs(v - 0.55 * (u + 7) + 2) < 1.1) set(g, gx, gy, z, 'nebula');
  }
  for (const [u, v, c] of STARS) star(u, v, STAR[c]);
  for (const [u, v, c] of CROSSES) { star(u, v, STAR[c]); for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) star(u + a, v + b, STAR.l); }
  // two pale eyes glint where the wearer's eyes are (columns +-3, +-4, rows 33..35 of the face), brighter than any star
  for (const s of [-1, 1]) for (const c of s > 0 ? [3, 4] : [-4, -3]) for (const r of [33, 34, 35]) {
    const gx = c + 13, gy = r - 23, z = surf(gx, gy);
    if (z !== undefined) set(g, gx, gy, z, r === 33 ? GLINT_D : r === 35 && c === (s > 0 ? 3 : -4) ? GLINT_HI : GLINT);
  }
  // the back: a seam down the middle and a few dim stars, so the cloth reads from behind
  for (let gy = 3; gy < 25; gy++) { const z = kit.backZ(CX, gy, g); if (z >= 0) set(g, CX, gy, z, 'fold'); }
  for (const [u, gy, c] of [[-5, 12, '#8a6ad0'], [4, 9, '#5aa0c0'], [-2, 6, '#b8b0e0'], [6, 15, '#8a6ad0'], [-5, 18, '#5aa0c0'], [3, 20, '#b8b0e0']]) {
    const z = kit.backZ(CX + u, gy, g); if (z >= 0) set(g, CX + u, gy, z, c);
  }
  // the wearer's hair: a lock at each temple, in the colour of the hair under the hood (none for a bald stand-in)
  const hair = hairMaterial(kit.below, kit.body);
  if (hair) for (const s of [-1, 1]) {
    // two columns of different length, hanging past the rim of the opening: a ragged lock
    for (const [dx, y0, y1] of [[0, 8, 14], [1, 9, 12]]) for (let gy = y0; gy <= y1; gy++) {
      const z = surf(s > 0 ? CX + 7 : CX - 7, Math.min(gy, WIN_Y1));
      if (z === undefined) continue;
      for (let k = z; k <= z + 2; k++) set(g, CX + s * (8 + dx), gy, k, hair);
    }
  }
  return g;
}

function torso(kit) {
  // hem: three points at the front, two at the back; valleys 23.5 / 23; the mantle covers the shoulders above it
  const hem = (c, front) => (front
    ? Math.min(23.5, 19 + 1.3 * Math.abs(c), 21 + 1.3 * Math.abs(Math.abs(c) - 6))
    : Math.min(23, 20 + 1.3 * Math.abs(Math.abs(c) - 4.5)));
  const reg = (x, y, z) => y + 10 >= hem(x - 9, z - 8 > 0.5);
  const g = kit.shell(reg, 1.5, (x, y, z) => (y + 10 < hem(x - 9, z - 8 > 0.5) + 1.2 ? 'fold' : 'cowl2')); // a violet trim along the hem
  // the tail of the hood hangs down the back, tapering to a point
  const back = (x, y) => kit.backZ(x, y);
  for (const [y0, y1, hw] of [[18, 25, 3], [15, 18, 2], [13, 15, 1]]) for (let gy = y0 - 10; gy < y1 - 10; gy++) for (let gx = 9 - hw; gx < 9 + hw; gx++) {
    const z = back(gx, gy);
    if (z > 0) for (const k of [z - 1, z - 2]) set(g, gx, gy, k, gx === 8 || gx === 9 ? 'fold' : 'cowl');
  }
  return g;
}

export default {
  id: 'void-cowl',
  hides: { hair: 'top', face: true },
  ramps: RAMPS,
  worn: { head, torso },
};
