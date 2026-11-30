// Hand-drawn pixel art for the meadow, baked to canvases (one kit per colour scheme). Painted with the pixel engine
// (shapes -> shaded + outlined) where a form needs shading, and pixel by pixel for tiles. Nothing here touches three.js.
import { Grid, fill, E, R, P as POLY, bake, rgba } from '../../pixel/engine.js';
import { canvas, rng, hash, smooth } from './paint.js';
import { MAP, PPU, DAIS, POND, ISLET, PATH, TRAIL, PODIUMS, distToPoly, stageDist } from './layout.js';

const kits = new Map();
export const bakeKit = (scheme, S) => { if (!kits.has(scheme)) kits.set(scheme, build(scheme, S)); return kits.get(scheme); };
export const disposeKits = () => kits.clear();

// ---- shared helpers ----
// Tileable cluster texture: blobs of one ramp, each its own material so the engine shades and outlines every cluster.
function blobTile(size, blobs, ramp, bg) {
  const g = Grid(size, size), ramps = {};
  blobs.forEach(([cx, cy, rx, ry], i) => { ramps['b' + i] = ramp; for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) fill(g, 'b' + i, E(cx + dx, cy + dy, rx, ry)); });
  const c = canvas(size, size); c.px(bg, 0, 0, size, size); c.sprite(bake(g, [], ramps)); return c.c;
}
const stoneBricks = (Pl, w, h, bw, bh, seed = 1, ramp = Pl.stone) => { // running-bond bricks with a little moss
  const c = canvas(w, h), s = ramp, m = Pl.moss;
  c.px(s[2], 0, 0, w, h);
  for (let row = 0; row * bh < h; row++) for (let col = -1; col * bw < w + bw; col++) {
    const x = col * bw + (row % 2) * (bw >> 1), y = row * bh, v = hash(col, row, seed);
    const base = v < 0.25 ? s[0] : v < 0.7 ? s[1] : s[2];
    c.px(base, x + 1, y + 1, bw - 2, bh - 2);
    c.px(s[0], x + 1, y + 1, bw - 2, 1); c.px(s[3], x + 1, y + bh - 2, bw - 2, 1); c.px(s[3], x + bw - 2, y + 1, 1, bh - 2);
    if (v > 0.8) c.px(m[1], x + 2, y + 1, 3, 1).px(m[2], x + 2, y + 2, 2, 1);
  }
  for (let row = 0; row * bh < h; row++) c.px(s[3], 0, row * bh, w, 1);
  return c.c;
};
const planks = (Pl, w, h, ph) => {
  const c = canvas(w, h), wd = Pl.wood;
  for (let y = 0, i = 0; y < h; y += ph, i++) {
    c.px(wd[i % 2 ? 1 : 0], 0, y, w, ph - 1).px(wd[0], 0, y, w, 1).px(wd[3], 0, y + ph - 1, w, 1);
    for (let k = 0; k < 2; k++) c.px(wd[2], Math.floor(hash(i, k, 7) * (w - 5)), y + 1 + (ph > 4 ? 1 : 0), 3, 1);
  }
  return c.c;
};

// ---- ground ----
const col32 = (hex) => { const [r, g, b, a] = rgba(hex); return ((a << 24) | (b << 16) | (g << 8) | r) >>> 0; };
const TUFT = ['.a.b.', 'ab.bc', 'abbbc', '.abc.'];
function tuft(c, Pl, x, y, k = 0) { c.str(TUFT, { a: Pl.tuft[0], b: Pl.tuft[1], c: Pl.tuft[2] }, x - 2, y - 3); if (k) c.px(Pl.tuft[2], x - 3, y - 2); }
function flower(c, Pl, x, y, kind) { const p = Pl.flower[kind % 5], mid = kind % 5 === 1 ? Pl.flower[3] : Pl.flower[1]; c.px(p, x, y - 1).px(p, x - 1, y).px(p, x + 1, y).px(p, x, y + 1).px(mid, x, y); }

function groundField(wx, wz) { return Math.sin(wx * 0.42 + 0.8) * Math.cos(wz * 0.37 - 0.4) * 1.2 + Math.sin(wx * 0.9 + wz * 0.6) * 0.55 + Math.sin(wz * 1.1 - wx * 0.3 + 2) * 0.35; }

