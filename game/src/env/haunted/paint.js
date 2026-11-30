// Hand-drawn pixel textures for the haunted environment, one painter per surface, each in a dark (night in the
// tower) and a light (misty dusk) palette. All pure: they return baked sprites { w, h, col }, textures.js turns them
// into canvases.
import { strBake, rgba } from '../../pixel/engine.js';
import { surf, rng, B4, dith, DIGITS, glyph, scaleUp } from './kit.js';

const PAL = {
  dark: {
    brick: ['#2a2448', '#312a52', '#241f3e', '#352d58'], brickHi: '#4e4484', brickSh: '#161228', mortar: '#0c0918', chip: '#1a1530',
    stone: ['#8680b2', '#8e88bc', '#7a74a6', '#968fc4'], stoneHi: '#bdb8e8', stoneSh: '#4a4478', seam: '#1c1636',
    dirt: ['#120d20', '#191229', '#201833'], grass: '#2b5240', grassHi: '#3d7656',
    moss: ['#3c8460', '#52a878'], mossDk: '#285e44',
    flag: ['#38325e', '#3e3866', '#322c56', '#443e6e'], flagHi: '#5e5898', flagSh: '#171230',
    rune: '#58f0a4', runeDim: '#2a6a50', slab: ['#8a7cb8', '#7c6eac', '#6e609e'], slabHi: '#b4a8d8',
  },
  light: {
    brick: ['#46426a', '#4c4872', '#403c62', '#524e7a'], brickHi: '#7470a0', brickSh: '#2e2b4a', mortar: '#1e1c36', chip: '#3a3856',
    stone: ['#8c88aa', '#948fb4', '#827ea0', '#9c98bc'], stoneHi: '#bcb8d8', stoneSh: '#5c5880', seam: '#3e3a5c',
    dirt: ['#6a7468', '#5a6a5c', '#4c5c50'], grass: '#4c6a56', grassHi: '#8d9d96',
    moss: ['#7ca274', '#a6cc9a'], mossDk: '#4c6e48',
    flag: ['#8a86a8', '#9490b0', '#807c9e', '#9c98b8'], flagHi: '#b8b4d2', flagSh: '#5a567a',
    rune: '#7ad8a8', runeDim: '#4a8a6c', slab: ['#a4a0c0', '#9894b8', '#8884a8'], slabHi: '#c8c4e0',
  },
};
const shade = (hex, k) => { const [r, g, b] = rgba(hex), h = (v) => Math.round(v * k).toString(16).padStart(2, '0'); return '#' + h(r) + h(g) + h(b); };
export const pal = (L) => PAL[L ? 'light' : 'dark'];

// ---- tiling brick wall, 32x32 px = 2 x 2 world units ----
export function brick(L) {
  const p = pal(L), s = surf(32, 32, true), r = rng(L ? 5 : 3);
  s.rect(0, 0, 32, 32, p.mortar);
  for (let row = 0; row < 4; row++) for (let k = 0; k < 2; k++) {
    const x0 = k * 16 - (row % 2) * 8, y0 = row * 8, c = p.brick[(r() * p.brick.length) | 0];
    s.rect(x0 + 1, y0 + 1, 15, 7, c);
    s.rect(x0 + 1, y0 + 1, 15, 1, p.brickHi); s.rect(x0 + 1, y0 + 1, 1, 7, p.brickHi);
    s.rect(x0 + 1, y0 + 7, 15, 1, p.brickSh); s.rect(x0 + 15, y0 + 1, 1, 7, p.brickSh);
    if (r() < 0.35) s.rect(x0 + 3 + ((r() * 8) | 0), y0 + 3, 3, 2, p.chip);
    if (r() < 0.2) s.px(x0 + 4 + ((r() * 8) | 0), y0 + 2, p.brickHi);
  }
  return s;
}

