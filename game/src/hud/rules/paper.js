// The rule book's hand-made textures, drawn once with the pixel engine's colour helpers into small canvases and handed to the CSS as
// data URLs (custom properties on the book's root). No image files. Every tile wraps round, so it repeats without a seam, and every
// one is mostly transparent: the page's or the cover's own colour (the theme and the season) shows through.
//
//   textures()   { fibre, mottle, ring, blot, edge, leather, grain }  CSS url(...) values, built on first use
//
// fibre    paper fibres and specks            mottle  blotchy ageing, in whole pixels         ring / blot  two faint stains
// edge     a nine-slice of darker, dithered, aged page edges                 leather  pebbled cover leather, with a few scuffs

const rng = (seed) => { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); };
const mod = (n, m) => ((n % m) + m) % m;

// A canvas of w x h pixels with a wrapping, alpha-blending pixel setter.
function pad(w, h, wrap = true) {
  const data = new Uint8ClampedArray(w * h * 4);
  const put = (x, y, [r, g, b], a) => {
    x = Math.round(x); y = Math.round(y);
    if (wrap) { x = mod(x, w); y = mod(y, h); } else if (x < 0 || y < 0 || x >= w || y >= h) return;
    const i = (y * w + x) * 4, a0 = data[i + 3] / 255, a1 = a / 255, ao = a1 + a0 * (1 - a1);
    if (ao <= 0) return;
    for (let k = 0; k < 3; k++) data[i + k] = ([r, g, b][k] * a1 + data[i + k] * a0 * (1 - a1)) / ao;
    data[i + 3] = ao * 255;
  };
  const url = () => {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    c.getContext('2d').putImageData(new ImageData(data, w, h), 0, 0);
    return 'url(' + c.toDataURL('image/png') + ')';
  };
  return { w, h, data, put, url };
}

const line = (p, x0, y0, x1, y1, col, a) => {
  const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
  for (let i = 0; i <= n; i++) p.put(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n, col, a);
};

// smooth wrapping value noise on a g x g lattice, 0..1
function noise(rand, size, g) {
  const lat = Array.from({ length: g * g }, rand);
  const f = (t) => t * t * (3 - 2 * t);
  return (x, y) => {
    const u = (x / size) * g, v = (y / size) * g, x0 = Math.floor(u), y0 = Math.floor(v), fx = f(u - x0), fy = f(v - y0);
    const L = (i, j) => lat[mod(j, g) * g + mod(i, g)];
    return (L(x0, y0) * (1 - fx) + L(x0 + 1, y0) * fx) * (1 - fy) + (L(x0, y0 + 1) * (1 - fx) + L(x0 + 1, y0 + 1) * fx) * fy;
  };
}

const fibre = () => {
  const p = pad(64, 64), r = rng(7);
  for (let i = 0; i < 34; i++) {
    const x = r() * 64, y = r() * 64, a = r() * Math.PI, len = 2 + r() * 5, dark = r() < 0.55;
    line(p, x, y, x + Math.cos(a) * len, y + Math.sin(a) * len, dark ? [104, 66, 22] : [255, 250, 228], dark ? 24 + r() * 24 : 30 + r() * 34);
  }
  for (let i = 0; i < 90; i++) p.put(r() * 64, r() * 64, r() < 0.7 ? [92, 58, 18] : [255, 248, 226], 22 + r() * 30);
  return p.url();
};

const mottle = () => {
  const p = pad(48, 48), r = rng(21), n1 = noise(r, 48, 4), n2 = noise(r, 48, 8);
  for (let y = 0; y < 48; y++) for (let x = 0; x < 48; x++) {
    const v = n1(x, y) * 0.65 + n2(x, y) * 0.35;
    if (v > 0.6) p.put(x, y, [158, 104, 34], v > 0.7 ? 26 : 15);
    else if (v < 0.36) p.put(x, y, [255, 246, 214], v < 0.26 ? 34 : 20);
  }
  return p.url();
};

// a coffee ring (a rim and a wash) and a plain blot
const stain = (ring) => {
  const S = 44, p = pad(S, S, false), r = rng(ring ? 5 : 11), c = S / 2, k = [112, 70, 22];
  const phase = r() * 6, wob = (a) => 1 + 0.07 * Math.sin(a * 3 + phase) + 0.05 * Math.sin(a * 5 + phase * 2);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const dx = x - c + 0.5, dy = y - c + 0.5, d = Math.hypot(dx, dy), R = (ring ? 17 : 13) * wob(Math.atan2(dy, dx));
    if (ring) {
      if (d < R - 2.2) p.put(x, y, k, 9);
      else if (d < R) p.put(x, y, k, d > R - 1.3 ? 52 : 28);
    } else if (d < R) p.put(x, y, k, d > R - 3 ? 30 : 17);
    else if (d < R + 1.4 && r() < 0.5) p.put(x, y, k, 18);
  }
  return p.url();
};

// 80 x 80, cut 16 px in from every side: the corners and (repeated) the sides of a border-image
const edge = () => {
  const S = 80, p = pad(S, S, false), r = rng(33);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const d = Math.min(x, y, S - 1 - x, S - 1 - y), dc = Math.hypot(Math.max(0, 16 - x, x - (S - 17)), Math.max(0, 16 - y, y - (S - 17)));
    const g = Math.max(0, 1 - d / 15) + (dc > 0 ? Math.min(0.35, dc / 40) : 0), t = g * (0.5 + r() * 0.9);
    const a = t > 0.78 ? 104 : t > 0.52 ? 70 : t > 0.3 ? 42 : t > 0.14 ? 20 : 0;
    if (a) p.put(x, y, [92, 54, 12], a);
  }
  return p.url();
};

const leather = () => {
  const p = pad(64, 64), r = rng(99), n = noise(r, 64, 4);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
    const v = n(x, y);
    if (v > 0.58) p.put(x, y, [255, 240, 210], 10); else if (v < 0.4) p.put(x, y, [0, 0, 0], 30);
  }
  for (let i = 0; i < 210; i++) {
    const x = r() * 64, y = r() * 64, big = r() < 0.3;
    p.put(x, y, [0, 0, 0], big ? 84 : 56); p.put(x + 1, y, [0, 0, 0], big ? 56 : 0); p.put(x, y + 1, [0, 0, 0], big ? 56 : 0);
    p.put(x - 1, y - 1, [255, 235, 200], big ? 46 : 30);
  }
  for (let i = 0; i < 5; i++) { const x = r() * 64, y = r() * 64, a = r() * Math.PI; line(p, x, y, x + Math.cos(a) * (6 + r() * 8), y + Math.sin(a) * (6 + r() * 8), [255, 235, 200], 26); }
  return p.url();
};

let built = null;
export const textures = () => built ?? (built = { fibre: fibre(), mottle: mottle(), ring: stain(true), blot: stain(false), edge: edge(), leather: leather() });

// the same hash for every page number, so a page keeps its look (offsets of its texture, which stains it has and where)
export function pageLook(n) {
  const r = rng(n * 2654435761 + 12345);
  r(); r();
  const stainKind = r() < 0.4 ? 'ring' : r() < 0.45 ? 'blot' : null;
  return { fx: Math.floor(r() * 64) * 3, fy: Math.floor(r() * 64) * 3, mx: Math.floor(r() * 48) * 8, my: Math.floor(r() * 48) * 8, stain: stainKind, sx: 12 + Math.floor(r() * 66), sy: 55 + Math.floor(r() * 40), flip: r() < 0.5 };
}
