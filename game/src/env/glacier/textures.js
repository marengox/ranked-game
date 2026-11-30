// Hand-made pixel textures for the glacier, drawn on baked grids (src/pixel/engine.js) and turned into
// nearest-filtered CanvasTextures. Every texture is baked for both colour schemes; setColorScheme swaps them.
import { blank, Grid, fill, E, R, P as PG, OR, bake, toCanvas, stack, rgba } from '../../pixel/engine.js';
import { rng } from './geometry.js';
import { PAL } from './palette.js';

// ---------- small painters (all wrap, so tiles repeat seamlessly) ----------
const put = (b, x, y, c) => { x = Math.floor(x); y = Math.floor(y); b.col[(((y % b.h) + b.h) % b.h) * b.w + (((x % b.w) + b.w) % b.w)] = c; };
const rect = (b, x, y, w, h, c) => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) put(b, x + i, y + j, c); };
const ell = (b, cx, cy, rx, ry, c) => { for (let y = Math.floor(cy - ry); y <= cy + ry; y++) for (let x = Math.floor(cx - rx); x <= cx + rx; x++) if (((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2 <= 1) put(b, x, y, c); };
const line = (b, x0, y0, x1, y1, c) => {
  x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1; let e = dx + dy;
  for (;;) { put(b, x0, y0, c); if (x0 === x1 && y0 === y1) break; const e2 = 2 * e; if (e2 >= dy) { e += dy; x0 += sx; } if (e2 <= dx) { e += dx; y0 += sy; } }
};
const poly = (b, pts, c) => { for (let i = 0; i + 1 < pts.length; i++) line(b, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], c); };

const hashPx = (x, y) => { const n = Math.sin(((x % 32) + 32) * 12.9898 + y * 78.233) * 43758.5453; return n - Math.floor(n); };

const mixHex = (c1, c2, f) => { const p = rgba(c1), q = rgba(c2); return '#' + [0, 1, 2].map((i) => Math.round(p[i] + (q[i] - p[i]) * f).toString(16).padStart(2, '0')).join(''); };
// ---------- snowfield: soft tonal hollows, a few wind ripples and drift dashes, sparse glints (kept quiet) ----------
function ripples(b, P, r, count, area) {
  // sastrugi: wavy low-contrast ridges, a lighter crest over a soft shadow
  const [x0, y0, w, h] = area, crest = mixHex(P.ground[1], P.hi, 0.55), trough = mixHex(P.ground[1], P.sh, 0.4);
  for (let i = 0; i < count; i++) {
    const bx = x0 + r() * w, by = y0 + r() * h, len = 8 + Math.floor(r() * 18), ph = r() * 6.28, amp = 0.8 + r() * 1.4, fr = 0.12 + r() * 0.1;
    for (let j = 0; j < len; j++) { const yy = by + Math.round(Math.sin(j * fr + ph) * amp); put(b, bx + j, yy + 1, trough); put(b, bx + j, yy, crest); }
  }
}
function snowTile(P, seed, size = 128, drifts = 1, shift = 0) {
  const b = blank(size, size), r = rng(seed), k = size / 128, G = (i) => P.ground[Math.min(3, i + shift)];
  rect(b, 0, 0, size, size, G(0));
  for (let i = 0; i < 12 * k * k; i++) ell(b, r() * size, r() * size, 10 + r() * 24, 3 + r() * 7, G(1));
  for (let i = 0; i < 4 * k * k; i++) ell(b, r() * size, r() * size, 6 + r() * 12, 2 + r() * 3, G(2));
  ripples(b, P, r, Math.round(5 * k * k * drifts), [0, 0, size, size]);
  for (let i = 0; i < 12 * k * k * drifts; i++) { const x = r() * size, y = r() * size, len = 4 + Math.floor(r() * 8); rect(b, x, y + 1, len, 1, P.sh); rect(b, x + 1, y, len - 2, 1, P.hi); }
  for (let i = 0; i < 5 * k * k; i++) put(b, r() * size, r() * size, P.glint);
  return b;
}

// ---------- the ice-floe plate the diorama stands on: packed snow, a rune ring, a footprint path, ripples (256 px) ----------
// Cap UVs: canvas x runs along world +z, canvas y along world -x, 17.3 px per unit from the centre.
function plateTop(P, seed) {
  const S = 256, c = S / 2, b = snowTile(P, seed, S, 0.35), r = rng(seed + 1), ice = P.ice, U = 17.3;
  const cx = (z) => c + z * U, cy = (x) => c - x * U;
  ripples(b, P, r, 8, [93, 189, 104, 51]);   // beside the podiums, where the camera sees the snow
  ripples(b, P, r, 8, [93, 16, 104, 51]);
  ripples(b, P, r, 3, [150, 80, 80, 100]);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const d = Math.hypot(x + 0.5 - c, y + 0.5 - c);
    if (d >= 117 && d < 128) put(b, x, y, d < 119 ? ice[2] : d < 121 ? ice[1] : d < 124 ? ice[0] : ice[1]);
    if (d >= 98 && d < 99.5) put(b, x, y, P.sh);
    if (d >= 99.5 && d < 101) put(b, x, y, P.hi);
  }
  for (let i = 0; i < 8; i++) { // diamond glyphs between the rings
    const a = i * Math.PI / 4 + Math.PI / 8, gx = c + Math.cos(a) * 108, gy = c + Math.sin(a) * 108;
    for (let j = -3; j <= 3; j++) for (let k = -3; k <= 3; k++) if (Math.abs(j) + Math.abs(k) <= 3) put(b, gx + j, gy + k, Math.abs(j) + Math.abs(k) <= 1 ? ice[0] : ice[2]);
  }
  for (let i = 0; i < 6; i++) { // hairline cracks
    const a = r() * 6.28; let x = c + Math.cos(a) * (60 + r() * 40), y = c + Math.sin(a) * (60 + r() * 40);
    const pts = [[x, y]]; for (let j = 0; j < 4; j++) { x += (r() - 0.5) * 14; y += (r() - 0.5) * 14; pts.push([x, y]); }
    poly(b, pts, P.sh);
  }
  // footprints: a path crossing the open snow in front of the podiums (the low camera hides the ground behind them), left and right prints alternating
  const pr = mixHex(P.ground[1], P.trackC, 0.95), way = [[-6.6, 5.4], [-4.4, 4.4], [-2.2, 4.0], [0, 4.15], [2.2, 4.5], [4.2, 4.1], [6.4, 5.0]];
  let acc = 0, step = 0;
  for (let i = 0; i + 1 < way.length; i++) {
    const [x0, z0] = way[i], [x1, z1] = way[i + 1], len = Math.hypot(x1 - x0, z1 - z0), dx = (x1 - x0) / len, dz = (z1 - z0) / len;
    for (let d = acc; d < len; d += 0.62, step++) {
      const side = step % 2 ? 1 : -1, wx = x0 + dx * d - dz * 0.22 * side, wz = z0 + dz * d + dx * 0.22 * side, px = Math.round(cx(wz)), py = Math.round(cy(wx)), soft = mixHex(pr, P.ground[1], 0.45);
      // a boot print pointing along the path (canvas y): broad ball, narrow heel, a lit rim on the far side
      rect(b, px, py, 5, 3, pr); rect(b, px + 1, py - 1, 3, 1, pr); rect(b, px + 1, py + 4, 3, 2, pr); put(b, px, py + 3, soft); put(b, px + 4, py + 3, soft);
      rect(b, px + 5, py, 1, 3, P.hi); rect(b, px + 4, py + 4, 1, 2, P.hi);
    }
    acc = ((acc + Math.ceil((len - acc) / 0.62) * 0.62) - len);
  }
  return b;
}

