// The rule book's own pictures, drawn on the pixel engine's grid: nine emblems (one per chapter, they fill the empty part of a page),
// and the small bits of metal and ornament the CSS dresses the book with. Pure (no DOM), so node tests can bake them.
//
//   EMBLEMS[chapter id]   { name, caption, bake() }   a baked sprite (see pixel/engine.js)
//   CHROME                { corner, buckle, fleuron, diamond, flourish }  baked sprites for the cover and the page ornaments
//   svgUrl(baked)         the sprite as a CSS url("data:image/svg+xml,...") with its natural size
import { Grid, fill, E, R, P, OR, bake, strBake, K } from '../../pixel/engine.js';

// a thick line segment, a ring, a rotated rectangle
const seg = (x0, y0, x1, y1, r) => (x, y) => {
  const dx = x1 - x0, dy = y1 - y0, t = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - (x0 + t * dx), y - (y0 + t * dy)) <= r;
};
const ring = (cx, cy, ro, ri) => (x, y) => { const d = Math.hypot(x - cx, y - cy); return d <= ro && d >= ri; };
const not = (t) => (x, y) => !t(x, y);
const both = (...f) => (x, y) => f.every((t) => t(x, y));

const quill = () => {
  const g = Grid(36, 36);
  fill(g, 'cream', P([[15, 16], [33, 1], [35, 3], [31, 11], [23, 15]]));
  fill(g, 'leather', seg(14, 17, 34, 1.5, 0.8));
  fill(g, 'void', OR(R(5, 21, 21, 32), E(13, 32, 8, 3)));
  fill(g, 'void', R(8, 17, 18, 21));
  fill(g, 'brass', R(7, 15, 19, 18));
  fill(g, 'glass', R(7, 23, 9, 29));
  fill(g, 'robe', R(11, 25, 14, 27));
  return bake(g, [[8, 24, '#ffffff'], [8, 25, '#ffffff']]);
};
const hourglass = () => {
  const g = Grid(30, 38);
  fill(g, 'glass', P([[6, 4], [24, 4], [16, 18], [14, 18]]));
  fill(g, 'glass', P([[14, 19], [16, 19], [24, 34], [6, 34]]));
  fill(g, 'gold', P([[9, 9], [21, 9], [16, 18], [14, 18]]));
  fill(g, 'gold', P([[10, 34], [20, 34], [16, 26], [14, 26]]));
  fill(g, 'gold', R(14, 18, 16, 27));
  fill(g, 'leather', R(3, 1, 27, 4));
  fill(g, 'leather', R(3, 34, 27, 37));
  fill(g, 'brass', R(3, 4, 5, 34));
  fill(g, 'brass', R(25, 4, 27, 34));
  return bake(g);
};
const duel = () => {
  const g = Grid(42, 38);
  for (const m of [1, -1]) {
    const X = (x) => (m === 1 ? x : 42 - x);
    fill(g, 'silver', seg(X(7), 3, X(29), 25, 1.9));
    fill(g, 'brass', seg(X(24), 30, X(32), 22, 1.3));
    fill(g, 'leather', seg(X(29), 26, X(34), 31, 1.4));
    fill(g, 'brass', E(X(35.5), 32.5, 2, 2));
  }
  fill(g, 'brass', P([[11, 12], [31, 12], [31, 23], [21, 35], [11, 23]]));
  fill(g, 'robe', P([[13.5, 14], [28.5, 14], [28.5, 22], [21, 31.5], [13.5, 22]]));
  fill(g, 'gold', P([[21, 16], [23, 20], [27, 20], [24, 23], [25, 27], [21, 24.5], [17, 27], [18, 23], [15, 20], [19, 20]]));
  return bake(g);
};
const wheel = () => {
  const g = Grid(38, 38), c = 19;
  fill(g, 'brass', E(c, c, 18, 18));
  const inner = E(c, c, 14.5, 14.5);
  fill(g, 'hat', both(inner, (x, y) => x < c && y < c));
  fill(g, 'lens', both(inner, (x, y) => x >= c && y < c));
  fill(g, 'moss', both(inner, (x, y) => x < c && y >= c));
  fill(g, 'feather', both(inner, (x, y) => x >= c && y >= c));
  fill(g, 'brass', R(c - 1, 4, c + 1, 34));
  fill(g, 'brass', R(4, c - 1, 34, c + 1));
  fill(g, 'gold', E(c, c, 4, 4));
  return bake(g, [[c - 1, c - 1, '#fff6b8'], [c - 2, c - 2, '#fff6b8']]);
};
const gear = () => {
  const g = Grid(38, 38), c = 19;
  const teeth = [];
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4, ux = Math.cos(a), uy = Math.sin(a);
    teeth.push((x, y) => { const dx = x - c, dy = y - c, r = dx * ux + dy * uy, t = -dx * uy + dy * ux; return r > 10 && r < 18 && Math.abs(t) < 3.2; });
  }
  fill(g, 'iron', OR(E(c, c, 14, 14), ...teeth));
  fill(g, 'brass', E(c, c, 9, 9));
  fill(g, 0, E(c, c, 4.5, 4.5));
  return bake(g);
};
const trophy = () => {
  const g = Grid(38, 38);
  fill(g, 'gold', ring(6.5, 13, 5.2, 3));
  fill(g, 'gold', ring(31.5, 13, 5.2, 3));
  fill(g, 'gold', P([[8, 4], [30, 4], [28, 17], [23, 25], [15, 25], [10, 17]]));
  fill(g, 'gold', R(17, 25, 21, 31));
  fill(g, 'gold', R(11, 31, 27, 34));
  fill(g, 'leather', R(8, 34, 30, 37));
  fill(g, 'brass', P([[19, 9], [21, 13], [25, 13], [22, 16], [23, 20], [19, 17.5], [15, 20], [16, 16], [13, 13], [17, 13]]));
  return bake(g);
};
const coins = () => {
  const g = Grid(40, 36);
  const coin = (cx, cy) => { fill(g, 'brass', R(cx - 7, cy, cx + 7, cy + 3)); fill(g, 'brass', E(cx, cy + 3, 7, 2.6)); fill(g, 'gold', E(cx, cy, 7, 2.8)); };
  for (let i = 0; i < 5; i++) coin(10, 27 - i * 3.4);
  for (let i = 0; i < 4; i++) coin(29, 30 - i * 3.4);
  for (let i = 0; i < 2; i++) coin(19.5, 32 - i * 3.4);
  return bake(g);
};
const chest = () => {
  const g = Grid(40, 34);
  fill(g, 'leather', R(4, 15, 36, 31));
  fill(g, 'leather', both(E(20, 15, 16, 11), (x, y) => y < 15));
  fill(g, 'brass', R(4, 15, 36, 18));
  fill(g, 'brass', R(10, 6, 13, 31));
  fill(g, 'brass', R(27, 6, 30, 31));
  fill(g, 'gold', R(17, 14, 23, 22));
  return bake(g, [[19, 17, '#2e1d06'], [19, 18, '#2e1d06'], [18, 15, '#fff6b8']]);
};
const house = () => {
  const g = Grid(38, 36);
  fill(g, 'cream', R(6, 14, 32, 33));
  fill(g, 'stone', R(25, 4, 29, 13));
  fill(g, 'feather', P([[2, 15], [19, 2], [36, 15]]));
  fill(g, 'leather', R(16, 22, 22, 33));
  fill(g, 'glass', R(8, 18, 14, 24));
  fill(g, 'glass', R(25, 18, 30, 24));
  fill(g, 'brass', R(10.5, 18, 11.5, 24));
  fill(g, 'brass', R(27, 18, 28, 24));
  return bake(g);
};