// ---- tiling mossy stone blocks, 32x32 px = 1 x 1 world units (podium sides, dais, graves) ----
export function stoneBlocks(L, moss = true) {
  const p = pal(L), s = surf(32, 32, true), r = rng(L ? 17 : 13);
  s.rect(0, 0, 32, 32, p.seam);
  for (let row = 0; row < 2; row++) for (let k = 0; k < 2; k++) {
    const x0 = k * 16 + (row % 2) * 8, y0 = row * 16, c = p.stone[(r() * p.stone.length) | 0];
    s.rect(x0 + 1, y0 + 1, 15, 15, c);
    s.rect(x0 + 1, y0 + 1, 15, 1, p.stoneHi); s.rect(x0 + 1, y0 + 1, 1, 15, p.stoneHi);
    s.rect(x0 + 1, y0 + 15, 15, 1, p.stoneSh); s.rect(x0 + 15, y0 + 1, 1, 15, p.stoneSh);
    for (let i = 0; i < 3; i++) s.px(x0 + 3 + r() * 11, y0 + 3 + r() * 11, r() < 0.5 ? p.stoneSh : p.stoneHi);
  }
  // moss creeping up from the bottom seam
  if (moss) for (let x = 0; x < 32; x++) { const hgt = 1 + ((Math.sin(x * 0.9) + Math.sin(x * 0.37 + 2) + 2) * 1.2) | 0; for (let j = 0; j < hgt; j++) s.px(x, 31 - j, j === hgt - 1 ? p.moss[1] : j > 1 ? p.mossDk : p.moss[0]); }
  return s;
}

// ---- the courtyard floor, 416x416 px for 26 x 26 units (16 px per unit), flagstones that dissolve into dirt and grass ----
export const FLOOR_SIZE = 26;
export function floor(L) {
  const N = 416, p = pal(L), s = surf(N, N), r = rng(L ? 71 : 61), U = N / FLOOR_SIZE, c0 = N / 2;
  const dist = (x, y) => Math.hypot(x - c0, y - c0) / U;
  const ground = L ? ['#5f7f69', '#506f5b', '#42604d', '#355040'] : p.dirt;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) s.col[y * N + x] = dith(ground, 0.15 + 0.6 * ((Math.sin(x * 0.07) * Math.cos(y * 0.05) + 1) / 2) * (r() * 0.5 + 0.5), x, y);
  // tufts of grass / dead grass
  for (let i = 0; i < 1400; i++) { const x = r() * N, y = r() * N; s.px(x, y, p.grass); s.px(x, y - 1, p.grass); if (r() < 0.4) s.px(x + 1, y - 2, p.grassHi); }
  // flagstones
  for (let y = 0, row = 0; y < N; row++) {
    const rh = 13 + ((r() * 7) | 0);
    for (let x = -((r() * 20) | 0); x < N; ) {
      const bw = 20 + ((r() * 16) | 0), cx = x + bw / 2, cy = y + rh / 2, d = dist(cx, cy);
      x += bw;
      if (d > 10.8 || (d > 8.6 && r() < (d - 8.6) / 2.2)) continue;
      const col = p.flag[(r() * 4) | 0], xs = x - bw, w = bw - 1, h = rh - 1;
      s.rect(xs + 1, y + 1, w, h, col);
      s.rect(xs + 1, y + 1, w, 1, p.flagHi); s.rect(xs + 1, y + 1, 1, h, p.flagHi);
      s.rect(xs + 1, y + h, w, 1, p.flagSh); s.rect(xs + w, y + 1, 1, h, p.flagSh);
      if (r() < 0.3) { // crack
        let cx2 = xs + 3 + r() * (w - 6), cy2 = y + 2;
        for (let k = 0; k < h - 3; k++) { s.px(cx2, cy2 + k, p.flagSh); if (r() < 0.4) cx2 += r() < 0.5 ? -1 : 1; }
      }
      if (r() < 0.22) for (let k = 0; k < 6; k++) s.px(xs + 2 + r() * (w - 3), y + 2 + r() * (h - 2), r() < 0.6 ? p.moss[0] : p.mossDk);
      if (r() < 0.2) for (let k = 0; k < 4; k++) s.px(xs + 2 + r() * (w - 3), y + 2 + r() * (h - 2), p.flagHi);
    }
    y += rh;
  }
  // lamp-lit stage, darker toward the walls and the edge
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const c = s.col[y * N + x]; if (!c) continue;
    const d = Math.hypot((x - c0) / U, (y - c0) / U - 0.5), k = d < 4.5 ? 1 : Math.max(L ? 0.55 : 0.4, 1 - (d - 4.5) * (L ? 0.075 : 0.105));
    if (k < 1) s.col[y * N + x] = shade(c, k);
  }
  // rubble and bones of leaves near the edge
  for (let i = 0; i < 90; i++) { const a = r() * 6.283, dd = 6 + r() * 5, x = c0 + Math.cos(a) * dd * U, y = c0 + Math.sin(a) * dd * U; s.rect(x, y, 2, 1, p.flagHi); s.px(x + 1, y + 1, p.flagSh); }
  return s;
}

