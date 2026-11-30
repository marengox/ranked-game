// Volcano environment: every texture is a hand-built pixel grid (pure, no DOM, no three.js).
// Palettes: dark = lava-lit cavern, light = the crater rim in ash daylight. Each function returns a baked sprite { w, h, col }.
import { Grid, fill, E, R, P, OR, bake, RAMPS } from '../../pixel/engine.js';

// ---------------------------------------------------------------- palette helpers
const RGB = new Map();
const rgb = (h) => { let v = RGB.get(h); if (!v) RGB.set(h, (v = [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)])); return v; };
const hexOf = (c) => '#' + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
export const mix = (a, b, t) => { const x = rgb(a), y = rgb(b); return hexOf([x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t]); };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const mod = (a, n) => ((a % n) + n) % n;
const hash = (x, y, s = 0) => { let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 1442695041); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
// value noise that tiles: lattice (px, py) wraps at (perX, perY)
const pnoise = (x, y, perX, perY, s = 0) => {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const g = (i, j) => hash(mod(i, perX), mod(j, perY), s);
  const a = g(xi, yi), b = g(xi + 1, yi), c = g(xi, yi + 1), d = g(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
};
const BAY = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]];
const bay = (x, y) => (BAY[y & 3][x & 3] + 0.5) / 16;
// ordered-dither pick along a ramp (t 0..1)
const pick = (ramp, t, x, y) => { const f = clamp(t, 0, 1) * (ramp.length - 1), i = Math.floor(f); return ramp[Math.min(ramp.length - 1, i + (f - i > bay(x, y) ? 1 : 0))]; };
const blank = (w, h) => ({ w, h, col: new Array(w * h).fill(null) });
const make = (w, h, fn) => { const b = blank(w, h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) b.col[y * w + x] = fn(x, y) ?? null; return b; };

// ---------------------------------------------------------------- palettes
export const PAL = {
  dark: {
    crust: ['#171120', '#201829', '#2a2034', '#372c43'], crustRim: '#4e4062', seam: '#05030a',
    rock: ['#665c76', '#443c56', '#30283f', '#1f192b', '#07040c'],
    lava: ['#8a1a0a', '#c8340c', '#e84e10', '#f46a16', '#ff9424', '#ffc850'],
    slab: ['#3a1210', '#5a1c14', '#7a2a1a'],
    sky: ['#2a0c0c', '#1c0a0e', '#14080e', '#0e060c', '#0a0408', '#080307'],
    stone: ['#2a2036', '#382c46', '#483a58', '#5e4e70'], groove: '#0e0714',
  },
  light: {
    crust: ['#4c4248', '#5c5058', '#6e606a', '#847380'], crustRim: '#b09ca6', seam: '#2a1c22',
    rock: ['#c4aca4', '#a08a88', '#7c6a6c', '#5a4a50', '#2a1e24'],
    lava: ['#c8380c', '#ea5812', '#ff7e1e', '#ffa43a', '#ffcc50', '#fff0a0'],
    slab: ['#6a3a2a', '#8a4e38', '#a86a4a'],
    sky: ['#fdddb4', '#fbca98', '#f6d8b8', '#e8dcd4', '#cad4e2', '#98aed0'],
    stone: ['#625250', '#756360', '#8c7872', '#a28e84'], groove: '#2a1c1c',
  },
  // twilight skies (only the sky is drawn from these; horizon colour first, zenith last)
  dawn: { sky: ['#ffd2a0', '#ffb98e', '#f4a79c', '#d79aaa', '#a490b8', '#6a74a8'] },
  dusk: { sky: ['#ff9a48', '#f26a3c', '#d04a48', '#9a3c68', '#5c2e68', '#2c1c48'] },
};
const GLOW = ['#8a1a0a', '#d0480e', '#ff8a1f', '#ffc23a', '#fff0a0'];
export const BRONZE = ['#ffd69a', '#d89a4a', '#a8682a', '#6e4018', '#241006'];

