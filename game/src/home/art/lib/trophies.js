// Helpers for the home's trophy art and the armor stand (src/home/art/trophies/<id>.js, src/home/art/stand.js).
// OWNER: home-art-trophies. Not an art module: the registries only read ./*.js of their own folders.
//
// Everything here is pure (no DOM, no three.js). A trophy is a 1x1 floor piece: a 32 x H x 32 voxel grid whose pivot is the
// middle of the cell on the floor, so a voxel (x, y, z) of the grid sits at ((x - 16), y, (z - 16)) voxels from the centre.
// Authors never do that arithmetic: a canvas() paints in CENTRED coordinates (x and z about the middle of the cell, y up from
// the floor, +z the front, +x the viewer's right when the piece faces the camera), so shapes can be symmetric.
//
//   const c = canvas(32, 48, 32);
//   c.fill('gold', Ell(0, 20, 0, 6, 8, 6));      // any shape of the engine (Ell, Box, Cyl, Cap, Ext, AND, OR, NOT) in centred coords
//   c.box('stone', -4, 0, -4, 4, 3, 4);          // a box: x0, y0, z0, x1, y1, z1 (centres of voxels are at .5, so use whole numbers)
//   c.put('ruby', 3, 12, 5);                     // the voxel that contains the point; c.put2 mirrors it across x = 0
//
// Colour: a ramp key or '#rrggbb'. Ramps of the bosses are reused so a trophy matches its boss: pick('haunted', { robe: 'echoD' })
// maps a local key onto a ramp of the season's boss palettes (src/assets/palettes/<theme>.js). The plinth keys (pl_blk, pl_cap,
// pl_trim, plate) come with the theme, see PLINTH.
//
// defineTrophy({ id, theme, ramps, height, plinth, numeral, paint, parts, animate, light }) builds the whole art module:
//   paint(c, { top })        the static piece, on top of the shared plinth (top = the plinth's surface, in voxels)
//   parts: { name: { w, h, d, pivotY, at: [x, y, z], paint(c), parent? } }   small moving parts (a floating gem, a flame): their own
//        canvases (centred on x and z, y up from pivotY) hung at 'at' in the piece's centred space; animate offsets them
//   animate(parts, { t, reduced, bob, spin })   same as the contract; positions in world units (one voxel is VOXEL), bob(t, amp, speed)
//        gives an offset in world units. Rest pose = a good still pose; the world need not call animate under reduced motion.
//   light { color, intensity, distance, at: [x, y, z] }   at: centred voxel coordinates (y from the floor); distance in voxels too
//        (world distance = distance * VOXEL, about 3 units); soft accents, the world budgets how many it keeps
//   numeral: the Roman numeral engraved on the plate (the month of a boss, the quarter of a season)
import { Grid3, fill, set, Ell, Box, Cyl, Cap, Ext, AND, OR, NOT } from '../../../voxel/engine.js';
import { RAMPS as HAUNTED } from '../../../assets/palettes/haunted.js';
import { RAMPS as GLACIER } from '../../../assets/palettes/glacier.js';
import { RAMPS as MEADOW } from '../../../assets/palettes/meadow.js';
import { RAMPS as VOLCANO } from '../../../assets/palettes/volcano.js';
import { VOXEL } from '../../../voxel/contract.js';

export { Ell, Box, Cyl, Cap, Ext, AND, OR, NOT, VOXEL };
const BOSS_RAMPS = { haunted: HAUNTED, glacier: GLACIER, meadow: MEADOW, volcano: VOLCANO };