// ---- podium: front plate with a carved numeral, and the slab on top ----
export function podiumFront(L, n, hpx) {
  const p = pal(L), s = surf(64, hpx), r = rng(40 + n);
  s.rect(0, 0, 64, hpx, p.seam);
  const rows = hpx > 20 ? 2 : 1, rh = hpx / rows;
  for (let j = 0; j < rows; j++) for (let k = 0; k < 2; k++) {
    const x0 = k * 32 + (j % 2) * 10 - 10 * (rows === 1 ? 0 : 0), y0 = Math.round(j * rh);
    for (const xs of [x0, x0 + 32, x0 - 32]) {
      s.rect(xs + 1, y0 + 1, 31, rh - 1, p.stone[(r() * 4) | 0]);
      s.rect(xs + 1, y0 + 1, 31, 1, p.stoneHi); s.rect(xs + 1, y0 + 1, 1, rh - 1, p.stoneHi);
      s.rect(xs + 1, Math.round(y0 + rh) - 1, 31, 1, p.stoneSh); s.rect(xs + 31, y0 + 1, 1, rh - 1, p.stoneSh);
    }
  }
  // inset plate
  const gh = 14, gy = Math.round((hpx - gh) / 2) + 1;
  s.rect(22, gy - 2, 20, gh + 3, p.seam); s.rect(23, gy - 1, 18, gh + 1, p.stoneSh); s.rect(23, gy - 1, 18, 1, p.stone[2]);
  const g = scaleUp(glyph(DIGITS[n], p.rune), 2);
  s.blit(scaleUp(glyph(DIGITS[n], L ? '#2c5a46' : '#0b2a1e'), 2), 27, gy + 1);
  s.blit(g, 26, gy);
  // edge wear: chipped corners and a hairline crack
  for (const [cx, cy, sx, sy] of [[0, 0, 1, 1], [63, 0, -1, 1], [0, hpx - 1, 1, -1], [63, hpx - 1, -1, -1]]) { if (r() < 0.8) { s.px(cx, cy, p.seam); s.px(cx + sx, cy, p.seam); s.px(cx, cy + sy, p.seam); if (r() < 0.5) s.px(cx + sx * 2, cy, p.seam); } }
  { let x = 6 + ((r() * 10) | 0), y = 1; while (y < hpx - 2) { s.px(x, y, p.stoneSh); y++; if (r() < 0.45) x += r() < 0.5 ? -1 : 1; } }
  // moss at the foot
  for (let x = 0; x < 64; x++) { const hh = ((Math.sin(x * 0.8 + n) + Math.sin(x * 0.31) + 2) * 1.1) | 0; for (let j = 0; j < hh; j++) s.px(x, hpx - 1 - j, j === hh - 1 ? p.moss[1] : p.mossDk); }
  return s;
}
export function podiumTop(L, n) {
  const p = pal(L), s = surf(32, 32), r = rng(90 + n);
  s.rect(0, 0, 32, 32, p.slab[1]);
  for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) if (r() < 0.1) s.px(x, y, p.slab[(r() * 3) | 0]);
  s.rect(0, 0, 32, 1, p.slabHi); s.rect(0, 0, 1, 32, p.slabHi); s.rect(0, 31, 32, 1, p.stoneSh); s.rect(31, 0, 1, 32, p.stoneSh);
  s.rect(3, 3, 26, 1, p.stoneSh); s.rect(3, 3, 1, 26, p.stoneSh); s.rect(3, 28, 26, 1, p.slabHi); s.rect(28, 3, 1, 26, p.slabHi);
  for (const [x, y] of [[1, 1], [29, 1], [1, 29], [29, 29]]) { s.rect(x, y, 2, 2, p.rune); }
  for (let i = 0; i < 3; i++) { const x = 7 + r() * 18, y = 7 + r() * 18; s.line(x, y, x + (r() * 5 - 2), y + (r() * 5 - 2), p.stoneSh); }
  return s;
}