// ice layers on the plate's edge: a snow lip, then blocks of blue ice
function iceSide(P) {
  const b = blank(32, 16), I = P.ice;
  rect(b, 0, 0, 32, 16, I[1]);
  for (let y = 0; y < 16; y += 8) for (let x = 0; x < 32; x += 16) {
    const ox = (y / 8) % 2 ? 8 : 0;
    rect(b, x + ox, y, 16, 1, I[0]); rect(b, x + ox, y + 1, 1, 7, I[0]); rect(b, x + ox, y + 7, 16, 1, I[2]); rect(b, x + ox + 15, y + 1, 1, 7, I[2]);
    put(b, x + ox + 4, y + 3, I[0]); put(b, x + ox + 5, y + 3, I[0]); put(b, x + ox + 10, y + 5, I[2]);
  }
  rect(b, 0, 0, 32, 3, P.snow[0]);
  for (let x = 0; x < 32; x++) if ((x * 7) % 5 < 2) put(b, x, 3, P.snow[0]); else if ((x * 3) % 4 === 0) put(b, x, 3, P.snow[1]);
  rect(b, 0, 2, 32, 1, P.snow[1]);
  return b;
}

// ---------- podium + dais: dark ice-stone bricks under a bright frost lip ----------
function slateSide(P, w, h, S = P.slate) {
  const b = blank(w, h), cr = rng(w * 7 + h);
  rect(b, 0, 0, w, h, S[2]);
  const courses = []; for (let y = 3; y + 5 <= h; y += 7) courses.push([y, Math.min(y + 7, h)]);
  courses.forEach(([y0, y1], ci) => {
    const off = ci % 2 ? 8 : 0;
    for (let x = -16; x < w; x += 16) {
      const X = x + off;
      rect(b, X, y0, 16, 1, S[2]); rect(b, X, y0, 1, y1 - y0, S[4]);                       // mortar
      rect(b, X + 1, y0 + 1, 15, 1, S[3]); rect(b, X + 1, y0 + 1, 1, y1 - y0 - 2, S[3]);     // lit edge
      rect(b, X + 2, y1 - 1, 14, 1, S[4]);                                                  // shadowed edge
      const q = cr();
      if (q < 0.5) { put(b, X + 4 + Math.floor(q * 14), y0 + 3, S[1]); put(b, X + 5 + Math.floor(q * 14), y0 + 3, S[1]); }
      if (q > 0.55 && q < 0.85) put(b, X + 9 + Math.floor(q * 4), y0 + 4, S[4]);
      if (q > 0.88) { put(b, X + 6, y0 + 2, S[4]); put(b, X + 7, y0 + 3, S[4]); put(b, X + 7, y0 + 4, S[4]); }
    }
  });
  for (let x = 0; x < w; x++) { put(b, x, 0, S[0]); put(b, x, 1, S[1]); put(b, x, 2, x % 3 === 0 ? S[0] : S[1]); if (x % 5 === 1) put(b, x, 3, S[1]); if (x % 10 === 1) put(b, x, 4, S[1]); }
  return b;
}
function slateTop(P, seed) {
  const S = P.slate, b = blank(32, 32), r = rng(seed);
  rect(b, 0, 0, 32, 32, S[6]);
  for (let i = 0; i < 26; i++) put(b, r() * 32, r() * 32, S[3]);
  for (let i = 0; i < 10; i++) put(b, r() * 32, r() * 32, S[1]);
  for (let i = 0; i < 32; i++) { put(b, i, 0, S[1]); put(b, 0, i, S[1]); put(b, i, 31, S[4]); put(b, 31, i, S[4]); put(b, i, 1, S[0]); put(b, 1, i, S[0]); put(b, i, 30, S[3]); put(b, 30, i, S[3]); }
  return b;
}