// ---------------------------------------------------------------- floor crust: cooled plates, dark seams, some seams glow
export function crustTile(scheme) {
  const L = scheme === 'light', p = PAL[scheme], N = 64, C = 5, cs = N / C;
  const seed = (i, j) => [(i + 0.12 + 0.76 * hash(mod(i, C), mod(j, C), 1)) * cs, (j + 0.12 + 0.76 * hash(mod(i, C), mod(j, C), 2)) * cs, mod(i, C) + mod(j, C) * C];
  return make(N, N, (x, y) => {
    const ci = Math.floor(x / cs), cj = Math.floor(y / cs);
    let d1 = 1e9, d2 = 1e9, s1 = null;
    for (let j = cj - 1; j <= cj + 1; j++) for (let i = ci - 1; i <= ci + 1; i++) {
      const s = seed(i, j), dx = x + 0.5 - s[0], dy = (y + 0.5 - s[1]) * 1.15, d = Math.hypot(dx, dy);
      if (d < d1) { d2 = d1; d1 = d; s1 = s; } else if (d < d2) d2 = d;
    }
    const e = d2 - d1, g = pnoise(x * 8 / N, y * 8 / N, 8, 8, 5), hot = g > 0.68, heat = clamp((g - 0.68) / 0.32, 0, 1);
    if (e < 1.5) return hot ? pick(GLOW, 0.2 + heat * 0.8, x, y) : p.seam;
    const dx = x + 0.5 - s1[0], dy = y + 0.5 - s1[1], lit = dx * -0.55 + dy * -0.85;
    let c;
    if (e < 3 && lit > 0) c = p.crustRim;
    else if (e < 3 && lit < -2) c = p.crust[0];
    else {
      const tone = Math.floor(hash(s1[2], 3, 7) * 3);
      c = pick(p.crust, clamp(0.42 + tone * 0.14 + lit / (cs * 2.6), 0, 1), x, y);
    }
    if (hot && e < 3.8 && bay(x, y) < 0.55 + heat * 0.4) c = mix(c, L ? '#e07a40' : '#b04218', 0.55 + heat * 0.25);
    else if (hash(x, y, 9) < 0.035) c = pick(p.crust, 0.95, x, y);
    return c;
  });
}

// ---------------------------------------------------------------- rock face: basalt columns, joints, a few glowing cracks (32x32, 0.5 unit columns)
export function sideTile(scheme) {
  const L = scheme === 'light', r = PAL[scheme].rock, N = 32, B = 8;
  return make(N, N, (x, y) => {
    const band = Math.floor(x / B), bx = x % B, off = Math.floor(hash(band, 1, 3) * N), yy = mod(y + off, N);
    const tone = hash(band, 2, 4);
    // lit from the left: each column is a lit edge, a body that darkens to the right, and a shadow edge
    let c = pick([r[3], r[2], r[1], r[0]], 0.32 + tone * 0.22 - bx / B * 0.3, x, y);
    if (bx === 0) c = mix(r[0], r[1], 0.4);
    else if (bx === B - 1 || bx === B - 2) c = r[3];
    if (yy === 0) c = r[3];
    else if (yy === 1 && bx > 0) c = mix(c, r[0], 0.3);
    if (!L && hash(band, 9, 2) < 0.12) { // a glowing crack, short and vertical
      const cx = band * B + 3 + Math.floor(hash(band, 5, 8) * 2);
      if (x === cx && yy > 20 && yy < 29) c = pick(GLOW, 0.3 + 0.5 * ((yy - 20) % 6) / 6, x, y);
      else if (Math.abs(x - cx) === 1 && yy > 21 && yy < 28 && bay(x, y) < 0.4) c = mix(c, '#d0480e', 0.5);
    }
    return c;
  });
}