function groundMap(Pl, S) {
  const N = MAP * PPU, c = canvas(N, N), img = c.g.createImageData(N, N), px = new Uint32Array(img.data.buffer);
  const gr = Pl.ground.map(col32), pt = Pl.path.map(col32), half = MAP / 2;
  const mask = new Uint8Array(N * N);
  const stamp = (poly, kind) => {
    for (let i = 0; i < poly.length - 1; i++) {
      const [ax, az, aw] = poly[i], [bx, bz, bw] = poly[i + 1], len = Math.hypot(bx - ax, bz - az) * PPU;
      for (let s = 0; s <= len; s++) {
        const t = s / len, x = (ax + (bx - ax) * t + half) * PPU, y = (az + (bz - az) * t + half) * PPU;
        const r = ((aw + (bw - aw) * t) * PPU) + Math.sin((i * 31 + s) * 0.07) * 1.6;
        for (let yy = Math.floor(y - r); yy <= y + r; yy++) for (let xx = Math.floor(x - r); xx <= x + r; xx++) {
          if (xx < 0 || yy < 0 || xx >= N || yy >= N) continue;
          if ((xx + 0.5 - x) ** 2 + (yy + 0.5 - y) ** 2 <= r * r && mask[yy * N + xx] !== 1) mask[yy * N + xx] = kind;
        }
      }
    }
  };
  stamp(TRAIL, 2); stamp(PATH, 1);
  const m = (x, y) => (x < 0 || y < 0 || x >= N || y >= N ? 0 : mask[y * N + x]);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const wx = x / PPU - half, wz = y / PPU - half, v = mask[y * N + x];
    if (v) {
      const up = m(x, y - 1), dn = m(x, y + 1), lf = m(x - 1, y), rt = m(x + 1, y);
      let k;
      if (v === 1) {
        const row = Math.floor(y / 6), xo = x + (row % 2) * 5, cell = Math.floor(xo / 10), hv = hash(cell, row, 3);
        if (!up) k = pt[0]; else if (!dn || !rt) k = pt[3];
        else if (y % 6 === 5 || xo % 10 === 9) k = pt[2];
        else if (y % 6 === 0) k = hv < 0.5 ? pt[0] : pt[1];
        else k = hv < 0.22 ? pt[0] : hv > 0.9 ? pt[2] : pt[1];
      } else {
        const hv = hash(x, y, 5);
        if (!up) k = pt[1]; else if (!dn || !rt || !lf) k = pt[2]; else k = hv < 0.06 ? pt[2] : hv > 0.96 ? pt[0] : pt[1];
      }
      px[y * N + x] = k; continue;
    }
    // grass: big mown patches (a smooth field cut into tones, dithered on the borders), faded out toward the map edge
    const edge = Math.min(wx + half, half - wx, wz + half, half - wz), w = smooth(0.5, 4, edge);
    const f = groundField(wx, wz) * w, d = (x + y) & 1;
    let i = 2;
    if (f > 1.35) i = 0; else if (f > 1.3) i = d ? 0 : 1; else if (f > 0.8) i = 1; else if (f > 0.75) i = d ? 1 : 2;
    else if (f < -1.35) i = 4; else if (f < -1.3) i = d ? 4 : 3; else if (f < -0.8) i = 3; else if (f < -0.75) i = d ? 3 : 2;
    px[y * N + x] = gr[i];
  }
  c.g.putImageData(img, 0, 0);
  const T = (wx, wz) => [Math.round((wx + half) * PPU), Math.round((wz + half) * PPU)];
  // muddy shore under the pond
  { const [cx, cy] = T(POND.x, POND.z), R0 = POND.r * PPU; c.disc(Pl.pad.ol, cx, cy, R0 + 12).disc(Pl.pad.d2, cx, cy, R0 + 10).disc(Pl.pad.d1, cx, cy, R0 + 6); }
  // flat shadows (down-right of each tree, lamp and the cottage)
  const sh = Pl.shadow || 'rgba(20,40,20,0.26)';
  const shade = (wx, wz, rx, rz) => { const [cx, cy] = T(wx + 0.25 * rx, wz + 0.2 * rz); c.disc(sh, cx, cy, rx * PPU, rz * PPU * 0.7); };
  for (const t of S.oaks) if (Math.abs(t.x) < half && Math.abs(t.z) < half) shade(t.x, t.z, 1.15 * t.s, 1.0 * t.s);
  for (const t of S.pines) if (Math.abs(t.x) < half && Math.abs(t.z) < half) shade(t.x, t.z, 0.8 * t.s, 0.8 * t.s);
  for (const b of S.bushes) shade(b.x, b.z, 0.8 * b.s, 0.7 * b.s);
  for (const r of S.rocks) shade(r.x, r.z, 0.5 * r.s, 0.4 * r.s);
  shade(-7.4, -7.2, 1.6, 1.3);
  shade(DAIS.x, DAIS.z + 0.1, DAIS.rx + 0.2, DAIS.rz + 0.15); // the boss's pedestal (each plinth carries its own shadow: it moves)
  // painted tufts and flower clusters (only on bare grass)
  const free = (x, y, r = 3) => { for (let dy = -r; dy <= r; dy += 3) for (let dx = -r; dx <= r; dx += 3) if (m(x + dx, y + dy)) return false; return true; };
  const rg = rng(99), inPond = (x, y) => Math.hypot(x - T(POND.x, POND.z)[0], y - T(POND.x, POND.z)[1]) < POND.r * PPU + 16;
  const onDais = (x, y) => stageDist(x / PPU - half, y / PPU - half) < 0.1;
  for (let i = 0; i < 520; i++) { const x = Math.floor(rg() * (N - 8)) + 4, y = Math.floor(rg() * (N - 8)) + 4, k = rg() < 0.3; if (free(x, y) && !inPond(x, y) && !onDais(x, y)) tuft(c, Pl, x, y, k); }
  for (let i = 0; i < 70; i++) {
    const cx = rg() * (N - 40) + 20, cy = rg() * (N - 40) + 20, kind = Math.floor(rg() * 5), n = 3 + Math.floor(rg() * 3);
    for (let k = 0; k < n; k++) { const x = Math.round(cx + (rg() - 0.5) * 26), y = Math.round(cy + (rg() - 0.5) * 18); if (free(x, y, 2) && !inPond(x, y) && !onDais(x, y)) flower(c, Pl, x, y, rg() < 0.7 ? kind : Math.floor(rg() * 5)); }
  }
  return c.c;
}

