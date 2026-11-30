// Shared helpers for the two warm-season Rare sets: Wildbloom (meadow) and Emberforged (volcano).
// Palettes follow the environments in src/env/.
// Pure: no DOM, no three.js. The item registry only reads top-level files, so this module is safe in lib/.
import { linePts } from './kit.js';

// ---------- Wildbloom: leaf-green, clover, fresh flowers, woven reed ----------
// ramps are [highlight, base, mid, shadow, outline]
export const WILD = Object.freeze({
  leaf: ['#c4f59a', '#62c25a', '#43a24a', '#2c7a38', '#10301a'],
  deep: ['#8fdc78', '#3f9a55', '#2e7c45', '#205c38', '#0a2414'],
  sage: ['#e4f2b0', '#aacc6c', '#82a850', '#5a7e38', '#1c3012'],
  bloom: ['#ffffff', '#ffc4dc', '#ff9ec4', '#d8689a', '#5a1f3a'],
  daisy: ['#ffffff', '#fffbe8', '#efe6c8', '#c8bb98', '#4a3a20'],
  sun: ['#fff6a8', '#ffd34d', '#f0b030', '#b87818', '#3a2408'],
  violet: ['#f0e0ff', '#c9a0ff', '#9a6ee0', '#6444a8', '#241040'],
  reed: ['#fcf2c4', '#ecd28c', '#d2b068', '#a88848', '#3a2a10'],
  trim: ['#fffaf0', '#efe2c4', '#d8c69e', '#b09c74', '#3a2c1c'],
});

// ---------- Emberforged: black iron, obsidian, lava in the seams ----------
export const FORGE = Object.freeze({
  forge: ['#6a6470', '#3a3640', '#2a262e', '#1a171e', '#060507'],
  plate: ['#8a8490', '#4c4650', '#38333c', '#242028', '#060507'],
  obsid: ['#9a8aa8', '#3a2c46', '#291f34', '#190f22', '#06030a'],
  hot: ['#ffd69a', '#d89a4a', '#a8682a', '#6e4018', '#241006'], // brass-bronze rivets
  cloth: ['#4a3a44', '#2e242e', '#231b24', '#171117', '#08050a'], // soot-black cloth and leather
  magma: ['#fff0a0', '#ffc23a', '#ff8a1f', '#d0480e', '#3a0c04'],
});
export const LAVA = Object.freeze({ core: '#fff0a0', hot: '#ffc23a', mid: '#ff8a1f', dim: '#d0480e', deep: '#8a1a0a' });

// ---------- small pixel helpers ----------
const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));
const hex = (c) => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
const mix = (a, b, t) => { const A = hex(a), B = hex(b); return '#' + [0, 1, 2].map((i) => clamp(A[i] + (B[i] - A[i]) * t).toString(16).padStart(2, '0')).join(''); };

// colour overrides for the pixels of a polyline that lie on material (never grows the silhouette)
export function seam(g, pts, colours, over = []) {
  const px = linePts(pts).filter(([x, y]) => x >= 0 && y >= 0 && x < g.w && y < g.h && g.m[y * g.w + x]);
  px.forEach(([x, y], i) => over.push([x, y, colours[i % colours.length]]));
  return over;
}
// lit neighbours: after baking, tint the pixels next to glowing ones (lava light falling on the iron)
export function lavaLight(b, isHot, tint = '#ff6a14', t = 0.38) {
  const { w, h } = b, out = b.col.slice();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = b.col[y * w + x];
    if (!c || isHot(c)) continue;
    let n = 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < w && Y < h && b.col[Y * w + X] && isHot(b.col[Y * w + X])) n++; }
    if (n) out[y * w + x] = mix(c, tint, Math.min(0.62, t + 0.1 * (n - 1)));
  }
  return { w, h, col: out };
}
const HOT = new Set(Object.values(LAVA));
export const isLava = (c) => HOT.has(c);

// Pixel patterns, as [dx, dy] lists from the top-left. A four-leaf clover (5x5, with a stem) and a small three-leaf one (3x3).
export const CLOVER5 = [[0, 0], [1, 0], [3, 0], [4, 0], [0, 1], [1, 1], [3, 1], [4, 1], [2, 2], [0, 3], [1, 3], [3, 3], [4, 3], [0, 4], [1, 4], [3, 4], [4, 4]];
export const CLOVER3 = [[0, 0], [2, 0], [1, 1], [0, 2], [2, 2]];
// stamp a pattern in colours (light everywhere, the lower-right pixel of each lobe in shade) on pixels that already carry material
export function stamp(g, over, pat, x0, y0, light, shade) {
  const has = new Set(pat.map(([x, y]) => x + ',' + y));
  for (const [dx, dy] of pat) {
    const x = x0 + dx, y = y0 + dy;
    if (x < 0 || y < 0 || x >= g.w || y >= g.h || !g.m[y * g.w + x]) continue;
    over.push([x, y, shade && !has.has(dx + 1 + ',' + dy) && !has.has(dx + ',' + (dy + 1)) ? shade : light]);
  }
}