// ---------------------------------------------------------------- hex column top: a worn stone plate (circle UVs, hex inscribed)
export function plateTile(scheme) {
  const p = PAL[scheme], N = 32;
  return make(N, N, (x, y) => {
    const a = (x + 0.5 - N / 2) / (N / 2), b = (y + 0.5 - N / 2) / (N / 2), hd = Math.max(Math.abs(b), 0.866 * Math.abs(a) + 0.5 * Math.abs(b)) / 0.866;
    const lit = -a * 0.6 - b * 0.8;
    if (hd > 0.94) return p.groove;
    if (hd > 0.84) return lit > 0 ? p.crustRim : p.crust[0];
    let c = pick(p.crust, 0.45 + lit * 0.2 + (hash(x >> 2, y >> 2, 3) - 0.5) * 0.25, x, y);
    if (hash(x, y, 5) < 0.05) c = p.crust[3];
    if (Math.abs(a - b * 0.3) < 0.05 && hd < 0.7 && y > 9 && y < 20) c = p.crust[0];
    return c;
  });
}

// ---------------------------------------------------------------- place numerals (5 x 7 dots) for the plinth fronts
const DIGITS = {
  1: ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  2: ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####'],
  3: ['.###.', '#...#', '....#', '..##.', '....#', '#...#', '.###.'],
};

// ---------------------------------------------------------------- lava: flowing streaks along +x, dim crust slabs (tiles in both axes)
export function lavaTile(scheme) {
  const p = PAL[scheme], N = 64, slab = (x, y) => pnoise(x * 4 / N, y * 5 / N, 4, 5, 8) > 0.72;
  return make(N, N, (x, y) => {
    const w = pnoise(x * 3 / N, y * 10 / N, 3, 10, 1) * 0.6 + pnoise(x * 6 / N, y * 20 / N, 6, 20, 2) * 0.4;
    if (slab(x, y)) {
      const top = !slab(x, y - 1), left = !slab(x - 1, y), bot = !slab(x, y + 1), right = !slab(x + 1, y);
      if (top || left || bot || right) return pick(p.lava.slice(3), 0.55, x, y);
      return pick(p.slab, 0.35 + (hash(x >> 1, y >> 1, 4) * 0.4), x, y);
    }
    const t = clamp(Math.pow(w, 1.15) * 1.25 - 0.05, 0, 1);
    return pick(p.lava, t, x, y);
  });
}
// bright dashes drawn over the lava (transparent elsewhere)
export function lavaGlint(scheme) {
  const L = scheme === 'light', N = 64, b = blank(N, N);
  for (let n = 0; n < 22; n++) {
    const y = Math.floor(hash(n, 1, 11) * N), x0 = Math.floor(hash(n, 2, 11) * N), len = 3 + Math.floor(hash(n, 3, 11) * 5);
    for (let i = 0; i < len; i++) b.col[y * N + mod(x0 + i, N)] = i === 0 || i === len - 1 ? (L ? '#ffd870' : '#ffb030') : (L ? '#fff6c0' : '#ffe48a');
  }
  return b;
}
// the lapping edge of the lava where it meets rock: 8 px across (inner = at the rock, outer = into the river)
export function lipTile(scheme, pool = false) {
  const L = scheme === 'light', c = L ? ['#fff6c0', '#ffe080', '#ffc850', '#ffa43a', '#ff7e1e', '#ea5812', '#c8380c', '#ea5812']
    : ['#ffe48a', '#ffc23a', '#ff9424', '#f46a16', '#e84e10', '#c8340c', '#a82a0c', '#c8340c'];
  // pool: the lava is inside the outline, so the glow fades out into the rock (transparent beyond 3 px)
  if (pool) return make(8, 4, (x) => (x < 3 ? [c[0], c[2], c[5]][x] : x < 5 && (x === 3 ? 1 : 0) ? (L ? '#a8685a' : '#7a3420') : null));
  return make(8, 4, (x) => c[x]);
}