// outside the painted map: a plain tile (the grass tone with a few tufts) that repeats
function groundTile(Pl) {
  const c = canvas(64, 64); c.px(Pl.ground[2], 0, 0, 64, 64);
  for (const [x, y] of [[10, 12], [40, 8], [24, 38], [52, 50], [8, 56], [58, 28]]) tuft(c, Pl, x, y);
  c.px(Pl.ground[1], 28, 20, 3, 1).px(Pl.ground[3], 6, 40, 3, 1).px(Pl.ground[1], 44, 58, 3, 1).px(Pl.ground[3], 34, 4, 3, 1);
  return c.c;
}

// ---- pads (the boss's pedestal and the islet) ----
function padTop(Pl, wpx, hpx, seed, opts = {}) {
  const p = Pl.pad, c = canvas(wpx, hpx), r = rng(seed);
  c.px(p.g3, 0, 0, wpx, hpx);
  c.disc(p.g3, wpx / 2, hpx / 2, wpx / 2, hpx / 2).disc(p.g2, wpx / 2, hpx / 2, wpx / 2 - 2, hpx / 2 - 2).disc(p.g1, wpx / 2, hpx / 2 + 0.5, wpx / 2 - 5, hpx / 2 - 5);
  // light rim on the upper-left of the inner ring
  for (let a = Math.PI * 0.95; a < Math.PI * 1.75; a += 0.01) c.px(p.g0, wpx / 2 + Math.cos(a) * (wpx / 2 - 5), hpx / 2 + 0.5 + Math.sin(a) * (hpx / 2 - 5));
  const inside = (x, y) => (((x - wpx / 2) / (wpx / 2 - 9)) ** 2 + ((y - hpx / 2) / (hpx / 2 - 9)) ** 2) < 1;
  for (let i = 0; i < wpx * hpx / 150; i++) { const x = Math.floor(r() * wpx), y = Math.floor(r() * hpx); if (inside(x, y)) { c.px(p.g2, x, y, 2, 1); if (r() < 0.5) c.px(p.g0, x + 1, y - 1); } }
  for (let i = 0; i < wpx * hpx / 900; i++) { const x = Math.floor(r() * wpx), y = Math.floor(r() * hpx); if (inside(x, y)) tuft(c, Pl, x, y); }
  for (let i = 0; i < wpx * hpx / 1500; i++) { const x = Math.floor(r() * wpx), y = Math.floor(r() * hpx); if (inside(x, y)) flower(c, Pl, x, y, i); }
  if (opts.path) { // the cobbled route continues over the pad
    const pt = Pl.path;
    for (let y = 4; y < hpx - 4; y++) for (let x = 4; x < wpx - 4; x++) {
      const wx = (x + 0.5) / 32 - wpx / 64 + opts.path.x, wz = (y + 0.5) / 32 - hpx / 64 + opts.path.z, hw = 0.78 + Math.sin(y * 0.09) * 0.03;
      if (distToPoly(PATH, wx, wz) > hw || !inside(x, y)) continue;
      const row = Math.floor(y / 6), xo = x + (row % 2) * 5, hv = hash(Math.floor(xo / 10), row, 3);
      const edgeUp = distToPoly(PATH, wx, wz - 0.05) > hw, edgeDn = distToPoly(PATH, wx, wz + 0.04) > hw || distToPoly(PATH, wx + 0.04, wz) > hw;
      c.px(edgeUp ? pt[0] : edgeDn ? pt[3] : (y % 6 === 5 || xo % 10 === 9) ? pt[2] : y % 6 === 0 ? (hv < 0.5 ? pt[0] : pt[1]) : hv < 0.22 ? pt[0] : pt[1], x, y);
    }
  }
  return c.c;
}
function padSide(Pl, hpx, kind) {
  const p = Pl.pad, w = 64, c = canvas(w, hpx);
  if (kind === 'stone') {
    const b = stoneBricks(Pl, w, hpx, 16, 8, 3); c.g.drawImage(b, 0, 0);
    for (let x = 0; x < w; x++) { c.px(Pl.moss[1], x, 0, 1, 2 + (hash(x >> 1, 1, 2) < 0.4 ? 2 : 0)); c.px(Pl.moss[0], x, 0); }
    return c.c;
  }
  c.px(p.d1, 0, 0, w, hpx);
  for (let y = 0; y < hpx; y++) for (let x = 0; x < w; x++) { const v = hash(x, y, 4); if (y > hpx * 0.55 && v < 0.5) c.px(p.d2, x, y); if (v > 0.93) c.px(p.d0, x, y); else if (v < 0.04) c.px(p.d3, x, y); }
  c.px(p.d3, 0, hpx - 2, w, 2).px(p.d2, 0, hpx - 3, w, 1);
  for (let x = 0; x < w; x++) { const d = 3 + (hash(x >> 1, 0, 6) < 0.45 ? 2 : 0) + (hash(x >> 2, 0, 9) < 0.2 ? 1 : 0); c.px(p.g2, x, 0, 1, d).px(p.g3, x, d - 1).px(p.g1, x, 0); }
  return c.c;
}