// engraved 1 / 2 / 3 for the podium fronts (the engine bakes the bevel and the outline)
const DIGITS = {
  1: ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  2: ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####'],
  3: ['.###.', '#...#', '....#', '..##.', '....#', '#...#', '.###.'],
};
function digit(P, n) {
  const I = P.ice, rows = DIGITS[n], W = 9, H = 11, b = blank(W, H), on = (x, y) => x >= 2 && y >= 2 && x < 7 && y < 9 && rows[y - 2][x - 2] === '#';
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (on(x, y)) b.col[y * W + x] = on(x + 1, y) && on(x, y + 1) ? '#ffffff' : I[0];   // bright face, a touch of ice on the shadow side
    else if (on(x - 1, y) || on(x + 1, y) || on(x, y - 1) || on(x, y + 1) || on(x - 1, y - 1) || on(x + 1, y + 1) || on(x + 1, y - 1) || on(x - 1, y + 1)) b.col[y * W + x] = I[4];
  }
  return b;
}

// ---------- rock: strata and hatching ----------
function rockTile(P, seed) {
  const b = blank(32, 32), r = rng(seed), [L, D, Ld, Dd] = P.rock;
  rect(b, 0, 0, 32, 32, L);
  for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) if ((x + 2 * y) % 9 === 0) put(b, x, y, Ld);
  for (let i = 0; i < 10; i++) { const x = r() * 32, y = r() * 32, len = 3 + r() * 7; rect(b, x, y, len, 1, D); rect(b, x + 1, y + 1, len - 2, 1, Dd); }
  for (let i = 0; i < 6; i++) { const x = r() * 32, y = r() * 32; put(b, x, y, P.snow[0]); put(b, x + 1, y, P.snow[1]); }
  return b;
}

