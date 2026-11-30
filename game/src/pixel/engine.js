// Pixel engine: draw sprites from shapes on a grid, shade and outline them, and turn them into
// canvases. Everything except toCanvas is pure (no DOM),
// so assets can be baked in node, in the browser, or exported later (e.g. to voxels).
//
// A baked sprite is { w, h, col }: col[y * w + x] is a CSS hex colour or null (transparent).

export const K = '#140c1c'; // shared outline / ink colour

export const Grid = (w, h) => ({ w, h, m: new Array(w * h).fill(0) });
export const at = (g, x, y) => (x < 0 || y < 0 || x >= g.w || y >= g.h ? 0 : g.m[y * g.w + x]);
// fill(grid, material, test): sets every pixel whose centre passes test(x, y) to the material (a RAMPS key).
export const fill = (g, mat, test) => { for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) if (test(x + 0.5, y + 0.5)) g.m[y * g.w + x] = mat; };

// Shape tests (combine with AND / OR)
export const E = (cx, cy, rx, ry) => (x, y) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
export const R = (x0, y0, x1, y1) => (x, y) => x >= x0 && x < x1 && y >= y0 && y < y1;
export const P = (pts) => (x, y) => { let c = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, yi] = pts[i], [xj, yj] = pts[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
export const AND = (...f) => (x, y) => f.every((t) => t(x, y));
export const OR = (...f) => (x, y) => f.some((t) => t(x, y));

// Material ramps: [highlight, base, mid, shadow, outline]. Pass your own with bake(g, over, { ...RAMPS, lava: [...] }).
export const RAMPS = Object.freeze({
  skin: ['#ffe4c4', '#f4bd8e', '#e4a478', '#c07a52', '#4a2418'],
  hairR: ['#ffa060', '#e2622a', '#ba4a1e', '#863214', '#2a1008'],
  inkhair: ['#7c70a0', '#463e5e', '#352e4a', '#241f36', '#0c0a14'],
  leather: ['#b28050', '#86583a', '#68432a', '#4a2e1c', '#1e120c'],
  cream: ['#fffaf0', '#efe2c4', '#d8c69e', '#b09c74', '#3a2c1c'],
  brass: ['#fff2a8', '#e8b844', '#c48c24', '#8a5a10', '#2e1d06'],
  lens: ['#e8fdff', '#8fe0ee', '#52b6d2', '#2a7c98', '#0f2a3a'],
  silver: ['#ffffff', '#e2e6f0', '#bcc2d4', '#8a92aa', '#2a2c38'],
  robe: ['#9aa8ff', '#5462d2', '#3e48a6', '#2a3078', '#0c1030'],
  hat: ['#c0a8ff', '#8664e2', '#6648b6', '#442f86', '#160f33'],
  gold: ['#fff6b8', '#f2c94c', '#d09c2a', '#9a6a14', '#2e1d06'],
  glass: ['#ffffff', '#e8f8ff', '#cceaf8', '#a4cae2', '#2a3a4a'],
  blond: ['#fff6c8', '#f2d27a', '#d6ae4c', '#a87e26', '#3a2a08'],
  cap: ['#aaeeaa', '#4aaa66', '#36864e', '#246038', '#0b2414'],
  feather: ['#ffc4b4', '#ee5c42', '#c2402e', '#88281c', '#300c08'],
  tunic: ['#acc4ff', '#4469ba', '#345496', '#233a6e', '#0b1428'],
  ghost: ['#ffffff', '#ebe5fa', '#c8bce8', '#9688cc', '#22163c'],
  void: ['#3c2c62', '#180e2e', '#180e2e', '#0c0618', '#000000'],
  ember: ['#ffe4ee', '#ff6a8c', '#ec466e', '#b42454', '#3a0818'],
  stone: ['#e2dee9', '#b0acc0', '#8c87a0', '#64607a', '#1c1a26'],
  moss: ['#c8ee9a', '#7aba54', '#58983c', '#3a6c28', '#10200a'],
  iron: ['#9ea4b4', '#686d7c', '#4e525e', '#35383f', '#0e0f12'],
  dark: ['#3a3248', '#1a1424', '#1a1424', '#100c18', '#000000'],
});

// bake(grid, overrides = [[x, y, colour]], ramps = RAMPS) -> baked. Shades with light from the top-left
// and draws a 1-px outline (the material's ramp[4]) around the silhouette.
export function bake(g, over = [], ramps = RAMPS) {
  const { w, h } = g, col = new Array(w * h).fill(null);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = at(g, x, y);
    if (v) {
      const r = ramps[v];
      if (!r) throw new Error(`bake: unknown material "${v}"`);
      const d = (dx, dy) => at(g, x + dx, y + dy) !== v;
      let c = r[1];
      if (d(0, 1) || d(1, 0)) c = r[3];
      else if (d(0, 2) || d(2, 0) || d(1, 1)) c = r[2];
      else if (d(0, -1) || d(-1, 0)) c = r[0];
      col[y * w + x] = c;
    } else {
      const n = [at(g, x, y - 1), at(g, x - 1, y), at(g, x + 1, y), at(g, x, y + 1)].find(Boolean);
      if (n) col[y * w + x] = ramps[n][4];
    }
  }
  for (const [x, y, c] of over) if (x >= 0 && y >= 0 && x < w && y < h) col[y * w + x] = c;
  return { w, h, col };
}