// ---- plinths (the heroes' rank plinths, ground to top) ----
const DIGITS = { 1: ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.'], 2: ['.###.', '#...#', '....#', '..##.', '.#...', '#....', '#####'], 3: ['.###.', '#...#', '....#', '..##.', '....#', '#...#', '.###.'] };
const MEDAL = [['#fff6b8', '#f2c94c', '#d09c2a', '#9a6a14', '#2e1d06'], ['#ffffff', '#cfdcf8', '#9fb2e0', '#5f76ac', '#0c1630'], ['#ffd2a0', '#f0903c', '#c8601c', '#823a0c', '#2a1004']];
function podiumFront(Pl, i) {
  const pd = PODIUMS[i], w = Math.round(pd.w * 32), h = Math.round(pd.h * 32), c = canvas(w, h), m = MEDAL[i], s = i === 0 ? 3 : 2;
  c.g.drawImage(stoneBricks(Pl, w, h, 16, 8, 5, Pl.slab), 0, 0);
  const pw = 5 * s + 4, ph = 7 * s + 4, x0 = Math.round((w - pw) / 2), y0 = Math.round((h - ph) / 2);
  c.px(Pl.slab[4], x0 - 2, y0 - 1, pw + 4, ph + 2).px(Pl.slab[3], x0 - 1, y0, pw + 2, ph); // dark recessed panel behind the medal
  c.px(m[4], x0, y0, pw, ph).px(m[1], x0 + 1, y0 + 1, pw - 2, ph - 2).px(m[0], x0 + 1, y0 + 1, pw - 2, 1).px(m[0], x0 + 1, y0 + 1, 1, ph - 2).px(m[3], x0 + 1, y0 + ph - 2, pw - 2, 1).px(m[3], x0 + pw - 2, y0 + 1, 1, ph - 2);
  DIGITS[i + 1].forEach((row, y) => [...row].forEach((ch, x) => { if (ch === '#') c.px(m[4], x0 + 2 + x * s, y0 + 2 + y * s, s, s); }));
  return c.c;
}
function podiumTop(Pl, i) {
  const pd = PODIUMS[i], w = Math.round(pd.w * 32), h = Math.round(pd.d * 32), c = canvas(w, h), s = Pl.slab, m = Pl.moss;
  c.px(s[3], 0, 0, w, h).px(s[0], 1, 1, w - 2, h - 2).px(s[1], 2, 2, w - 4, h - 4).px(s[3], 1, h - 2, w - 2, 1).px(s[3], w - 2, 1, 1, h - 2).px(s[2], 4, 4, w - 8, h - 8).px(s[1], 5, 5, w - 10, h - 10);
  const r = rng(11 + i);
  for (let k = 0; k < 7; k++) c.px(s[2], 7 + Math.floor(r() * (w - 18)), 7 + Math.floor(r() * (h - 14)), 3, 1);
  c.px(m[1], 1, 1, 9, 3).px(m[0], 2, 1, 5, 1).px(m[2], 3, 4, 5, 1).px(m[1], w - 12, 1, 11, 2).px(m[2], w - 9, 3, 6, 1);
  return c.c;
}

// ---- trees, bushes, rocks ----
const leafTile = (Pl) => blobTile(32, [[8, 7, 7, 6], [24, 5, 7, 5], [16, 17, 9, 7], [3, 24, 6, 6], [28, 26, 7, 6], [14, 30, 6, 4], [24, 16, 4, 4]], Pl.leaf, Pl.leaf[4]);
const bushTile = (Pl) => { const c = canvas(32, 32); c.g.drawImage(blobTile(32, [[8, 8, 8, 7], [24, 9, 8, 7], [16, 22, 10, 8], [4, 26, 5, 5], [28, 27, 5, 5]], Pl.leaf, Pl.leaf[4]), 0, 0); [[6, 6, 1], [22, 7, 2], [14, 20, 1], [27, 24, 2], [9, 26, 0], [19, 12, 0]].forEach(([x, y, k]) => c.px(Pl.flower[[0, 2, 3][k]], x, y, 2, 2).px(Pl.flower[1], x, y)); return c.c; };
function pineTile(Pl) {
  const p = Pl.pine, c = canvas(32, 24); c.px(p[1], 0, 0, 32, 24);
  for (let row = 0; row < 4; row++) for (let x = 0; x < 32; x += 8) { const y = row * 6 + 1; c.px(p[0], x + 1, y).px(p[1], x + 2, y).px(p[2], x + 1, y + 1, 5, 1).px(p[3], x, y + 2, 7, 1).px(p[4], x + 2, y + 3, 3, 1); }
  c.px(p[3], 0, 22, 32, 2); for (let x = 0; x < 32; x += 4) c.px(p[4], x, 23, 2, 1);
  return c.c;
}
function barkTile(Pl) { const t = Pl.trunk, c = canvas(16, 32); c.px(t[1], 0, 0, 16, 32); for (let x = 0; x < 16; x += 4) c.px(t[2], x + 1, 0, 1, 32).px(t[0], x, 0, 1, 32).px(t[3], x + 3, 0, 1, 32); for (const [x, y] of [[2, 6], [9, 14], [5, 22], [12, 28]]) c.px(t[4], x, y, 2, 2); return c.c; }
const rockTile = (Pl) => blobTile(32, [[8, 8, 8, 7], [24, 10, 8, 7], [14, 24, 10, 7], [28, 26, 5, 5]], Pl.stone, Pl.stone[4]);
function hillTile(Pl, k) {
  const h = k ? Pl.hill2 : Pl.hill1, c = canvas(64, 32); c.px(h[1], 0, 0, 64, 32);
  c.px(h[0], 0, 0, 64, 1);
  for (let i = 0; i < 14; i++) { const x = Math.floor(hash(i, k, 1) * 60) + 2, y = 5 + Math.floor(hash(i, k, 2) * 22), t = Pl.pine[3]; c.px(h[2], x, y - 5, 1, 1).px(h[2], x - 1, y - 3, 3, 1).px(h[2], x - 2, y - 1, 5, 1).px(h[2], x, y + 1, 1, 2); void t; }
  return c.c;
}
const roofTile = (Pl) => { const r = Pl.roof, c = canvas(32, 16); c.px(r[1], 0, 0, 32, 16); for (let row = 0; row < 4; row++) for (let x = -4; x < 32; x += 8) { const xo = x + (row % 2) * 4, y = row * 4; c.px(r[0], xo + 1, y, 6, 1).px(r[2], xo, y + 2, 8, 1).px(r[3], xo + 1, y + 3, 6, 1).px(r[3], xo + 7, y + 1, 1, 3); } return c.c; };

// ---- cottage ----
function houseFront(Pl, night) {
  const w = Pl.wall, wd = Pl.wood, st = Pl.stone, c = canvas(64, 48);
  c.px(w[1], 0, 0, 64, 48).px(w[2], 0, 40, 64, 1);
  for (let y = 0; y < 40; y += 8) c.px(w[2], 0, y + 7, 64, 1);
  c.g.drawImage(stoneBricks(Pl, 64, 8, 12, 4, 8), 0, 40);
  c.px(wd[2], 0, 0, 4, 40).px(wd[2], 60, 0, 4, 40).px(wd[1], 1, 0, 2, 40).px(wd[1], 61, 0, 2, 40).px(wd[3], 0, 0, 1, 40).px(wd[3], 63, 0, 1, 40);
  c.px(wd[3], 0, 0, 64, 2).px(wd[2], 0, 2, 64, 1);
  // door
  c.px(wd[3], 40, 14, 16, 26).px(wd[1], 41, 15, 14, 25).px(wd[0], 41, 15, 14, 1).px(wd[2], 47, 15, 1, 25).px(wd[2], 41, 26, 14, 1).px(wd[3], 54, 15, 1, 25).px('#f2c94c', 52, 28, 2, 2);
  c.px(st[1], 38, 40, 20, 2).px(st[0], 38, 40, 20, 1);
  // window with lit/blue glass, shutters
  c.px(wd[3], 8, 14, 22, 18).px(Pl.glass[1], 10, 16, 18, 14).px(Pl.glass[0], 10, 16, 18, 2).px(Pl.glass[2], 10, 28, 18, 2).px(wd[2], 18, 16, 2, 14).px(wd[2], 10, 22, 18, 2);
  if (night) { c.px(Pl.glass[0], 11, 17, 6, 4).px(Pl.glass[0], 21, 25, 6, 3); }
  else c.px('#ffffff', 11, 17, 3, 1).px('#ffffff', 21, 25, 2, 1);
  c.px(wd[2], 4, 14, 4, 18).px(wd[2], 30, 14, 4, 18).px(wd[3], 5, 16, 1, 14).px(wd[3], 32, 16, 1, 14);
  c.px(wd[2], 7, 32, 24, 3).px(wd[0], 7, 32, 24, 1);
  for (const x of [10, 14, 18, 22, 26]) c.px(Pl.flower[(x >> 2) % 3 + 2 > 4 ? 2 : (x >> 2) % 3 + 2], x, 31, 2, 2).px(Pl.tuft[1], x, 33, 2, 1);
  return c.c;
}
function houseSide(Pl, night) {
  const w = Pl.wall, wd = Pl.wood, c = canvas(56, 48);
  c.px(w[2], 0, 0, 56, 48).px(w[1], 0, 0, 56, 40);
  for (let y = 7; y < 40; y += 8) c.px(w[3], 0, y, 56, 1);
  c.g.drawImage(stoneBricks(Pl, 56, 8, 12, 4, 9), 0, 40);
  c.px(wd[3], 0, 0, 56, 2).px(wd[2], 0, 0, 3, 40).px(wd[2], 53, 0, 3, 40);
  c.px(wd[3], 18, 14, 20, 17).px(Pl.glass[1], 20, 16, 16, 13).px(Pl.glass[0], 20, 16, 16, 2).px(wd[2], 27, 16, 2, 13).px(wd[2], 20, 21, 16, 2);
  if (night) c.px(Pl.glass[0], 21, 17, 5, 4).px(Pl.glass[0], 30, 24, 5, 4);
  return c.c;
}

// ---- small props ----
const flowerSprite = (Pl, kind) => {
  const c = canvas(9, 13), p = Pl.flower[kind], mid = kind === 1 ? Pl.flower[3] : Pl.flower[1], t = Pl.tuft;
  c.px(t[0], 4, 6, 1, 7).px(t[1], 3, 9, 1, 1).px(t[1], 2, 8).px(t[1], 5, 10, 1, 1).px(t[1], 6, 9);
  c.px(p, 3, 1, 3, 1).px(p, 2, 2, 5, 3).px(p, 3, 5, 3, 1).px(mid, 4, 3);
  c.px(Pl.flower[0], 3, 1).px(kind === 0 ? Pl.stone[1] : Pl.stone[3], 6, 4, 1, 1);
  return c.c;
};
const tuftSprite = (Pl) => { const c = canvas(24, 9), t = Pl.tuft; for (const [x, h, k] of [[3, 6, 0], [6, 8, 1], [9, 5, 2], [12, 7, 1], [15, 9, 2], [18, 6, 0], [21, 5, 1]]) { c.px(t[k], x, 9 - h, 1, h).px(t[(k + 1) % 3], x + 1, 9 - h + 2, 1, h - 2); } return c.c; };
const reedSprite = (Pl) => { const c = canvas(9, 24), t = Pl.tuft; c.px(t[0], 3, 6, 1, 18).px(t[1], 4, 8, 1, 16).px(t[1], 6, 12, 1, 12).px(t[2], 2, 14).px(t[2], 6, 13).px(t[0], 1, 17, 1, 7); c.px(Pl.trunk[3], 3, 1, 2, 6).px(Pl.trunk[1], 3, 2, 1, 4).px(Pl.trunk[4], 3, 0, 2, 1); c.px(t[0], 7, 14, 1, 10); return c.c; };
function lilyPad(Pl, bloom) { const c = canvas(16, 12), l = Pl.lily; c.disc(l[2], 8, 6, 7.5, 5.5).disc(l[1], 8, 5.5, 6.5, 4.5).disc(l[0], 7, 5, 4, 2.5); c.px('#00000000', 8, 6, 0, 0); c.g.clearRect(8, 6, 1, 1); c.g.clearRect(9, 7, 1, 1); c.g.clearRect(8, 7, 1, 1); c.g.clearRect(7, 7, 1, 1); c.g.clearRect(9, 8, 8, 1); if (bloom) { const p = Pl.flower; c.px(p[2], 6, 3, 4, 3).px(p[0], 7, 2, 2, 1).px(p[1], 7, 4, 2, 1); } return c.c; }

function water(Pl, frame, night) {
  const r = POND.r, n = Math.round(r * 2 * PPU), c = canvas(n, n), w = Pl.water, cx = n / 2, R0 = n / 2;
  c.disc(w[4], cx, cx, R0).disc(w[0], cx, cx, R0 - 1).disc(w[1], cx, cx, R0 - 5);
  c.g.save(); c.g.beginPath(); c.g.arc(cx, cx, R0 - 5, 0, 7); c.g.clip();
  for (let y = 4; y < n; y += 5) for (let x = -8; x < n; x += 22) {
    const xo = x + Math.floor(hash(x, y, 1) * 12) + (y % 10 === 4 ? 0 : 7) + frame * 3 * (hash(y, 3, 3) < 0.5 ? 1 : -1);
    c.px(w[2], xo, y, 6 + Math.floor(hash(x, y, 2) * 5), 1);
    if (hash(x, y, 3) < 0.35) c.px(w[0], xo + 2 + frame, y - 1, 3, 1);
  }
  c.px(w[3], 0, 0, 0, 0);
  c.g.restore();
  // deeper tone around the islet
  const ir = ISLET.r * PPU, iy = n / 2 + (ISLET.z - POND.z) * PPU; c.disc(w[2], cx, iy, ir + 10, ir + 8).disc(w[3], cx, iy, ir + 5, ir + 4);
  return c.c;
}

function signBoard(Pl) {
  const w = Pl.wood, c = canvas(28, 12);
  c.px(w[3], 0, 1, 22, 10).px(w[3], 22, 2, 2, 8).px(w[3], 24, 3, 2, 6).px(w[3], 26, 5, 2, 2);
  c.px(w[1], 1, 2, 21, 8).px(w[1], 22, 3, 1, 6).px(w[1], 23, 4, 1, 4).px(w[1], 24, 5, 2, 2);
  c.px(w[0], 1, 2, 22, 1).px(w[2], 1, 9, 21, 1).px(w[2], 5, 5, 8, 1).px(w[2], 15, 6, 4, 1).px(w[3], 2, 3).px(w[3], 2, 8);
  return c.c;
}
// Mix a texture toward the haze colour and flatten it: the distant trees read as lighter, softer and less detailed.
function wash(src, hex, amt) {
  const c = canvas(src.width, src.height); c.g.drawImage(src, 0, 0);
  const img = c.g.getImageData(0, 0, src.width, src.height), d = img.data, [hr, hg, hb] = rgba(hex);
  for (let i = 0; i < d.length; i += 4) { const m = (d[i] + d[i + 1] + d[i + 2]) / 3, k = 0.6; d[i] = (d[i] * k + m * (1 - k)) * (1 - amt) + hr * amt; d[i + 1] = (d[i + 1] * k + m * (1 - k)) * (1 - amt) + hg * amt; d[i + 2] = (d[i + 2] * k + m * (1 - k)) * (1 - amt) + hb * amt; }
  c.g.putImageData(img, 0, 0); return c.c;
}
// ---- sky ----
function skyDome(Pl) {
  const W = 256, H = 128, c = canvas(W, H), n = Pl.sky.length, bh = 64 / n;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (y >= 64) { c.px(Pl.sky[n - 1], x, y); continue; }
    const i = Math.min(n - 1, Math.floor(y / bh)), edge = (i + 1) * bh - y <= 1.5 && i < n - 1;
    c.px(edge && (x + y) % 2 ? Pl.sky[i + 1] : Pl.sky[i], x, y);
  }
  return c.c;
}
const CLOUDS = [[[5, 8, 4], [10, 6, 5], [16, 7, 4], [21, 9, 3], [8, 10, 3], [14, 10, 3], [19, 10, 3]], [[4, 6, 3], [9, 5, 4], [14, 7, 3], [6, 8, 3], [11, 8, 3]], [[6, 9, 4], [12, 6, 6], [19, 8, 5], [25, 10, 4], [10, 11, 4], [17, 11, 4], [23, 12, 3]]];
function cloud(Pl, circles) {
  let W = 0, H = 0; circles.forEach(([x, y, r]) => { W = Math.max(W, x + r + 1); H = Math.max(H, y + r + 1); });
  const m = new Array(W * H).fill(0), c = canvas(W, H), at = (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? 0 : m[y * W + x]);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (circles.some(([cx, cy, r]) => (x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= r * r)) m[y * W + x] = 1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (m[y * W + x]) c.px(!at(x, y - 1) ? Pl.cloud[0] : (!at(x, y + 1) || !at(x, y + 2)) ? Pl.cloud[2] : Pl.cloud[1], x, y);
  return c.c;
}
function sun(night) {
  const c = canvas(48, 48);
  if (!night) {
    for (let y = 0; y < 48; y++) for (let x = 0; x < 48; x++) { const d = Math.hypot(x + 0.5 - 24, y + 0.5 - 24); if (d > 12 && d < 21 && (x + y) % 2 === 0 && d < 12 + 9 * (1 - (d - 12) / 9) * 1.0) c.px('#fff3a0', x, y); }
    c.disc('#f2b82c', 24, 24, 12).disc('#ffd34d', 24, 24, 11).disc('#ffe27a', 23, 23, 8).disc('#fff3a0', 22, 22, 5);
  } else {
    for (let y = 0; y < 48; y++) for (let x = 0; x < 48; x++) { const d = Math.hypot(x + 0.5 - 24, y + 0.5 - 24); if (d > 11 && d < 21 && (x + y) % 2 === 0 && (x >> 1) % 2 === (y >> 1) % 2) c.px('#5fb0b4', x, y); }
    c.disc('#fff6c8', 24, 24, 11);
    c.g.globalCompositeOperation = 'destination-out'; c.disc('#000', 29, 21, 10); c.g.globalCompositeOperation = 'source-over';
    // re-edge the crescent
    c.disc('#00000000', 0, 0, 0);
  }
  return c.c;
}
function glow(size = 48) { const c = canvas(size, size); for (let r = size / 2; r > 1; r -= 3) { c.g.fillStyle = 'rgba(255,255,255,0.07)'; c.disc('rgba(255,255,255,0.07)', size / 2, size / 2, r); } c.disc('rgba(255,255,255,0.35)', size / 2, size / 2, 3).disc('rgba(255,255,255,0.7)', size / 2, size / 2, 1.5); return c.c; }
function atlas(frames, pal, w, h) { const c = canvas(w * frames.length, h); frames.forEach((f, i) => c.str(f, pal, i * w, 0)); return c.c; }

function build(scheme, S) {
  const night = scheme === 'night', Pl = PALs[scheme];
  const k = {};
  k.ground = groundMap(Pl, S); k.groundTile = groundTile(Pl);
  k.daisTop = padTop(Pl, Math.round(DAIS.rx * 2 * 32), Math.round(DAIS.rz * 2 * 32), 5);
  k.daisSide = padSide(Pl, Math.round(DAIS.h * 32), 'stone');
  k.isletTop = padTop(Pl, Math.round(ISLET.r * 64), Math.round(ISLET.r * 64), 8); k.isletSide = padSide(Pl, Math.round(ISLET.h * 32), 'stone');
  k.podiumFront = [0, 1, 2].map((i) => podiumFront(Pl, i)); k.podiumTop = [0, 1, 2].map((i) => podiumTop(Pl, i)); k.podiumSide = stoneBricks(Pl, 64, 32, 16, 8, 2, Pl.slab);
  k.leaf = leafTile(Pl); k.bush = bushTile(Pl); k.pine = pineTile(Pl); k.bark = barkTile(Pl); k.rock = rockTile(Pl);
  k.hill = [hillTile(Pl, 0), hillTile(Pl, 1)]; k.roof = roofTile(Pl); k.houseFront = houseFront(Pl, night); k.houseSide = houseSide(Pl, night);
  k.stone = stoneBricks(Pl, 32, 16, 16, 8, 4); k.planks = planks(Pl, 32, 16, 4);
  k.flowers = [0, 1, 2, 3, 4].map((i) => flowerSprite(Pl, i)); k.tuftSprite = tuftSprite(Pl); k.reed = reedSprite(Pl);
  k.lily = lilyPad(Pl, false); k.bloom = lilyPad(Pl, true); k.water = [water(Pl, 0, night), water(Pl, 1, night)];
  k.sign = signBoard(Pl); { const hz = '#' + PALs[scheme].fog.toString(16).padStart(6, '0'); k.leafFar = wash(k.leaf, hz, Pl.haze); k.pineFar = wash(k.pine, hz, Pl.haze); k.barkFar = wash(k.bark, hz, Pl.haze); }
  k.sky = skyDome(Pl); k.clouds = CLOUDS.map((cl) => cloud(Pl, cl)); k.sun = sun(night); k.glow = glow();
  k.butterfly = atlas([
    ['bb.....bb', 'bwwb.bwwb', 'bwwwkwwwb', '.bwwkwwb.', '..bwkwb..', '...bkb...'],
    ['....k....', '...bwb...', '...bwb...', '...bwb...', '...bwb...', '....k....'],
  ], { b: '#7a6a8a', w: '#f6f2fa', k: '#2a1a20' }, 9, 6);
  k.petal = atlas([['.bw.', 'bww.', 'wwb.', '.b..'], ['.wb.', 'bww.', '.wwb', '..b.'], ['..b.', '.wwb', 'bww.', '.bw.']], { b: '#e8c8d8', w: '#ffffff' }, 4, 4);
  k.firefly = atlas([['...a...', '..aba..', '.abcba.', 'abcccba', '.abcba.', '..aba..', '...a...']], { a: 'rgba(255,255,255,0.3)', b: 'rgba(255,255,255,0.7)', c: '#ffffff' }, 7, 7);
  k.smoke = atlas([['..cc..', '.cwwc.', 'cwwwwc', '.cccc.', '......'], ['.cccc.', 'cwwwwc', 'cwwwwc', '.cccc.', '......'], ['..cc..', '.cwwc.', 'cwwwwc', '.cwwc.', '..cc..']], { c: Pl.cloud[2], w: Pl.cloud[0] }, 6, 5);
  k.glint = atlas([['..w..', '..w..', 'wwwww', '..w..', '..w..']], { w: night ? '#fff3c0' : '#ffffff' }, 5, 5);
  return k;
}
import { PAL as PALs } from './palette.js';