// ---- boss dais: top with a rune ring, and the glow layer drawn over it ----
const RUNES = [
  ['.#.#.', '#####', '.#.#.', '..#..', '..#..'], ['#...#', '.#.#.', '..#..', '.#.#.', '#...#'], ['..#..', '.###.', '#.#.#', '..#..', '.#.#.'],
  ['####.', '#..#.', '####.', '#....', '#....'], ['#.#.#', '.###.', '..#..', '.###.', '#.#.#'], ['.##..', '#..#.', '#..#.', '.##..', '..#..'],
  ['#.#..', '###..', '.#.#.', '..###', '..#.#'], ['..#..', '.#.#.', '#...#', '.#.#.', '..#..'],
];
export function dais(L) {
  const p = pal(L), N = 96, c = N / 2, base = surf(N, N), glow = surf(N, N), r = rng(L ? 8 : 9);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const d = Math.hypot(x + 0.5 - c, y + 0.5 - c);
    if (d > c) continue;
    base.col[y * N + x] = dith(p.slab, 0.3 + r() * 0.5, x, y);
  }
  const ring = (rad, col, tgt = base) => { for (let a = 0; a < 6.2832; a += 0.7 / rad) tgt.px(c + Math.cos(a) * rad, c + Math.sin(a) * rad, col); };
  ring(c - 1, p.stoneSh); ring(c - 2, p.slabHi); ring(c - 8, p.stoneSh); ring(c - 9, p.slabHi); ring(c - 21, p.stoneSh); ring(c - 22, p.slabHi); ring(11, p.stoneSh); ring(12, p.slabHi);
  for (let k = 0; k < 8; k++) { const a = (k + 0.5) / 8 * 6.2832; base.line(c + Math.cos(a) * 12, c + Math.sin(a) * 12, c + Math.cos(a) * (c - 9), c + Math.sin(a) * (c - 9), p.stoneSh); }
  const bandR = c - 15;
  for (let k = 0; k < 12; k++) {
    const a = k / 12 * 6.2832 + 0.2, gx = Math.round(c + Math.cos(a) * bandR - 2), gy = Math.round(c + Math.sin(a) * bandR - 2);
    base.blit(strBake(RUNES[k % 8], { '#': p.runeDim }), gx, gy);
    glow.blit(strBake(RUNES[k % 8], { '#': p.rune }), gx, gy);
  }
  for (let k = 0; k < 5; k++) { const a = k / 5 * 6.2832 - 1.5708, b = ((k + 2) % 5) / 5 * 6.2832 - 1.5708; glow.line(c + Math.cos(a) * 9, c + Math.sin(a) * 9, c + Math.cos(b) * 9, c + Math.sin(b) * 9, p.rune); }
  ring(9, p.rune, glow); ring(5, p.rune, glow); ring(c - 21, p.rune, glow);
  return { base, glow };
}