export const EMBLEMS = {
  start: { name: 'quill', caption: 'Write it down', bake: quill },
  points: { name: 'coins', caption: 'Every point counts', bake: coins },
  lp: { name: 'hourglass', caption: 'One day at a time', bake: hourglass },
  ranks: { name: 'trophy', caption: 'Up the ladder', bake: trophy },
  raids: { name: 'duel', caption: 'Steel against the boss', bake: duel },
  loot: { name: 'chest', caption: 'Fixed, never random', bake: chest },
  seasons: { name: 'wheel', caption: 'The turning year', bake: wheel },
  home: { name: 'house', caption: 'Home, sweet home', bake: house },
  auto: { name: 'gear', caption: 'It runs by itself', bake: gear },
};
export const FALLBACK_EMBLEM = 'seasons';

// What to put in the empty rest of a page: free px under the text, fs the font size in px, h the emblem's height in sprite pixels,
// plate whether this page may carry the emblem (the last page of a chapter). A plate needs room for its frame and caption.
export function planTail({ free, fs, h, plate }) {
  if (plate) {
    const u = Math.min(6, Math.floor((free - fs * 4.7) / h));
    if (u >= 3) return { kind: 'plate', u };
  }
  return free >= fs * 4.4 ? { kind: 'flourish' } : { kind: 'none' };
}

