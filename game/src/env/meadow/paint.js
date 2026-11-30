// Small canvas painter + seeded rng used by the meadow art. Everything is drawn pixel by pixel.
export const rng = (seed) => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
export const hash = (x, y, s = 0) => { let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 2246822519); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
export const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export function canvas(w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  const api = {
    c, g, w, h,
    px(col, x, y, pw = 1, ph = 1) { g.fillStyle = col; g.fillRect(Math.round(x), Math.round(y), pw, ph); return api; },
    // filled ellipse, one span per row
    disc(col, cx, cy, rx, ry = rx) {
      g.fillStyle = col;
      for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
        const k = 1 - ((y + 0.5 - cy) / ry) ** 2; if (k < 0) continue;
        const dx = rx * Math.sqrt(k), x0 = Math.round(cx - dx), x1 = Math.round(cx + dx);
        if (x1 > x0) g.fillRect(x0, y, x1 - x0, 1);
      }
      return api;
    },
    // paint a baked sprite ({w,h,col}) at (ox, oy)
    sprite(b, ox = 0, oy = 0) { for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) { const col = b.col[y * b.w + x]; if (col) { g.fillStyle = col; g.fillRect(ox + x, oy + y, 1, 1); } } return api; },
    // rows of letters mapped through pal, '.' transparent
    str(rows, pal, ox = 0, oy = 0) { rows.forEach((r, y) => [...r].forEach((ch, x) => { const col = pal[ch]; if (col) { g.fillStyle = col; g.fillRect(ox + x, oy + y, 1, 1); } })); return api; },
  };
  return api;
}
