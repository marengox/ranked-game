// Pixel painting kit for the haunted environment: tiny drawing helpers over a { w, h, col } surface (the same
// shape the pixel engine bakes to), a seeded random generator and ordered dithering. Pure: no DOM, no three.js.
import { strBake } from '../../pixel/engine.js';

export const rng = (seed) => { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };

// 4x4 Bayer matrix, 0..15
export const B4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
// dith(ramp, t, x, y): pick from a colour ramp by t in 0..1, dithering between neighbouring entries.
export const dith = (ramp, t, x, y) => {
  const f = Math.min(Math.max(t, 0), 0.9999) * (ramp.length - 1), i = Math.floor(f);
  return (f - i) * 16 > B4[(y & 3) * 4 + (x & 3)] ? ramp[i + 1] : ramp[i];
};

export function surf(w, h, wrap = false) {
  const s = { w, h, col: new Array(w * h).fill(null), wrap };
  s.px = (x, y, c) => {
    x = Math.floor(x); y = Math.floor(y);
    if (wrap) { x = ((x % w) + w) % w; y = ((y % h) + h) % h; } else if (x < 0 || y < 0 || x >= w || y >= h) return;
    s.col[y * w + x] = c;
  };
  s.get = (x, y) => { x = Math.floor(x); y = Math.floor(y); if (wrap) { x = ((x % w) + w) % w; y = ((y % h) + h) % h; } else if (x < 0 || y < 0 || x >= w || y >= h) return null; return s.col[y * w + x]; };
  s.rect = (x, y, rw, rh, c) => { for (let j = Math.round(y); j < Math.round(y + rh); j++) for (let i = Math.round(x); i < Math.round(x + rw); i++) s.px(i, j, c); };
  s.line = (x0, y0, x1, y1, c) => {
    x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1; let e = dx + dy;
    for (;;) { s.px(x0, y0, c); if (x0 === x1 && y0 === y1) break; const e2 = 2 * e; if (e2 >= dy) { e += dy; x0 += sx; } if (e2 <= dx) { e += dx; y0 += sy; } }
  };
  // fill every pixel whose centre passes test(x, y) with a colour or colour(x, y)
  s.paint = (test, c, x0 = 0, y0 = 0, x1 = w, y1 = h) => {
    for (let y = Math.max(0, y0); y < Math.min(h, y1); y++) for (let x = Math.max(0, x0); x < Math.min(w, x1); x++) if (test(x + 0.5, y + 0.5)) s.col[y * w + x] = typeof c === 'function' ? c(x, y) : c;
  };
  s.ell = (cx, cy, rx, ry, c) => s.paint((x, y) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1, c, Math.floor(cx - rx), Math.floor(cy - ry), Math.ceil(cx + rx) + 1, Math.ceil(cy + ry) + 1);
  s.blit = (b, ox, oy) => { for (let j = 0; j < b.h; j++) for (let i = 0; i < b.w; i++) { const c = b.col[j * b.w + i]; if (c) s.px(ox + i, oy + j, c); } };
  return s;
}

// 5x7 numerals for the podium plates
export const DIGITS = {
  1: ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  2: ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####'],
  3: ['.###.', '#...#', '....#', '..##.', '....#', '#...#', '.###.'],
};
export const glyph = (rows, c) => strBake(rows, { '#': c });
export const scaleUp = (b, k) => { const col = []; for (let y = 0; y < b.h * k; y++) for (let x = 0; x < b.w * k; x++) col.push(b.col[Math.floor(y / k) * b.w + Math.floor(x / k)]); return { w: b.w * k, h: b.h * k, col }; };