// ---------------------------------------------------------------- the boss island top: a carved stone disc (circle UVs)
const ang = (a, b) => Math.atan2(b, a);
export function islandTop(scheme) {
  const p = PAL[scheme], N = 96, TAU = Math.PI * 2, K = 8;
  return make(N, N, (x, y) => {
    const a = (x + 0.5 - N / 2) / (N / 2), b = (y + 0.5 - N / 2) / (N / 2), r = Math.hypot(a, b);
    if (r > 1) return null;
    const th = mod(ang(a, b), TAU), cell = TAU / K, f = mod(th, cell) / cell, lit = -a * 0.6 - b * 0.8;
    const stone = (t) => pick(p.stone, clamp(t + lit * 0.18, 0, 1), x, y);
    if (r > 0.94) return lit > 0.2 ? p.stone[3] : p.stone[1];
    if (r > 0.9) return p.groove;
    if (r > 0.64) {
      const seam = Math.min(f, 1 - f) * cell * r * N / 2 < 0.9;
      if (seam) return p.groove;
      const rune = Math.abs(f - 0.5) * cell * r * N / 2 < 1.2 && r > 0.7 && r < 0.84;
      if (rune) return p.groove;
      return stone(0.35 + hash(Math.floor(th / cell), 1, 3) * 0.2 + (r > 0.86 ? 0.1 : 0));
    }
    if (r > 0.6) return p.groove;
    if (Math.abs(r - 0.34) < 0.02) return p.groove;
    if (r < 0.1) return p.stone[0];
    return stone(0.42 + (hash(Math.floor(th / (cell / 2)), Math.floor(r * 5), 9) - 0.5) * 0.22);
  });
}
export function runeGlow() {
  const N = 96, TAU = Math.PI * 2, K = 8;
  return make(N, N, (x, y) => {
    const a = (x + 0.5 - N / 2) / (N / 2), b = (y + 0.5 - N / 2) / (N / 2), r = Math.hypot(a, b);
    const th = mod(ang(a, b), TAU), cell = TAU / K, f = mod(th, cell) / cell;
    if (Math.abs(f - 0.5) * cell * r * N / 2 < 1.2 && r > 0.7 && r < 0.84) return Math.abs(f - 0.5) * cell * r * N / 2 < 0.6 ? '#fff0a0' : '#ffb030';
    if (r > 0.605 && r < 0.635 && Math.floor(th / (cell / 2)) % 2 === 0) return '#ff8a1f';
    if (r < 0.34 && r > 0.325 && Math.floor(th / (cell / 2)) % 2 === 1) return '#ffa43a';
    return null;
  });
}

// ---------------------------------------------------------------- stalactite / spire skin: vertical streaks, hot tip (row 0 = tip)
export function spikeTile(scheme, tip = true) {
  const r = PAL[scheme].rock;
  return make(16, 32, (x, y) => {
    if (tip && y < 5 && scheme === 'dark') return pick(['#ff8a1f', '#d0480e', '#8a2a0a', r[1]], y / 5, x, y);
    let c = pick([r[3], r[2], r[1]], 0.3 + hash(x >> 1, 3, 2) * 0.5, x, y);
    if (hash(x, 5, 7) < 0.2) c = r[3];
    if (x % 8 === 0) c = r[0] === '#7a6068' ? '#6a5260' : r[0];
    return c;
  });
}

// ---------------------------------------------------------------- lavafall (24 wide, tiles vertically)
export function fallTile() {
  const N = 32, W = 24, lv = PAL.dark.lava.slice(0, 5);
  return make(W, N, (x, y) => {
    if (x < 2 || x >= W - 2) return x === 0 || x === W - 1 ? '#0a0510' : x === 1 ? '#3a1810' : '#4a1c10';
    const s = pnoise(x * 5 / W, y * 3 / N, 6, 3, 6), t = clamp(0.25 + s * 0.7 + Math.sin(y / N * Math.PI * 4 + x * 0.3) * 0.08, 0, 1);
    if (pnoise(x * 3 / W, y * 4 / N, 3, 4, 9) > 0.66) return pick(['#4a140c', '#6a2010', '#8a2c10'], 0.3 + hash(x, y >> 1, 4) * 0.5, x, y); // dark crust floating down
    let c = pick(lv, t, x, y);
    if (hash(x, y >> 2, 3) < 0.03) c = '#ffd870';
    return c;
  });
}