// ---- the stained-glass window (56x104 px = 3.5 x 6.5 units), gothic arch with a rosette ----
export function windowArt(L) {
  const W = 56, H = 104, cx = 28, rad = 28, s = surf(W, H);
  const inArch = (x, y, e) => { const dx = x - cx + 0.5; if (Math.abs(dx) > rad + e) return false; if (y >= rad) return y <= H + e; return dx * dx + (y - rad) ** 2 <= (rad + e) ** 2; };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (inArch(x, y, 0)) s.col[y * W + x] = '#0a0714';
    if (inArch(x, y, -1)) s.col[y * W + x] = x < cx ? '#6a5f9c' : '#4a4274';
    if (inArch(x, y, -3)) s.col[y * W + x] = x < cx ? '#4a4274' : '#352e58';
    if (inArch(x, y, -5)) s.col[y * W + x] = '#120c20';
  }
  const GL = ['#7a3fe0', '#3ee08f', '#b04ad8', '#2f9a6a', '#5a32b0'];
  const g0 = 6, gw = W - 2 * g0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!inArch(x, y, -6)) continue;
    const u = x - g0, v = y - 4, cu = (u / 7) | 0, cv = (v / 8) | 0;
    if (u % 7 === 0 || v % 8 === 0) { s.col[y * W + x] = '#120c20'; continue; }
    s.col[y * W + x] = GL[(cu * 3 + cv * 2 + (cv > 3 ? 1 : 0)) % 5];
    if (u % 7 === 1 && v % 8 === 1) s.col[y * W + x] = '#ffffff';
    if (u % 7 === 2 && v % 8 === 2) s.col[y * W + x] = '#d8c8ff';
  }
  // rosette
  for (let dy = -9; dy <= 9; dy++) for (let dx = -9; dx <= 9; dx++) {
    const d = Math.hypot(dx, dy), x = cx + dx, y = rad + dy;
    if (d <= 2.2) s.px(x, y, '#fff0c0'); else if (d <= 7.2) s.px(x, y, ((Math.atan2(dy, dx) * 4 / Math.PI + 8) | 0) % 2 ? '#e8a8ff' : '#6af0b0'); else if (d <= 8.6) s.px(x, y, '#120c20');
  }
  // mullion and transom
  s.rect(cx - 1, rad + 9, 2, H - rad - 12, '#120c20'); s.rect(g0, 62, gw, 2, '#120c20');
  void gw;
  // the lower glass fades to deep tones, so whatever stands in front of it (the boss) reads against calm colour
  for (let y = 36; y < H; y++) for (let x = 0; x < W; x++) { const c = s.col[y * W + x]; if (c && c !== '#120c20') { const t = Math.min(1, (y - 36) / 30); if (!L) s.col[y * W + x] = shade(c, 1 - 0.5 * t); else { const [r, g, b] = rgba(c), m = (v, to) => Math.round(v + (to - v) * 0.55 * t).toString(16).padStart(2, '0'); s.col[y * W + x] = '#' + m(r, 232) + m(g, 220) + m(b, 240); } } }
  return s;
}

// ---- crypt door: arched opening with bars and a ghost-green glow at the foot (24x40) ----
export function door(L) {
  const W = 28, H = 44, cx = 14, rad = 14, s = surf(W, H), r = rng(5);
  const inD = (x, y, e) => { const dx = x - cx + 0.5; if (Math.abs(dx) > rad + e) return false; if (y >= rad) return y <= H + e; return dx * dx + (y - rad) ** 2 <= (rad + e) ** 2; };
  const p = pal(L);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (inD(x, y, 0)) s.col[y * W + x] = '#0a0714';
    if (inD(x, y, -1)) s.col[y * W + x] = x < cx ? p.stoneHi : p.stone[2];
    if (inD(x, y, -3)) s.col[y * W + x] = dith(['#05030c', '#0c0a1c', '#1a4a3c', '#3fae84'], Math.max(0, (y - (H - 22)) / 22), x, y);
  }
  for (let x = 6; x < 23; x += 4) for (let y = 5; y < H; y++) if (inD(x, y, -4)) s.px(x, y, y % 3 ? '#4a4672' : '#2a2646');
  for (const yy of [rad + 3, rad + 14]) for (let x = 3; x < 25; x++) if (inD(x, yy, -3)) s.px(x, yy, '#3a3660');
  void r;
  return s;
}

