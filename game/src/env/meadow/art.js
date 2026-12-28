// The remaining pixel art is for weather, water and wind-blown ground cover only.
import { canvas, hash } from './paint.js';
import { PPU, POND, ISLET } from './layout.js';
import { PAL as PALs } from './palette.js';

const kits = new Map();
export const bakeKit = (scheme) => { if (!kits.has(scheme)) kits.set(scheme, build(scheme)); return kits.get(scheme); };
export const disposeKits = () => kits.clear();

const tuftSprite = (Pl) => { const c = canvas(24, 9), t = Pl.tuft; for (const [x, h, k] of [[3, 6, 0], [6, 8, 1], [9, 5, 2], [12, 7, 1], [15, 9, 2], [18, 6, 0], [21, 5, 1]]) { c.px(t[k], x, 9 - h, 1, h).px(t[(k + 1) % 3], x + 1, 9 - h + 2, 1, h - 2); } return c.c; };
const reedSprite = (Pl) => { const c = canvas(9, 24), t = Pl.tuft; c.px(t[0], 3, 6, 1, 18).px(t[1], 4, 8, 1, 16).px(t[1], 6, 12, 1, 12).px(t[2], 2, 14).px(t[2], 6, 13).px(t[0], 1, 17, 1, 7); c.px(Pl.trunk[3], 3, 1, 2, 6).px(Pl.trunk[1], 3, 2, 1, 4).px(Pl.trunk[4], 3, 0, 2, 1); c.px(t[0], 7, 14, 1, 10); return c.c; };
function lilyPad(Pl, bloom) { const c = canvas(16, 12), l = Pl.lily; c.disc(l[2], 8, 6, 7.5, 5.5).disc(l[1], 8, 5.5, 6.5, 4.5).disc(l[0], 7, 5, 4, 2.5); c.px('#00000000', 8, 6, 0, 0); c.g.clearRect(8, 6, 1, 1); c.g.clearRect(9, 7, 1, 1); c.g.clearRect(8, 7, 1, 1); c.g.clearRect(7, 7, 1, 1); c.g.clearRect(9, 8, 8, 1); if (bloom) { const p = Pl.flower; c.px(p[2], 6, 3, 4, 3).px(p[0], 7, 2, 2, 1).px(p[1], 7, 4, 2, 1); } return c.c; }

function water(Pl, frame) {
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

function build(scheme) {
  const night = scheme === 'night', Pl = PALs[scheme];
  const k = {};
  k.tuftSprite = tuftSprite(Pl); k.reed = reedSprite(Pl);
  k.lily = lilyPad(Pl, false); k.bloom = lilyPad(Pl, true); k.water = [water(Pl, 0), water(Pl, 1)];
  k.clouds = CLOUDS.map((cl) => cloud(Pl, cl)); k.sun = sun(night); k.glow = glow();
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