// ---------------------------------------------------------------- sky gradient (tiles horizontally; row 0 = top)
export function skyTile(scheme, H = 256) {
  const s = PAL[scheme].sky, bands = { light: 14, dark: 10 }[scheme] ?? 12;
  return make(8, H, (x, y) => {
    const w = 1 - y / (H - 1); // 1 at the top; the horizon glow sits ~35% up from the bottom
    const t = w > 0.35 ? (w - 0.35) / 0.65 : (0.35 - w) / 0.35 * 0.5, k = Math.min(bands - 1, Math.floor(t * bands)) / (bands - 1) * (s.length - 1), i = Math.min(s.length - 2, Math.floor(k));
    return mix(s[i], s[i + 1], k - i); // flat bands, one colour per row group
  });
}

// ---------------------------------------------------------------- crater cone (light scheme backdrop, transparent) 288x96
export function coneBackdrop() {
  const W = 288, H = 96, g = Grid(W, H);
  const ramps = {
    hill: ['#d6bcba', '#c0a0a4', '#a88a94', '#907682', '#6e5668'],
    cone: ['#b07458', '#8a5240', '#6e3e34', '#4e2828', '#241012'],
    ash: ['#e8d0c4', '#d4b4aa', '#b8948e', '#967478', '#6e5254'],
    lava: ['#fff6b0', '#ffc23a', '#ff8a1f', '#d0480e', '#3a0c04'],
  };
  fill(g, 'hill', P([[0, 96], [0, 62], [26, 54], [54, 60], [84, 48], [112, 56], [190, 54], [228, 44], [262, 56], [288, 50], [288, 96]]));
  fill(g, 'cone', P([[34, 96], [66, 72], [96, 54], [118, 34], [131, 19], [138, 12], [158, 12], [166, 19], [180, 36], [204, 54], [234, 72], [264, 96]]));
  fill(g, 'lava', E(148, 12, 9, 2));
  const over = [];
  const vein = (x, y, steps, dx) => { for (let i = 0; i < steps; i++) { over.push([x, y, i % 3 === 0 ? '#fff0a0' : i % 2 ? '#ffb030' : '#ff8a1f']); y++; if (i % 3 === 2) x += dx; } };
  vein(145, 15, 20, -1); vein(152, 15, 14, 1); vein(148, 16, 26, 0);
  for (let i = 0; i < 38; i++) { const x = 70 + Math.floor(hash(i, 1, 4) * 150), y = 52 + Math.floor(hash(i, 2, 4) * 40); over.push([x, y, hash(i, 3, 4) < 0.5 ? '#6e3e34' : '#b07458']); }
  return bake(g, over, ramps);
}

// ---------------------------------------------------------------- smoke puff: a grey-tone cloud (24x24); tinted per scheme in the shader
export function puffTile() {
  const g = Grid(24, 24);
  fill(g, 'p', OR(E(8, 15, 7, 6), E(16, 14, 7.5, 6.5), E(12, 10, 7.5, 6.5), E(12, 17, 10, 4.5)));
  return bake(g, [], { p: ['#ffffff', '#d6d6d6', '#a8a8a8', '#7c7c7c', '#5c5c5c'] });
}