// ---- moon (dark) / pale sun behind the mist (light), 128x128 with a dithered halo ----
export function moon(L) {
  const N = 128, c = N / 2, s = surf(N, N), R = 26;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = x + 0.5 - c, dy = y + 0.5 - c, d = Math.hypot(dx, dy);
    if (d <= R) { s.col[y * N + x] = L ? (dx + dy > R * 0.55 ? '#ffd8b8' : '#fff8ea') : (dx + dy > R * 0.55 ? '#b7aee6' : '#e9e4ff'); continue; }
    if (d < c - 1) { const t = (d - R) / (c - R); if ((1 - t) * 1.1 * 16 - 4 > B4[(y & 3) * 4 + (x & 3)]) s.col[y * N + x] = L ? (t < 0.4 ? '#ffb890d0' : '#f09890a0') : (t < 0.4 ? '#6a58c0b0' : '#4a3a9890'); }
  }
  if (!L) {
    for (const [cx, cy, rx, ry] of [[-9, -8, 5, 4], [8, 6, 6, 5], [-6, 12, 3, 2.5], [10, -12, 3, 2]]) { s.ell(c + cx, c + cy, rx, ry, '#c9bff0'); s.ell(c + cx - 1, c + cy - 1, rx - 1.5, ry - 1.5, '#d8d0f8'); }
  } else {
    for (const [cx, cy, rx, ry] of [[-8, -7, 4, 3], [9, 7, 5, 4]]) s.ell(c + cx, c + cy, rx, ry, '#efcfc4');
  }
  return s;
}

// ---- sky dome texture 1024x512 (equirect): zenith at the top row, horizon at row 256 ----
export function sky(L) {
  const W = 1024, H = 512, HZ = 256, s = surf(W, H), r = rng(L ? 44 : 33);
  const RAMP = L ? ['#4a4682', '#6a62a0', '#8c80b0', '#b494b4', '#e0a0a0', '#f0b090'] : ['#05040c', '#0b0820', '#140e38', '#201650', '#2e2270', '#3e2f88'];
  const BELOW = L ? ['#f0b090', '#d4a8b0', '#b4a6c0'] : ['#3a2c80', '#2f2470', '#2a2062'];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) s.col[y * W + x] = y < HZ ? dith(RAMP, 1 - Math.pow(1 - y / HZ, 0.8), x, y) : dith(BELOW, (y - HZ) / HZ, x, y);
  if (!L) {
    for (let i = 0; i < 700; i++) { const x = r() * W, y = r() * 230; s.px(x, y, r() < 0.7 ? '#9a90d8' : '#e0d8ff'); if (r() < 0.1) { s.px(x + 1, y, '#9a90d8'); s.px(x, y + 1, '#9a90d8'); s.px(x - 1, y, '#9a90d8'); s.px(x, y - 1, '#9a90d8'); } }
    for (let i = 0; i < 30; i++) { const y = 60 + r() * 170, x = r() * W, l = 40 + r() * 140; s.rect(x, y, l, 2 + (r() < 0.4 ? 2 : 0), '#1e1550'); s.rect(x + 10, y + 4, l * 0.6, 2, '#2a2068'); }
  } else {
    for (let i = 0; i < 16; i++) {
      const cx = r() * W, cy = 110 + r() * 110, rw = 60 + r() * 120, rh = 5 + r() * 9;
      for (let dy = -rh; dy <= rh; dy += 2) { const hw = rw * Math.sqrt(1 - (dy / rh) ** 2); s.rect(cx - hw, cy + dy, hw * 2, 2, dy < -rh * 0.3 ? '#d6a8b4' : dy < rh * 0.3 ? '#a68aa8' : '#85709c'); }
    }
  }
  return s;
}