// pick(theme, { localKey: 'bossRampKey' }) -> ramps for a model. Throws on a typo (caught by the tests).
export function pick(theme, map) {
  const src = BOSS_RAMPS[theme], out = {};
  for (const [k, from] of Object.entries(map)) {
    if (!src[from]) throw new Error(`trophy ramps: no '${from}' in the ${theme} palette`);
    out[k] = src[from];
  }
  return out;
}
export const both = (t) => (x, y, z) => t(x, y, z) || t(-x, y, z);     // a shape and its mirror image across x = 0
export const lerp = (a, b, f) => a + (b - a) * f;
// A chamfered rectangle on the floor plane: half sizes hw, hd, corners cut by n voxels. Shapes combine with AND / y tests.
export const rect = (hw, hd, n = 0) => (x, y, z) => Math.abs(x) <= hw && Math.abs(z) <= hd && Math.abs(x) + Math.abs(z) <= hw + hd - n;
export const oct = (r, n) => rect(r, r, n ?? Math.round(r * 0.45)); // an octagon-ish footprint of half width r
export const band = (y0, y1) => (x, y) => y >= y0 && y < y1;
// A tier: footprint test limited to y0..y1. tier(oct(6), 0, 4) etc.
export const tier = (f, y0, y1) => (x, y, z) => y >= y0 && y < y1 && f(x, y, z);

// ---- the canvas ----
export function canvas(w, h, d, pivotY = 0) {
  const g = Grid3(w, h, d), ox = w / 2, oz = d / 2;
  const c = {
    g, w, h, d, pivot: [ox, pivotY, oz],
    fill: (mat, test) => { fill(g, mat, (x, y, z) => test(x - ox, y - pivotY, z - oz)); return c; },
    box: (mat, x0, y0, z0, x1, y1, z1) => c.fill(mat, Box(x0, y0, z0, x1, y1, z1)),
    ell: (mat, cx, cy, cz, rx, ry, rz) => c.fill(mat, Ell(cx, cy, cz, rx, ry, rz)),
    put: (mat, x, y, z) => { set(g, Math.floor(x + ox), Math.floor(y + pivotY), Math.floor(z + oz), mat); return c; },
    put2: (mat, x, y, z) => { c.put(mat, x, y, z); c.put(mat, -x - 1, y, z); return c; },
    // rows(mat, y0, halfWidths, z0, z1, clip?): one row per half width, from y0 up: arches, faces, silhouettes (clip: a shape to stay inside)
    rows: (mat, y0, hws, z0, z1, clip) => { hws.forEach((hw, i) => c.fill(mat, (x, y, z) => y >= y0 + i && y < y0 + i + 1 && Math.abs(x) <= hw && z >= z0 && z < z1 && (!clip || clip(x, y, z)))); return c; },
    clear: (test) => c.fill(0, test),
  };
  return c;
}

// flame(c, { cones, outer, mid, core }): a flame of stepped cones, hot at the top. cones: [[cx, cz, height, halfWidth], ...] on the
// canvas floor (y = 0 of the canvas); each cone narrows by one voxel every few rows and is coloured by height.
export function flame(c, { cones, outer, mid, core }) {
  for (const [cx, cz, h, r] of cones) {
    for (let y0 = 0; y0 < h; y0 += 2) {
      const rr = Math.max(0.5, Math.round(r * (1 - (y0 / h) ** 1.1) * 2) / 2), f = (y0 + 1) / h;
      c.box(f < 0.38 ? outer : f < 0.72 ? mid : core, cx - rr, y0, cz - rr, cx + rr, Math.min(h, y0 + 2), cz + rr);
    }
  }
}

// ---- the plinth and the plate ----
// One plinth family for every trophy, tinted by the season: a slab, a block with an accent band, a cap. Boss trophies use the
// small one (top at y = 12), season trophies the big one (top at y = 16, wider, two steps).
export const PLINTH = {
  haunted: { pl_blk: ['slabSD', 'haunted'], pl_cap: ['slabTD', 'haunted'], pl_trim: ['spec', 'haunted'] },
  glacier: { pl_blk: ['gRock', 'glacier'], pl_cap: ['gSnowB', 'glacier'], pl_trim: ['gice', 'glacier'] },
  meadow: { pl_blk: ['wood', 'meadow'], pl_cap: ['sprout', 'meadow'], pl_trim: ['hedge', 'meadow'] },
  volcano: { pl_blk: ['rock', 'volcano'], pl_cap: ['soot', 'volcano'], pl_trim: ['lava', 'volcano'] },
};
export const plinthRamps = (theme) => {
  const out = { plate: BOSS_RAMPS.haunted.brass };
  for (const [k, [from, th]] of Object.entries(PLINTH[theme])) out[k] = BOSS_RAMPS[th][from];
  return out;
};
export const INK = '#3a2408';
export const BOSS_TOP = 12, SEASON_TOP = 16;