// ---------- mountains: u wraps around, v 0 = foot, 1 = peak. A clean snow cap with a hand-set ragged line, then rock with strata ledges ----------
const SNOWLINE = [24, 26, 23, 28, 25, 22, 27, 30, 26, 23, 25, 29, 24, 27, 22, 25];
function mountain(P) {
  const b = blank(64, 64), [L, D, Ld, Dd] = P.rock, [sl, sd] = P.snow;
  rect(b, 0, 0, 64, 64, L);
  for (const y of [35, 44, 53, 61]) for (let x = 0; x < 64; x++) {
    if ((x + y * 5) % 11 < 2) continue;
    put(b, x, y - 1, Ld); put(b, x, y, D);
    if (x % 6 === (y % 5)) put(b, x, y - 1, sd);
  }
  for (const [x, y, len] of [[5, 36, 6], [19, 37, 7], [30, 45, 8], [44, 46, 6], [52, 38, 8], [11, 54, 6], [38, 55, 7], [58, 47, 5]]) for (let j = 0; j < len; j++) put(b, x + (j > 3 ? 1 : 0), y + j, D);
  for (let y = 54; y < 64; y++) for (let x = 0; x < 64; x++) if ((x + y) % 2 === 0 && y > 57) put(b, x, y, Dd); else if (y > 54 && (x * 3 + y) % 7 === 0) put(b, x, y, D);
  for (let x = 0; x < 64; x++) {
    const s = SNOWLINE[x % 16];
    for (let y = 0; y < s; y++) put(b, x, y, sl);
    for (let y = s - 4; y < s; y++) if ((x + y) % 2 === 0) put(b, x, y, sd);
    if (x % 4 === 1) { put(b, x, s, sd); put(b, x, s + 1, sd); if (x % 8 === 1) put(b, x, s + 2, sd); }
    if (x % 8 === 5) put(b, x, s, sl);
  }
  for (const [x, y] of [[6, 5], [20, 9], [33, 4], [47, 11], [58, 7], [12, 15], [40, 17]]) { put(b, x, y, sd); put(b, x + 1, y, sd); put(b, x, y + 1, sd); }
  return b;
}