// ---------------------------------------------------------------- rank plinth (combat stage): a basalt block, metal-rimmed top plate
// top plate: the podium plate drawn square (W x H px, the aspect of the plinth top), metal rim by tier (0 gold, 1 silver, 2 bronze)
export function plinthTop(tier, scheme, W = 60, H = 54) {
  const p = PAL[scheme], rim = [RAMPS.gold, RAMPS.silver, BRONZE][tier];
  return make(W, H, (x, y) => {
    const a = (x + 0.5 - W / 2) / (W / 2), b = (y + 0.5 - H / 2) / (H / 2);
    const ex = Math.min(x, W - 1 - x), ey = Math.min(y, H - 1 - y), e = Math.min(ex, ey), hd = Math.max(Math.abs(a), Math.abs(b));
    const lit = -a * 0.6 - b * 0.8, litEdge = (ey === y && ey <= ex) || (ex === x && ex < ey);
    if (e === 0) return rim[4];
    if (e < 4) return e === 1 ? (litEdge ? rim[0] : rim[1]) : (litEdge ? rim[1] : rim[2]);
    if (e === 4) return rim[3];
    if (e === 5) return p.groove;
    if ((ex === 2 || ex === W - 3) && (ey === 2 || ey === H - 3)) return rim[4]; // corner rivets
    let c = pick(p.stone, 0.4 + lit * 0.22 + (hash(x >> 2, y >> 2, 2) - 0.5) * 0.2, x, y);
    if (e === 11) c = p.groove;
    else if (e === 12 && lit < 0) c = p.stone[3];
    if (hd < 0.16) c = pick(rim, 0.15 + 0.4 * (lit + 1) / 2, x, y);
    return c;
  });
}

// front face: basalt columns at 32 px a unit (W x H px, H follows the plinth's height) and a framed metal plaque with the place numeral
// drawn two pixels a dot in the tier's metal; in the dark scheme a crack in an outer column glows
export function plinthFront(n, scheme, H, W = 54) {
  const L = scheme === 'light', r = PAL[scheme].rock, ramp = [RAMPS.gold, RAMPS.silver, BRONZE][n - 1], B = 9;
  const ph = Math.min(H - 2, 18), pw = 16, px0 = Math.floor((W - pw) / 2), py0 = Math.floor((H - ph) / 2);
  const dx0 = px0 + 3, dy0 = py0 + Math.floor((ph - 14) / 2), digit = DIGITS[n];
  const dot = (gx, gy) => gy >= 0 && gy < 7 && gx >= 0 && gx < 5 && digit[gy][gx] === '#';
  return make(W, H, (x, y) => {
    if (x >= px0 - 1 && x < px0 + pw + 1 && y >= py0 - 1 && y < py0 + ph + 1) {
      const ix = x - px0, iy = y - py0;
      if (ix < 0 || iy < 0 || ix >= pw || iy >= ph) return '#07040c'; // dark bevel
      const gx = Math.floor((x - dx0) / 2), gy = Math.floor((y - dy0) / 2);
      if (dot(gx, gy)) return ramp[4];
      if (dot(Math.floor((x - 1 - dx0) / 2), Math.floor((y - 1 - dy0) / 2))) return ramp[3]; // cast shadow down-right of the numeral
      if ((ix === 1 || ix === pw - 2) && (iy === 1 || iy === ph - 2)) return ramp[3]; // rivets
      if (ix === 0 || iy === 0) return ramp[0];
      if (ix === pw - 1 || iy === ph - 1) return ramp[2];
      return pick([ramp[2], ramp[1], ramp[0]], 0.6 - iy / ph * 0.35 + (hash(x, y, 7) - 0.5) * 0.15, x, y);
    }
    const band = Math.floor(x / B), bx = x % B, yy = mod(y + Math.floor(hash(band, 1, 13) * 32), 32);
    let c = pick([r[3], r[2], r[1], r[0]], 0.32 + hash(band, 2, 14) * 0.22 - bx / B * 0.3, x, y);
    if (bx === 0) c = mix(r[0], r[1], 0.4);
    else if (bx >= B - 2) c = r[3];
    if (yy === 0) c = r[3];
    if (y === 0) c = mix(r[0], r[1], 0.25); // lit top edge under the plate
    if (y >= H - 2) c = y === H - 1 ? r[4] : r[3]; // foot in shadow
    if (!L && (band === 0 || band === 5) && hash(band, 9, 12 + n) < 0.6) { // a glowing crack in an outer column
      const cx = band * B + 3 + Math.floor(hash(band, 5, 8) * 2), y0 = Math.floor(H * 0.3);
      if (x === cx && y > y0 && y < H - 3) c = pick(GLOW, 0.3 + 0.5 * ((y - y0) % 6) / 6, x, y);
    }
    return c;
  });
}