const GLYPH = { I: ['1', '1', '1'], V: ['101', '101', '010'], X: ['101', '010', '101'] };
export const roman = (n) => ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'][n] ?? '';
// engrave a Roman numeral (3 voxels tall) on a plate layer: the text's top row is y1 - 1, centred on x = cx, on the layer z.
export function engrave(c, text, cx, y1, z, ink = INK) {
  const cols = [];
  for (const ch of text) { for (const col of transpose(GLYPH[ch])) cols.push(col); cols.push(null); }
  cols.pop();
  let x = Math.floor(cx - cols.length / 2);
  for (const col of cols) {
    if (col) col.forEach((on, r) => { if (on) c.put(ink, x, y1 - 1 - r, z); });
    x++;
  }
}
const transpose = (rows) => rows[0].split('').map((_, i) => rows.map((r) => r[i] === '1'));

// plinth(c, { size: 'boss' | 'season', numeral }) paints the shared base into a canvas.
export function plinth(c, { size = 'boss', numeral = '' } = {}) {
  const big = size === 'season';
  if (big) {
    c.fill('pl_blk', tier(oct(14, 3), 0, 2));
    c.fill('pl_blk', tier(oct(12, 2), 2, 5));
    c.fill('pl_blk', tier(rect(10, 10, 0), 5, 12));
    c.fill('pl_trim', tier(rect(11, 11, 1), 12, 13));
    c.fill('pl_cap', tier(oct(12, 2), 13, 16));
  } else {
    c.fill('pl_blk', tier(oct(13, 2), 0, 2));
    c.fill('pl_blk', tier(rect(10, 10, 0), 2, 9));
    c.fill('pl_trim', tier(rect(11, 11, 1), 9, 10));
    c.fill('pl_cap', tier(oct(12, 2), 10, 12));
  }
  // the name plate on the front face: brass, with the numeral engraved
  const zf = 10, y0 = big ? 6 : 3, y1 = y0 + 5;
  c.box('plate', -8, y0, zf, 8, y1, zf + 1);
  c.box('plate', -9, y0 + 1, zf, -8, y1 - 1, zf + 1).box('plate', 8, y0 + 1, zf, 9, y1 - 1, zf + 1);
  if (numeral) engrave(c, numeral, 0, y1 - 1, zf);
  return big ? SEASON_TOP : BOSS_TOP;
}

// ---- the module ----
export function defineTrophy({ id, theme, ramps = {}, height = 48, size = 'boss', numeral = '', plinth: withPlinth = true, paint, parts = {}, animate, light }) {
  const top = size === 'season' ? SEASON_TOP : BOSS_TOP;
  const mod = {
    id,
    theme,
    build: () => {
      const main = canvas(32, height, 32);
      if (withPlinth) plinth(main, { size, numeral });
      paint?.(main, { top });
      const model = { ramps: { ...plinthRamps(theme), ...ramps }, parts: { main: { grid: main.g, pivot: main.pivot, at: [0, 0, 0] } } };
      for (const [name, p] of Object.entries(parts)) {
        const pc = canvas(p.w ?? 16, p.h ?? 16, p.d ?? 16, p.pivotY ?? 0);
        p.paint(pc);
        model.parts[name] = { grid: pc.g, pivot: pc.pivot, at: p.at, ...(p.parent ? { parent: p.parent } : {}) };
      }
      return model;
    },
    ...(animate ? { animate: (pp, state) => animate(pp, { ...state, bob, spin }) } : {}),
    ...(light ? { light } : {}),
  };
  return mod;
}
// world-unit offsets for animate(): a gentle bob, in voxels converted to world units
export const bob = (t, amp = 1, speed = 1.6, phase = 0) => Math.sin(t * speed + phase) * amp * VOXEL;
export const spin = (t, speed = 0.8, phase = 0) => t * speed + phase;