// ---------- ice wall: the frozen waterfall against the cliff, a hand-set silhouette (the engine adds the bevel + outline), then streaks ----------
function iceWall(P, seed) {
  const g = Grid(64, 72), r = rng(seed), I = P.ice;
  fill(g, 'ice', OR(
    PG([[3, 70], [1, 52], [5, 34], [4, 22], [10, 14], [15, 17], [21, 6], [27, 10], [33, 2], [39, 9], [46, 5], [51, 12], [57, 10], [60, 24], [63, 40], [60, 56], [62, 70]]),
    E(32, 68, 31.5, 5)));
  const b = bake(g, [], { ice: [I[0], I[1], I[2], I[3], I[4]] });
  // streaks over the flat body
  const cols = []; for (let x = 0; x < 64; ) { const w = 2 + Math.floor(r() * 4); cols.push([x, w, r() < 0.5 ? P.fallL : P.fallD]); x += w; }
  for (let y = 0; y < 72; y++) for (let x = 0; x < 64; x++) {
    if (b.col[y * 64 + x] !== I[1]) continue;
    const c = cols.find(([x0, w]) => x >= x0 && x < x0 + w);
    b.col[y * 64 + x] = c[2];
  }
  for (let i = 0; i < 46; i++) { const x = Math.floor(r() * 64), y = 12 + Math.floor(r() * 50); if (b.col[y * 64 + x] && b.col[y * 64 + x] !== I[4]) rect(b, x, y, 1, 3 + Math.floor(r() * 5), '#ffffff'); }
  // snow cap with dripping edge, and a frost heap at the foot
  for (let x = 0; x < 64; x++) {
    let top = -1; for (let y = 0; y < 72; y++) if (b.col[y * 64 + x] && b.col[y * 64 + x] !== I[4]) { top = y; break; }
    if (top < 0) continue;
    const depth = 7 + (x % 5 === 0 ? 3 : 0) + (x % 3 === 0 ? 1 : 0);
    for (let y = top; y < top + depth; y++) if (b.col[y * 64 + x] && b.col[y * 64 + x] !== I[4]) b.col[y * 64 + x] = y >= top + depth - 2 ? P.snow[1] : P.snow[0];
  }
  for (let y = 64; y < 72; y++) for (let x = 0; x < 64; x++) if (b.col[y * 64 + x] && b.col[y * 64 + x] !== I[4]) b.col[y * 64 + x] = y === 64 || (x + y) % 5 === 0 ? P.snow[1] : P.snow[0];
  return b;
}

// ---------- pine: u wraps around 8 facets (16 px each); rows 0-55 foliage (apex at the top), rows 56-71 trunk ----------
function pine(P, seed) {
  const b = blank(128, 72), r = rng(seed);
  for (let y = 0; y < 56; y++) for (let x = 0; x < 128; x++) {
    const f = x % 16, tri = Math.abs(f - 8), snowEdge = 17 + tri * 1.5 + (x % 7 === 0 ? 2 : 0), snow = y < snowEdge;
    const side = f < 6 ? 'L' : f > 10 ? 'D' : 'M';
    let c = snow ? (side === 'D' ? P.pSnowD : P.pSnowL) : side === 'L' ? P.leafL : side === 'D' ? P.leafD : P.leaf;
    if (!snow) {
      const row = (y - snowEdge) | 0;
      if (y > 49) c = P.leafD;                                                  // dark underside
      else if ((x + row * 2) % 6 === 0 && row % 3 === 0) c = side === 'D' ? P.leaf : P.leafD; // needle rows
      else if ((x + row * 2) % 6 === 3 && row % 3 === 1 && side !== 'D') c = P.leafL;
    } else {
      if (y > snowEdge - 3 && (x + y) % 2 === 0) c = P.pSnowD;                     // dithered shadow under the snow lip
      if (y === 0) c = P.pSnowL;
    }
    put(b, x, y, c);
  }
  for (let y = 56; y < 72; y++) for (let x = 0; x < 128; x++) put(b, x, y, x % 16 < 10 ? P.trunk : P.trunkD);
  for (let i = 0; i < 26; i++) { const x = r() * 128, y = 56 + r() * 16; put(b, x, y, P.trunkD); put(b, x, y + 1, P.trunkD); }
  return b;
}