// strBake(['..ab..', ...], { a: '#f00', b: '#0f0' }) -> baked: one character per pixel, unknown chars transparent.
export function strBake(rows, pal) {
  const h = rows.length, w = Math.max(...rows.map((r) => r.length)), col = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) col.push(pal[rows[y][x]] || null);
  return { w, h, col };
}

export const blank = (w, h) => ({ w, h, col: new Array(w * h).fill(null) });
// Recolour: map { '#old': '#new' } or a function colour -> colour.
export const recolor = (b, fn) => ({ w: b.w, h: b.h, col: b.col.map((c) => (c ? (typeof fn === 'function' ? fn(c) : fn[c] || c) : c)) });
// stack(w, h, [{ b, x = 0, y = 0 }, ...]) -> baked: paints layers in order (later on top) at offsets.
export function stack(w, h, layers) {
  const out = blank(w, h);
  for (const { b, x = 0, y = 0 } of layers) {
    if (!b) continue;
    for (let j = 0; j < b.h; j++) for (let i = 0; i < b.w; i++) {
      const c = b.col[j * b.w + i], X = i + x, Y = j + y;
      if (c && X >= 0 && Y >= 0 && X < w && Y < h) out.col[Y * w + X] = c;
    }
  }
  return out;
}

// '#rgb' | '#rrggbb' | '#rrggbbaa' -> [r, g, b, a]
export function rgba(hex) {
  let s = hex.slice(1);
  if (s.length === 3) s = [...s].map((c) => c + c).join('');
  const n = (i) => parseInt(s.slice(i, i + 2), 16);
  return [n(0), n(2), n(4), s.length === 8 ? n(6) : 255];
}

// toCanvas(baked, scale = 1) -> HTMLCanvasElement (or OffscreenCanvas where there is no document).
// Feed it to THREE.CanvasTexture with NearestFilter for crisp pixels.
export function toCanvas(b, scale = 1) {
  const W = b.w * scale, H = b.h * scale;
  const c = typeof document !== 'undefined' ? Object.assign(document.createElement('canvas'), { width: W, height: H }) : new OffscreenCanvas(W, H);
  const ctx = c.getContext('2d'), img = ctx.createImageData(W, H), cache = new Map();
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const hex = b.col[Math.floor(y / scale) * b.w + Math.floor(x / scale)];
    if (!hex) continue;
    let v = cache.get(hex); if (!v) cache.set(hex, (v = rgba(hex)));
    img.data.set(v, (y * W + x) * 4);
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

// svg(baked, cls) -> crisp <svg> string that fills its box, bottom-anchored (HUD icons).
export function svg(b, cls = '') {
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
  return '<svg class="px ' + cls + '" viewBox="0 0 ' + b.w + ' ' + b.h + '" preserveAspectRatio="xMidYMax meet" shape-rendering="crispEdges" aria-hidden="true">' + r + '</svg>';
}
