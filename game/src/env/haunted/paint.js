// Sprite painters for the sky, horizon and effects.
import { strBake } from '../../pixel/engine.js';
import { surf, rng, B4, dith } from './kit.js';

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
// ---- small sprites: flames, wisps, bats ----
const FLAME = [['..y..', '.yoy.', '.yoy.', 'yorOy', '.yOy.'], ['.y...', '.yy..', 'yooy.', 'yorOy', '.yOy.']];
export const flames = (green) => FLAME.map((rows) => strBake(rows, green ? { y: '#3fc484', o: '#82f6b6', r: '#d8ffe8', O: '#ffffff' } : { y: '#c2780c', o: '#f9a31a', r: '#fbd24a', O: '#fff6c0' }));
export const WISP = [['...o...', '..ooo..', '.oyyyo.', '.oyrro.', 'oyyrryo', 'oyyrryo', '.oyyyo.', '..ooo..'], ['...o...', '...oo..', '.oyyyo.', 'oyyrryo', 'oyyrrro', '.oyrryo', '.oyyyo.', '..ooo..']];
export const wisps = () => WISP.map((rows) => strBake(rows, { o: '#2fa060', y: '#5fe89a', r: '#c8ffdc' }));
export function bats(L) {
  const k = L ? '#f0dce8' : '#cfc2ff', m = L ? '#2e2a4a' : '#261c4c';
  const rows = [['....kkk....', '.k.kmmmk.k.', 'kmkmmmmmkmk', 'kmmmmmmmmmk', '.kkmmmmmkk.', '...kmmmk...', '....k.k....'], ['k.........k', 'kk.......kk', 'kmk.kkk.kmk', 'kmmkmmmkmmk', '.kmmmmmmmk.', '..kkmmmkk..', '....k.k....']];
  return rows.map((r) => strBake(r, { k, m }));
}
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