// ---------- crystal: six 8-px facets; rows 0-9 the tip, 10-31 the prism ----------
function crystal(P) {
  const b = blank(48, 32), C = P.crystal, facets = [C.l, C.m, C.m, C.d, C.d, C.m];
  for (let y = 0; y < 32; y++) for (let x = 0; x < 48; x++) {
    const f = Math.floor(x / 8); let c = facets[f];
    if (x % 8 === 0 && f !== 3) c = f === 0 ? C.h : C.l; else if (x % 8 === 7) c = f > 2 ? facets[f] : C.m;
    if (y > 10 && (y * 5 + f * 3) % 13 === 0 && x % 8 > 1) c = f < 3 ? C.l : C.m;
    put(b, x, y, c);
  }
  for (let y = 12; y < 26; y += 1) { put(b, 10, y, C.h); put(b, 3, y + 2, C.h); }
  for (let y = 11; y < 29; y += 3) put(b, 18, y, C.h);
  return b;
}

// ---------- the boss dais: snow top with a cyan rune ring (a glow layer too), stone-brick sides ----------
function daisTop(P, seed) {
  const S = 128, c = S / 2, S_ = P.warm, b = blank(S, S), glow = blank(S, S), I = P.ice, r = rng(seed);
  rect(b, 0, 0, S, S, S_[6]);
  for (let i = 0; i < 90; i++) put(b, r() * S, r() * S, r() < 0.6 ? S_[3] : S_[2]);
  for (let i = 0; i < 40; i++) put(b, r() * S, r() * S, S_[1]);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const d = Math.hypot(x + 0.5 - c, y + 0.5 - c);
    if (d >= 56) put(b, x, y, d < 58 ? S_[1] : d < 61 ? S_[0] : d < 63 ? S_[1] : S_[5]);
    if (d >= 46 && d < 48) { put(b, x, y, I[0]); put(glow, x, y, I[0]); }
    if (d >= 41 && d < 42) { put(b, x, y, I[1]); put(glow, x, y, I[1]); }
  }
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4, gx = c + Math.cos(a) * 52, gy = c + Math.sin(a) * 52;
    for (let j = -3; j <= 3; j++) for (let k = -3; k <= 3; k++) if (Math.abs(j) + Math.abs(k) <= 3) { const hot = Math.abs(j) + Math.abs(k) <= 1; put(b, gx + j, gy + k, hot ? '#ffffff' : I[1]); put(glow, gx + j, gy + k, hot ? '#ffffff' : I[1]); }
  }
  return { b, glow };
}

// ---------- sky: stepped dithered gradient (1024 x 512 over the sphere; the lower bands are squeezed into the horizon) ----------
function skyTex(P) {
  const W = 8, H = 512, b = blank(W, H), hY = H / 2, n = P.sky.length, STEPS = 2; // each palette gap is split in two flat bands
  for (let y = 0; y < H; y++) {
    const e = Math.max(0, (hY - y) / hY), k = (n - 1) * Math.pow(1 - e, 2.2), kq = Math.round(k * STEPS) / STEPS, i = Math.min(n - 2, Math.floor(kq)), f = kq - i;
    const c = f === 0 ? P.sky[i] : mixHex(P.sky[i], P.sky[i + 1], f);
    for (let x = 0; x < W; x++) b.col[y * W + x] = c;
  }
  return b;
}