// ---- soft fog cloud tile, 64x64, white with alpha so the material tints it ----
export function fogTile(seed = 1) {
  const N = 64, s = surf(N, N, true), r = rng(seed), blobs = [];
  for (let i = 0; i < 9; i++) blobs.push([r() * N, r() * N, 7 + r() * 9, 3 + r() * 4]);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let d = 0;
    for (const [bx, by, rx, ry] of blobs) for (const ox of [-N, 0, N]) for (const oy of [-N, 0, N]) { const q = ((x - bx - ox) / rx) ** 2 + ((y - by - oy) / ry) ** 2; if (q < 1) d += 1 - q; }
    const b = B4[(y & 3) * 4 + (x & 3)] / 16;
    if (d > 0.7 + b * 0.0 && d > 0.55) s.col[y * N + x] = d > 0.95 ? '#ffffffa0' : '#ffffff60';
    else if (d > 0.18 + b * 0.3) s.col[y * N + x] = '#ffffff38';
  }
  return s;
}
// light shaft: 16x64, white alpha, brighter on the centre column, fading down
export function beam() {
  const W = 16, H = 64, s = surf(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const e = 1 - Math.abs(x + 0.5 - W / 2) / (W / 2), t = e * (0.35 + 0.65 * (1 - y / H)), b = B4[(y & 3) * 4 + (x & 3)] / 16;
    if (t > 0.5 + b * 0.3) s.col[y * W + x] = '#ffffffa0'; else if (t > 0.18 + b * 0.25) s.col[y * W + x] = '#ffffff50';
  }
  return s;
}
// round glow, 24x24, three alpha steps
export function glow() {
  const N = 24, s = surf(N, N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const t = 1 - Math.hypot(x + 0.5 - N / 2, y + 0.5 - N / 2) / (N / 2), b = B4[(y & 3) * 4 + (x & 3)] / 16;
    if (t > 0.6 + b * 0.2) s.col[y * N + x] = '#ffffffc0'; else if (t > 0.3 + b * 0.25) s.col[y * N + x] = '#ffffff60'; else if (t > 0.05 + b * 0.2) s.col[y * N + x] = '#ffffff28';
  }
  return s;
}
export const dot = () => strBake(['#'], { '#': '#ffffff' });

// ---- small sprites: flames, wisps, bats, lantern glass ----
const FLAME = [['..y..', '.yoy.', '.yoy.', 'yorOy', '.yOy.'], ['.y...', '.yy..', 'yooy.', 'yorOy', '.yOy.']];
export const flames = (green) => FLAME.map((rows) => strBake(rows, green ? { y: '#3fc484', o: '#82f6b6', r: '#d8ffe8', O: '#ffffff' } : { y: '#c2780c', o: '#f9a31a', r: '#fbd24a', O: '#fff6c0' }));
export const WISP = [['...o...', '..ooo..', '.oyyyo.', '.oyrro.', 'oyyrryo', 'oyyrryo', '.oyyyo.', '..ooo..'], ['...o...', '...oo..', '.oyyyo.', 'oyyrryo', 'oyyrrro', '.oyrryo', '.oyyyo.', '..ooo..']];
export const wisps = () => WISP.map((rows) => strBake(rows, { o: '#2fa060', y: '#5fe89a', r: '#c8ffdc' }));
export function bats(L) {
  const k = L ? '#f0dce8' : '#cfc2ff', m = L ? '#2e2a4a' : '#261c4c';
  const rows = [['....kkk....', '.k.kmmmk.k.', 'kmkmmmmmkmk', 'kmmmmmmmmmk', '.kkmmmmmkk.', '...kmmmk...', '....k.k....'], ['k.........k', 'kk.......kk', 'kmk.kkk.kmk', 'kmmkmmmkmmk', '.kmmmmmmmk.', '..kkmmmkk..', '....k.k....']];
  return rows.map((r) => strBake(r, { k, m }));
}
export function lanternGlass() {
  return strBake(['.kkkkkk.', 'kffffffk', 'kfyyyyfk', 'kyoOOoyk', 'kyoOOoyk', 'kyoOOoyk', 'kfyooyfk', 'kfyyyyfk', '.kkkkkk.'], { k: '#140a02', f: '#7a4812', y: '#f0a020', o: '#ffd04a', O: '#fff8d0' });
}

