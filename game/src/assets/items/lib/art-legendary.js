// Helpers for the legendary icons: bezier points, the lit rim of a shape, a colour mix and a faceted heart. Pure; icon pixels only.

// Points of a cubic bezier: [{ x, y, t }].
export function bez3(p0, p1, p2, p3, n = 60) {
  const out = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
    out.push({ x: a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0], y: a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1], t });
  }
  return out;
}

// Pixels of `shape` (as [col, row]) that sit on its rim facing the point `toward`: the pixel is inside, but stepping
// `depth` px toward that point leaves the shape. Used to light one edge of a blade or a crystal.
export function rim(shape, toward, depth = 1.3, w = 48, h = 64) {
  const out = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const cx = x + 0.5, cy = y + 0.5;
    if (!shape(cx, cy)) continue;
    const dx = toward[0] - cx, dy = toward[1] - cy, d = Math.hypot(dx, dy) || 1;
    if (!shape(cx + (dx / d) * depth, cy + (dy / d) * depth)) out.push([x, y]);
  }
  return out;
}

// Mix two '#rrggbb' colours: t = 0 gives a, t = 1 gives b.
export function mix(a, b, t) {
  const p = (h, i) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
  const c = (i) => Math.round(p(a, i) + (p(b, i) - p(a, i)) * t).toString(16).padStart(2, '0');
  return '#' + c(0) + c(1) + c(2);
}

// A heart: two round lobes and a point. cx, cy = the centre of the lobes' line, w = width (13 gives a 13 x 12 heart).
// Returns { all, left, right, lowL, lowR }: the whole shape and four facets split on the vertical axis and the lobe line.
export function heart(cx, cy, w = 13) {
  const k = w / 13, r = 3.55 * k, lx = cx - 3.25 * k, rx = cx + 3.25 * k, ly = cy - 1.3 * k;
  const lobeL = (x, y) => ((x - lx) / r) ** 2 + ((y - ly) / (r * 0.95)) ** 2 <= 1;
  const lobeR = (x, y) => ((x - rx) / r) ** 2 + ((y - ly) / (r * 0.95)) ** 2 <= 1;
  const tri = (x, y) => {
    const t = (y - (cy - 0.2 * k)) / (7 * k);
    return t >= 0 && t <= 1 && Math.abs(x - cx) <= 6.75 * k * (1 - t);
  };
  const all = (x, y) => lobeL(x, y) || lobeR(x, y) || tri(x, y);
  const split = cy - 0.6 * k;
  return {
    all,
    left: (x, y) => all(x, y) && x < cx && y < split,
    right: (x, y) => all(x, y) && x >= cx && y < split,
    lowL: (x, y) => all(x, y) && x < cx && y >= split,
    lowR: (x, y) => all(x, y) && x >= cx && y >= split,
  };
}
