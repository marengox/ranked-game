// Pixel painters for the haunted sky and weather: the dithered gradient the dome is redrawn with whenever the sky
// changes, the sun, a tileable cloud noise, lightning bolts, puddle glints and the snow patches. Pure (no DOM, no three.js).
import { surf, rng, B4 } from './kit.js';

// ---- the dome gradient: 8 x 512 px (rows stored bottom-up, as a DataTexture wants), zenith at the top, the horizon at row 256, ordered-dithered between ramp colours ----
export const SKY_W = 8, SKY_H = 512;
export function paintSkyGradient(data, ramp, below) {
  const HZ = SKY_H / 2, pick = (cols, t, x, y) => {
    const f = Math.min(Math.max(t, 0), 0.9999) * (cols.length - 1), i = Math.floor(f), a = cols[i], b = cols[i + 1];
    return (f - i) * 16 > B4[(y & 3) * 4 + (x & 3)] ? b : a;
  };
  for (let y = 0; y < SKY_H; y++) for (let x = 0; x < SKY_W; x++) {
    const col = y < HZ ? pick(ramp, 1 - Math.pow(1 - y / HZ, 0.8), x, y) : pick(below, (y - HZ) / HZ, x, y), o = ((SKY_H - 1 - y) * SKY_W + x) * 4;
    data[o] = col[0]; data[o + 1] = col[1]; data[o + 2] = col[2]; data[o + 3] = 255;
  }
}

// ---- the sun: white so the sprite colour tints it; a hard disc with a dithered halo, 128x128 ----
export function sun() {
  const N = 128, c = N / 2, s = surf(N, N), R = 19;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = x + 0.5 - c, dy = y + 0.5 - c, d = Math.hypot(dx, dy);
    if (d <= R) { s.col[y * N + x] = d > R - 3 ? '#fff6e6' : '#ffffff'; continue; }
    if (d < c - 1) { const t = (d - R) / (c - R); if ((1 - t) * 1.25 * 16 - 5 > B4[(y & 3) * 4 + (x & 3)]) s.col[y * N + x] = t < 0.35 ? '#ffffffb0' : t < 0.65 ? '#ffffff70' : '#ffffff38'; }
  }
  return s;
}

// ---- cloud noise: tileable value noise, R = height 0..255, W x H ----
export const CLOUD_W = 256, CLOUD_H = 96;
export function cloudNoise(seed = 7) {
  const out = new Uint8Array(CLOUD_W * CLOUD_H * 4), r = rng(seed), oct = [[8, 3, 0.42], [16, 6, 0.28], [32, 12, 0.17], [64, 24, 0.09], [128, 48, 0.04]];
  const grids = oct.map(([gx, gy]) => Array.from({ length: gx * gy }, () => r()));
  const sm = (t) => t * t * (3 - 2 * t);
  for (let y = 0; y < CLOUD_H; y++) for (let x = 0; x < CLOUD_W; x++) {
    let v = 0;
    oct.forEach(([gx, gy, wt], k) => {
      const u = (x / CLOUD_W) * gx, w = (y / CLOUD_H) * gy, x0 = Math.floor(u), y0 = Math.floor(w), fx = sm(u - x0), fy = sm(w - y0), g = grids[k];
      const at = (i, j) => g[(((j % gy) + gy) % gy) * gx + (((i % gx) + gx) % gx)];
      v += wt * ((at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy);
    });
    const o = (y * CLOUD_W + x) * 4; out[o] = out[o + 1] = out[o + 2] = Math.round(Math.min(1, v) * 255); out[o + 3] = 255;
  }
  return out;
}

// ---- lightning bolts: a jagged trunk with a few forks, pale with a white core, 40x128 ----
export function bolt(seed) {
  const W = 40, H = 128, s = surf(W, H), r = rng(seed);
  const walk = (x, y, len, drift, depth) => {
    let px = x, py = y;
    for (let i = 0; i < len; i++) {
      const nx = px + drift + (r() - 0.5) * 5, ny = py + 3 + r() * 4;
      s.line(px, py, nx, ny, '#c8b8ff'); s.line(px + 1, py, nx + 1, ny, '#c8b8ff'); s.px(Math.round(px), Math.round(py), '#ffffff'); s.px(Math.round(nx), Math.round(ny), '#ffffff');
      if (depth > 0 && r() < 0.2) walk(nx, ny, Math.floor(len * 0.35), drift + (r() < 0.5 ? -2 : 2), depth - 1);
      px = nx; py = ny; if (py >= H - 2 || px < 2 || px > W - 3) break;
    }
  };
  walk(W / 2 + (r() - 0.5) * 8, 0, 34, 0, 2);
  return s;
}

// ---- puddle: a flat ellipse with a bright reflected streak, 40x16, white alpha so the material tints it ----
export function puddle() {
  const W = 40, H = 16, s = surf(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const q = ((x + 0.5 - W / 2) / (W / 2)) ** 2 + ((y + 0.5 - H / 2) / (H / 2)) ** 2;
    if (q > 1) continue;
    const b = B4[(y & 3) * 4 + (x & 3)] / 16;
    s.col[y * W + x] = q > 0.78 ? '#ffffff30' : q > 0.5 + b * 0.2 ? '#ffffff50' : '#ffffff78';
  }
  for (let x = 12; x < 28; x++) s.px(x, 6 + (x % 7 === 0 ? 1 : 0), '#ffffffe0');
  s.rect(15, 9, 8, 1, '#ffffffc0');
  return s;
}

// ---- snow patch tile: irregular drifts, 64x64, tileable. Alpha is the drift's depth in 8 steps, so an alpha-test
// threshold that falls as snow accumulates grows the patches from their middles out ----
export function snowPatch() {
  const N = 64, s = surf(N, N, true), r = rng(41), blobs = [];
  for (let i = 0; i < 9; i++) { const rad = 5 + r() * 7; blobs.push([r() * N, r() * N, rad * 1.25, rad]); }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let d = 0;
    for (const [bx, by, rx, ry] of blobs) for (const ox of [-N, 0, N]) for (const oy of [-N, 0, N]) { const q = ((x - bx - ox) / rx) ** 2 + ((y - by - oy) / ry) ** 2; if (q < 1) d = Math.max(d, 1 - q); }
    if (d > 0.02) { const a = Math.max(1, Math.round(d * 8) * 32 - 1).toString(16).padStart(2, '0'); s.col[y * N + x] = (d > 0.45 ? '#ffffff' : '#dce2f6') + a; }
  }
  return s;
}
