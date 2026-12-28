// Volcano environment: every texture is a hand-built pixel grid (pure, no DOM, no three.js).
// Palettes: dark = lava-lit cavern, light = the crater rim in ash daylight. Each function returns a baked sprite { w, h, col }.
import { Grid, fill, E, OR, bake } from '../../pixel/engine.js';

// ---------------------------------------------------------------- palette helpers
const RGB = new Map();
const rgb = (h) => { let v = RGB.get(h); if (!v) RGB.set(h, (v = [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)])); return v; };
const hexOf = (c) => '#' + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
const mix = (a, b, t) => { const x = rgb(a), y = rgb(b); return hexOf([x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t]); };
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
const PAL = {
  dark: {
    lava: ['#8a1a0a', '#c8340c', '#e84e10', '#f46a16', '#ff9424', '#ffc850'],
    slab: ['#3a1210', '#5a1c14', '#7a2a1a'],
    sky: ['#2a0c0c', '#1c0a0e', '#14080e', '#0e060c', '#0a0408', '#080307'],
  },
  light: {
    lava: ['#c8380c', '#ea5812', '#ff7e1e', '#ffa43a', '#ffcc50', '#fff0a0'],
    slab: ['#6a3a2a', '#8a4e38', '#a86a4a'],
    sky: ['#fdddb4', '#fbca98', '#f6d8b8', '#e8dcd4', '#cad4e2', '#98aed0'],
  },
  // twilight skies (only the sky is drawn from these; horizon colour first, zenith last)
  dawn: { sky: ['#ffd2a0', '#ffb98e', '#f4a79c', '#d79aaa', '#a490b8', '#6a74a8'] },
  dusk: { sky: ['#ff9a48', '#f26a3c', '#d04a48', '#9a3c68', '#5c2e68', '#2c1c48'] },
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
    return p.lava[Math.round(t * (p.lava.length - 1))];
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
const ang = (a, b) => Math.atan2(b, a);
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

// ---------------------------------------------------------------- smoke puff: a grey-tone cloud (24x24); tinted per scheme in the shader
export function puffTile() {
  const g = Grid(24, 24);
  fill(g, 'p', OR(E(8, 15, 7, 6), E(16, 14, 7.5, 6.5), E(12, 10, 7.5, 6.5), E(12, 17, 10, 4.5)));
  return bake(g, [], { p: ['#ffffff', '#d6d6d6', '#a8a8a8', '#7c7c7c', '#5c5c5c'] });
}