// ---- distant skyline ring, 1536x96 (360 deg): misty hills, a ragged tree line, dead trees and ruined spires ----
export function horizon(L) {
  const W = 1536, H = 96, s = surf(W, H), r = rng(L ? 12 : 21);
  const far = L ? '#9c8fb2' : '#241c60', farHi = L ? '#b0a2c4' : '#3a2e84', near = L ? '#766a92' : '#120d30', nearHi = L ? '#8c80a8' : '#1e1650';
  const fog = L ? '#b4a6c0' : '#2a2062';
  const hillY = (x) => H - 26 - 6 * Math.sin(x * 0.011 + 1) - 3 * Math.sin(x * 0.029) - 1 * Math.sin(x * 0.07 + 2);
  const nearY = (x) => H - 17 - 3 * Math.sin(x * 0.021 + 3) - 2 * Math.sin(x * 0.09);
  const jag = []; { let v = 0; for (let x = 0; x < W; x++) { if (x % 3 === 0) v = r(); jag.push(v); } }
  for (let x = 0; x < W; x++) {
    const h0 = Math.round(hillY(x) + jag[x] * 3 + Math.sin(x * 0.35) * 1.2);
    for (let y = h0; y < H; y++) s.px(x, y, y <= h0 + 1 ? farHi : dith([far, far, '#' + (L ? 'a89cbc' : '2a2068'), fog], (y - h0) / (H - h0 + 4), x, y));
    const h1 = Math.round(nearY(x) + jag[(x * 7) % W] * 4 + (jag[x] > 0.8 ? -3 : 0));
    for (let y = h1; y < H; y++) s.px(x, y, y === h1 ? nearHi : near);
  }
  // dead trees on the near ridge
  const tree = (x, y, len, ang, dep) => { if (dep <= 0 || len < 2) return; const ex = x + Math.sin(ang) * len, ey = y - Math.cos(ang) * len; s.line(x, y, ex, ey, near); tree(ex, ey, len * 0.68, ang - 0.5 - r() * 0.4, dep - 1); tree(ex, ey, len * 0.66, ang + 0.5 + r() * 0.4, dep - 1); };
  for (let i = 0; i < 70; i++) { const x = r() * W; tree(x, nearY(x) + 1, 8 + r() * 9, (r() - 0.5) * 0.3, 4); }
  // ruined spires on the far hills
  for (let i = 0; i < 9; i++) {
    const x = Math.round(60 + (i + r() * 0.6) * (W / 9)), w = 6 + ((r() * 6) | 0), top = Math.round(hillY(x)) - 6 - ((r() * 18) | 0);
    s.rect(x, top, w, H - top, far); s.rect(x, top, 1, H - top, farHi);
    for (let k = 0; k < w; k += 3) s.rect(x + k, top - 2, 2, 2, far);
    if (r() < 0.6) s.px(x + 2, top + 8 + ((r() * 6) | 0), L ? '#d8c8a8' : '#e8c060');
    if (r() < 0.4) s.px(x + 3, top + 14, L ? '#b8d8c8' : '#58f0a4');
  }
  // mist along the bottom
  for (let y = H - 8; y < H; y++) for (let x = 0; x < W; x++) if (((y - (H - 8)) / 8) * 16 > B4[(y & 3) * 4 + (x & 3)]) s.px(x, y, fog);
  return s;
}

// ---- dais step side: one course of big blocks, 32x16 px for 1 x 0.5 units, calm so it does not shimmer ----
export function daisSide(L) {
  const p = pal(L), s = surf(32, 16, true), r = rng(L ? 31 : 37);
  s.rect(0, 0, 32, 16, p.seam);
  for (let k = 0; k < 2; k++) {
    const x0 = k * 16 + 1;
    s.rect(x0, 1, 14, 14, p.stone[(r() * 4) | 0]);
    s.rect(x0, 1, 14, 1, p.stoneHi); s.rect(x0, 1, 1, 14, p.stoneHi);
    s.rect(x0, 14, 14, 1, p.stoneSh); s.rect(x0 + 13, 1, 1, 14, p.stoneSh);
    if (r() < 0.6) { const cx = x0 + 3 + ((r() * 7) | 0); s.px(cx, 5, p.stoneSh); s.px(cx + 1, 6, p.stoneSh); s.px(cx + 1, 7, p.stoneSh); }
  }
  return s;
}
