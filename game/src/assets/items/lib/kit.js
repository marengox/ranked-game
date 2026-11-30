// The icon artist's kit: what an item module needs to draw its 24x24 inventory icon.
//
//   import { iconGrid, bake, fill, R, P, E } from './lib/kit.js';
//   icon: (() => { const g = iconGrid(); fill(g, 'wood', R(4, 4, 20, 20)); return bake(g); })()
//
// A Grid holds material keys; bake() shades and outlines it (the pixel engine's engine.js). The shape tests take pixel
// centres (x + 0.5, y + 0.5). Materials are the engine's RAMPS plus MATERIALS below, each with aliases (name, name2, name3,
// name4) so two parts of one material can share a shaded edge; an icon adds its own through the third argument of bake().
import { Grid, at, fill, bake as engineBake, stack, E, R, P, AND, OR, RAMPS } from '../../../pixel/engine.js';

const ICON = 24;
export const iconGrid = () => Grid(ICON, ICON);
export { fill, stack, E, R, P, AND, OR };

// For every key k in a ramp map, also provide k + '2', k + '3', k + '4': the same colours under other keys.
function withAliases(map, n = 4) {
  const out = { ...map };
  for (const [k, r] of Object.entries(map)) for (let i = 2; i <= n; i++) out[k + i] = r;
  return out;
}

// Shared item materials: [highlight, base, mid, shadow, outline]. Rags are drab and desaturated; the better the item,
// the cleaner and more saturated its materials.
const MATERIALS = Object.freeze({
  // rags and plain cloth
  burlap: ['#d8c496', '#b49d6e', '#8f7a52', '#6a583a', '#2a1f10'],
  rag: ['#b4ae9a', '#908a76', '#726c5a', '#524d3e', '#22201a'],
  sack: ['#faf4de', '#e0d4b2', '#bfb08c', '#92846a', '#352b1c'],
  rope: ['#e0c890', '#c0a064', '#98783e', '#6a4f26', '#2a1c0a'],
  patchBlue: ['#a4b8d2', '#7c94b6', '#5e7698', '#42566f', '#141c2a'],
  patchRed: ['#cc9686', '#aa6c5e', '#864e44', '#603232', '#241010'],
  // wood and leather
  wood: ['#c8a070', '#a07848', '#7c5830', '#573c20', '#22160a'],
  darkwood: ['#8a6448', '#64442e', '#4a3020', '#33200f', '#150b05'],
  hide: ['#c49a6a', '#9a7048', '#785030', '#583820', '#241408'],
  // metals
  bronze: ['#ffcf94', '#d08a48', '#a8642e', '#7a4420', '#2c1608'],
  steel: ['#f2f6ff', '#c4ccdc', '#98a2b8', '#6c758c', '#1c2030'],
  platinum: ['#ffffff', '#dfe9f4', '#b4c6dc', '#8499b6', '#1c2838'],
  blackiron: ['#6a6e80', '#3e4150', '#2c2e3a', '#1e1f28', '#08080c'],
  // gems, ice, bone, stone
  sapphire: ['#d8ecff', '#5ea6ff', '#3a78d8', '#2450a0', '#0a1840'],
  diamond: ['#ffffff', '#d4f0ff', '#9ad4f4', '#5aa8d8', '#12304a'],
  emerald: ['#d0ffd8', '#46d878', '#2aa458', '#187038', '#06240e'],
  ice: ['#ffffff', '#d4f0ff', '#a8d8f0', '#74aad0', '#183048'],
  bone: ['#fffaec', '#e8dcc0', '#c4b490', '#988862', '#34281a'],
  obsidian: ['#7a6a9a', '#34284a', '#261c38', '#180f26', '#05020a'],
  lava: ['#fff0a0', '#ff9a2a', '#e0601a', '#a83a10', '#3a1004'],
  petal: ['#ffe0ea', '#ff9ec0', '#e06c98', '#a8446c', '#3a1024'],
});

const ITEM_RAMPS = Object.freeze({ ...withAliases(RAMPS), ...withAliases(MATERIALS) });
const rampsFor = (ramps) => (ramps ? { ...ITEM_RAMPS, ...withAliases(ramps) } : ITEM_RAMPS);

// bake(g, over, ramps): shade + outline a grid. over = [[x, y, '#hex'], ...] colours single pixels after shading.
export const bake = (g, over = [], ramps = null) => engineBake(g, over, rampsFor(ramps));

// bakeThin(g, over, ramps): like bake, but shades only a 1-px rim (highlight top/left, shadow bottom/right) and keeps the
// base colour everywhere else. bake() darkens everything within 2 px of an edge, which makes parts thinner than about
// 6 px (wraps, ropes, straps, small trim) look muddy; use this for them.
export function bakeThin(g, over = [], ramps = null) {
  const ramp = rampsFor(ramps), { w, h } = g, col = new Array(w * h).fill(null);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = at(g, x, y);
    if (v) {
      const r = ramp[v];
      if (!r) throw new Error('bakeThin: unknown material "' + v + '"');
      const d = (dx, dy) => at(g, x + dx, y + dy) !== v;
      col[y * w + x] = d(0, 1) || d(1, 0) ? r[3] : d(0, -1) || d(-1, 0) ? r[0] : r[1];
    } else {
      const n = [at(g, x, y - 1), at(g, x - 1, y), at(g, x + 1, y), at(g, x, y + 1)].find(Boolean);
      if (n) col[y * w + x] = ramp[n][4];
    }
  }
  for (const [x, y, c] of over) if (x >= 0 && y >= 0 && x < w && y < h) col[y * w + x] = c;
  return { w, h, col };
}

// Rounded box / superellipse: n = 2 is an ellipse, higher is squarer.
export const SQ = (cx, cy, rx, ry, n = 2.5) => (x, y) => (Math.abs(x - cx) / rx) ** n + (Math.abs(y - cy) / ry) ** n <= 1;
// Horizontal bands and half-planes, to clip a shape: AND(shape, below(12)).
export const above = (y) => (_x, py) => py < y;
export const band = (y0, y1) => (_x, py) => py >= y0 && py < y1;
// Erode a shape by n pixels.
export function shrink(t, n = 1) {
  const off = [];
  for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) if (i * i + j * j <= n * n + 0.5) off.push([i, j]);
  const near = (x, y) => off.some(([i, j]) => !t(x + i, y + j)); // a pixel of the outside is within n
  return (x, y) => t(x, y) && !near(x, y);
}

// A 1-px line between two pixels (Bresenham), inclusive, in material mat.
export function line(g, mat, x0, y0, x1, y1) {
  x0 = Math.floor(x0); y0 = Math.floor(y0); x1 = Math.floor(x1); y1 = Math.floor(y1);
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    if (x0 >= 0 && y0 >= 0 && x0 < g.w && y0 < g.h) g.m[y0 * g.w + x0] = mat;
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
  }
}
// A polyline through [x, y] points.
export function path(g, mat, pts) { for (let i = 1; i < pts.length; i++) line(g, mat, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]); }
// The pixels of a polyline as [x, y] pairs (for colour overrides instead of materials).
export function linePts(pts) {
  const out = [];
  for (let i = 1; i < pts.length; i++) {
    let [x0, y0] = pts[i - 1].map(Math.floor); const [x1, y1] = pts[i].map(Math.floor);
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (;;) { out.push([x0, y0]); if (x0 === x1 && y0 === y1) break; const e2 = 2 * err; if (e2 >= dy) { err += dy; x0 += sx; } if (e2 <= dx) { err += dx; y0 += sy; } }
  }
  return out;
}