const A = (r, g, b, a) => '#' + [r, g, b, Math.round(a * 255)].map((v) => v.toString(16).padStart(2, '0')).join('');
// moon (night) / sun (day): halo rings and a hand-drawn disc
function disc(b, cx, cy, rad, c) { ell(b, cx, cy, rad + 0.01, rad + 0.01, c); }
function moon() {
  const b = blank(48, 48), c = 24;
  disc(b, c, c, 19, A(150, 190, 255, 0.06)); disc(b, c, c, 14, A(160, 200, 255, 0.1)); disc(b, c, c, 10, A(180, 215, 255, 0.16));
  disc(b, c, c, 7, '#8ea8d4'); disc(b, c - 1, c - 1, 6, '#e8f2ff');
  for (const [dx, dy] of [[-2, 1], [1, -2], [2, 2], [-3, -2]]) { put(b, c + dx, c + dy, '#bccee8'); put(b, c + dx + 1, c + dy, '#bccee8'); }
  return b;
}
function sun() {
  const b = blank(64, 64), c = 32;
  disc(b, c, c, 30, A(255, 255, 255, 0.08)); disc(b, c, c, 23, A(255, 255, 255, 0.12)); disc(b, c, c, 17, A(255, 255, 255, 0.2)); disc(b, c, c, 12, A(255, 250, 210, 0.5));
  disc(b, c, c, 9, '#fff1a0'); disc(b, c, c, 8, '#fffdf0');
  return b;
}
function glare() { // the plus-shaped flare around the sun
  const b = blank(48, 48), c = 24;
  for (let i = -9; i <= 9; i++) { const a = Math.pow(1 - Math.abs(i) / 11, 1.5), col = A(255, 255, 255, 0.85 * a), col2 = A(255, 255, 255, 0.3 * a); put(b, c + i, c, col); put(b, c, c + i, col); if (Math.abs(i) < 9) { put(b, c + i, c - 1, col2); put(b, c - 1, c + i, col2); } }
  return b;
}
function shadow(P) {
  const b = blank(24, 14), dk = P === PAL.dark;
  ell(b, 12, 7, 11.5, 6.5, dk ? A(6, 20, 70, 0.25) : A(70, 110, 180, 0.3));
  ell(b, 12, 7, 8.5, 4.5, dk ? A(6, 20, 70, 0.34) : A(70, 110, 180, 0.4));
  return b;
}
function cloud(seed) {
  const r = rng(seed), w = 34 + Math.floor(r() * 36), h = 11 + Math.floor(r() * 6), b = blank(w, h), cells = [];
  for (let k = 0; k < 5; k++) cells.push([w * (0.15 + 0.7 * r()), h * (0.35 + 0.25 * r()), h * (0.22 + 0.22 * r())]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!cells.some(([a, bb, rr]) => (x - a) ** 2 / 1.6 + (y - bb) ** 2 <= rr * rr) || y > h - 3) continue;
    put(b, x, y, y >= h - 5 ? '#cfe4fb' : y < 3 ? '#ffffff' : '#f6fbff');
  }
  return b;
}

const toTexture = (THREE, b, { repeat, wrap = true, emissive = false } = {}) => {
  let src = b;
  if (emissive) src = stack(b.w, b.h, [{ b: { w: b.w, h: b.h, col: new Array(b.w * b.h).fill('#000000') } }, { b }]);
  const t = new THREE.CanvasTexture(toCanvas(src));
  t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false;
  if (wrap) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (repeat) t.repeat.set(repeat[0], repeat[1]);
  return t;
};

// One set of textures per scheme: { ground, plateTop, ... } of CanvasTexture
export function bakeTextures(THREE, scheme) {
  const P = PAL[scheme], T = (b, o) => toTexture(THREE, b, o);
  const dais = daisTop(P, 41);
  return {
    ground: T(snowTile(P, 7, 128, 1, 1)),
    shadow: T(shadow(P), { wrap: false }),
    snowSmall: T(snowTile(P, 29, 32, 0.4)),
    plateTop: T(plateTop(P, 13), { wrap: false }),
    iceSide: T(iceSide(P)),
    brick: T(slateSide(P, 32, 16)),
    stone: T(slateSide(P, 32, 26, P.warm)),
    podTop: T(slateTop(P, 21)),
    rock: T(rockTile(P, 5)),
    mountain: T(mountain(P)),
    pine: T(pine(P, 3)),
    crystal: T(crystal(P)),
    icefall: T(iceWall(P, 17), { wrap: false }),
    daisTop: T(dais.b, { wrap: false }),
    daisGlow: T(dais.glow, { wrap: false, emissive: true }),
    digits0: T(digit(P, 1), { wrap: false }), digits1: T(digit(P, 2), { wrap: false }), digits2: T(digit(P, 3), { wrap: false }),
    sky: T(skyTex(P), { wrap: false }),
    moon: T(moon(), { wrap: false }),
    sun: T(sun(), { wrap: false }),
    glare: T(glare(), { wrap: false }),
    clouds: [31, 32, 33, 34, 35].map((s) => T(cloud(s), { wrap: false })),
  };
}