// ---- bits of metal and ornament ----
// A shape drawn as its left half (the last column is the middle), mirrored across.
const mirror = (rows) => rows.map((r) => r + [...r.slice(0, -1)].reverse().join(''));
const PAL = { k: K, d: '#5a3a10', g: '#c28a1e', h: '#f2c94c', w: '#fff6b8', r: '#a8321e', R: '#e8643a', m: '#8a5a10' };
const quarter = (rows, pal) => {
  // a corner guard: drawn for the top left; the CSS mirrors it for the other corners
  return strBake(rows, pal);
};

export const CHROME = {
  // brass corner guard (top left), tinted per season by the CSS (hue-rotate is not used: the metal stays brass, the gem takes the colour)
  corner: () => quarter([
    'kkkkkkkkkkkkkk',
    'kwhhhhhhhhhhgk',
    'khhggggggggggk',
    'khgmmmmmmmmmgk',
    'khgmkkkkkkkmgk',
    'khgmkRrrrrkkk.',
    'khgmkrrrrdk...',
    'khgmkrrrdk....',
    'khgmkrrdk.....',
    'khgmkkkk......',
    'khgmgk........',
    'kggmgk........',
    'kgggk.........',
    'kkkkk.........',
  ], PAL),
  // the clasp's brass plate and tongue
  buckle: () => quarter([
    '.kkkkkkkkkkk.',
    'khhhhhhhhhhgk',
    'khgggggggggmk',
    'khgkkkkkkkgmk',
    'khgkhhhhhkgmk',
    'khgkhrrrhkgmk',
    'khgkhrRrhkgmk',
    'khgkhrrrhkgmk',
    'khgkhhhhhkgmk',
    'khgkkkkkkkgmk',
    'khgggggggggmk',
    'kgmmmmmmmmmmk',
    '.kkkkkkkkkkk.',
  ], PAL),
  fleuron: () => strBake(mirror([
    '..........dd.....d',
    '.........dggd...dh',
    'dd.ddddddgwhd.dhrh',
    '.dgggggggggghgdhrR',
    'dd.ddddddgwhd.dhrh',
    '.........dggd...dh',
    '..........dd.....d',
  ]), PAL),
  diamond: () => strBake([
    '..k..',
    '.khk.',
    'khwgk',
    '.kgk.',
    '..k..',
  ], PAL),
  // a swirl for the head of a chapter and the foot of a page
  flourish: () => strBake(mirror([
    '.............kkk.....',
    '..kkkk......khhgk....',
    '.khhggk....khgkkk....',
    'khgkkkkk..khgk.......',
    'khgk..khhhgk.....kkkk',
    '.kk....kkkkk...kkghhk',
    '..............khgkkk.',
    '...............kkk..',
  ].map((r) => r.slice(0, 17))), PAL),
};

export function svgUrl(b) {
  let r = '';
  for (let y = 0; y < b.h; y++) {
    let x = 0;
    while (x < b.w) {
      const c = b.col[y * b.w + x];
      if (!c) { x++; continue; }
      let x2 = x + 1; while (x2 < b.w && b.col[y * b.w + x2] === c) x2++;
      r += '<rect x="' + x + '" y="' + y + '" width="' + (x2 - x) + '" height="1" fill="' + c + '"/>';
      x = x2;
    }
  }
  const s = '<svg xmlns="http://www.w3.org/2000/svg" width="' + b.w + '" height="' + b.h + '" viewBox="0 0 ' + b.w + ' ' + b.h + '" shape-rendering="crispEdges">' + r + '</svg>';
  return 'url("data:image/svg+xml,' + encodeURIComponent(s) + '")';
}
