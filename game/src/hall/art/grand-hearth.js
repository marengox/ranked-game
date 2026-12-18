// Grand hearth (hall, floor 3x1, 128 tall, against a wall, facing +Z): a great stone fireplace. A flagstone hearth, a
// wide arched firebox framed by wedge voussoirs and a chalk keystone between two ashlar jambs with carved capitals, a
// carved oak mantel with an egg-and-dart band and two brass candlesticks, and a tall stepped chimney breast carrying a round gold
// swallow plaque on teal enamel. Inside: three big logs on iron firedogs, a bed of embers and three chunky tongues of flame that
// flicker (still under reduced motion); it lights the hall. OWNER: hall-art-fittings.
// Parts: hearth (static), embers (pulse), flame0..flame2 (pivot at their base).
import { sculpt, assemble, flicker, glow, wobble, Cyl, Cap, Ell, PAL, hash, pick, mix, lighten, darken } from '../../home/art/lib/furniture-b.js';
import { emblemMask } from './guild-crest-banner.js';

const STONE = '#c3b9b0', ASH = '#cc9b83', ROCK = '#a77b72', CHALK = '#ffe2bc', SHALE = '#886364';
const STONES = [STONE, mix(STONE, ASH, 0.45), mix(STONE, ROCK, 0.3)], MORTAR = SHALE, SOOT = '#3a2a36', SOOT2 = '#4a3440';
const PLUM = '#442637', DARK = '#582e31', OAK = '#a35434', CIDER = '#c2743b', BISC = '#e69a51', CREAM = '#fff1c7';
const BRASS = '#c77621', GOLD = '#ffb739', SHINE = '#ffec8f', TEAL = '#16757a', TEALD = '#115366';
const IRON = '#3d4768', IRONL = '#5f6a88';
const LOGS = ['#6a4228', '#5e3a22', '#6e4630'];

// ashlar: blocks bw x bh, courses offset by half a block; u runs along the face
function ashlar(u, y, key, bw = 16, bh = 10) {
  const c = Math.floor(y / bh), ry = ((y % bh) + bh) % bh, off = (c % 2) * (bw / 2), bu = (u + off + 320) % bw, bi = Math.floor((u + off + 320) / bw);
  if (ry === bh - 1 || bu === bw - 1) return MORTAR;
  const col = pick(STONES, hash(c, bi, key));
  return col;
}
// a flame on a 2-voxel lattice (the shape and colour bands of the lib's flame(), in chunky steps: a quarter of the faces)
const Q = (f) => (x, y, z) => f(Math.floor(x / 2) * 2 + 1, Math.floor(y / 2) * 2 + 1, Math.floor(z / 2) * 2 + 1);
function chunkyFlame(s, cx, y0, cz, h, w, pal = PAL.flame) {
  const prof = (t) => w * Math.pow(Math.max(0, Math.sin(Math.PI * Math.min(1, Math.pow(Math.max(0, t), 0.55)))), 0.9);
  const score = (x, y, z) => { const t = (y - y0) / h; if (t < 0 || t >= 1) return 9; const r = prof(t), d = Math.hypot(x - cx, z - cz); return d > r ? 9 : 0.62 * (d / Math.max(r, 0.6)) + 0.5 * t; };
  for (const [lo, hi, c] of [[0, 0.3, pal.in], [0.3, 0.6, pal.mid], [0.6, 0.85, pal.out], [0.85, 9, pal.tip]]) s.fill(c, Q((x, y, z) => { const v = score(x, y, z); return v >= lo && v < hi; }));
  return s;
}

function build() {
  const s = sculpt(0, 0, 0, 96, 128, 32);
  const face = (x0, x1, y0, y1, zf, key, bw, bh) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (s.at(x, y, zf - 1)) s.dot(x, y, zf - 1, ashlar(x, y, key, bw, bh)); };
  const side = (xs, y0, y1, z0, z1, key, bw, bh) => { for (let y = y0; y < y1; y++) for (let z = z0; z < z1; z++) if (s.at(xs, y, z)) s.dot(xs, y, z, ashlar(z, y, key + 7, bw, bh)); };
  // flagstone hearth
  s.box(0, 0, 2, 96, 4, 32, ROCK);
  for (let x = 0; x < 96; x++) for (let z = 2; z < 32; z++) s.dot(x, 3, z, x % 16 === 15 || z % 10 === 1 ? SHALE : ((x >> 4) + Math.floor((z - 2) / 10)) % 2 ? mix(ROCK, ASH, 0.4) : ROCK);
  for (let x = 0; x < 96; x++) s.dot(x, 3, 31, lighten(ROCK, 0.15));
  // the firebox surround and its jambs
  s.box(6, 4, 0, 90, 54, 24, STONE);
  for (const x0 of [6, 76]) s.box(x0, 4, 0, x0 + 14, 50, 27, STONE);
  face(6, 90, 4, 54, 24, 1, 24, 10); face(6, 20, 4, 50, 27, 2, 14, 10); face(76, 90, 4, 50, 27, 3, 14, 10);
  side(6, 4, 50, 0, 27, 2, 24, 10); side(89, 4, 50, 0, 27, 3, 24, 10);
  // carved capitals on the jambs
  for (const x0 of [5, 75]) { s.box(x0, 46, 0, x0 + 16, 50, 29, CHALK); s.box(x0, 46, 0, x0 + 16, 47, 29, darken(CHALK, 0.18)); s.box(x0, 44, 27, x0 + 16, 46, 28, ASH); }
  // the arched firebox: cut back to a 6 deep back wall, soot inside
  const OX = 48, OY = 32, RX = 22, RY = 13;
  const open = (x, y) => y >= 4 && ((Math.abs(x - OX) < RX && y < OY) || ((x - OX) / RX) ** 2 + ((y - OY) / RY) ** 2 <= 1);
  s.fill(0, (x, y, z) => z >= 6 && open(x, y));
  const near = (x, y) => open(x, y) || open(x - 1.5, y) || open(x + 1.5, y) || open(x, y - 1.5);
  s.paint((x, y, z) => (y > 30 || z < 6.5 ? SOOT : SOOT2), (x, y, z) => z < 23 && near(x, y));
  // an iron fireback on the back wall
  s.box(36, 4, 5, 60, 26, 6, IRON); s.box(36, 25, 5, 60, 26, 6, IRONL);
  s.box(OX - RX, 4, 6, OX + RX, 5, 24, '#2e2232');
  // voussoirs: wedge stones around the arch, proud of the face, a chalk keystone
  const vous = (x, y) => y >= OY && ((x - OX) / (RX + 6)) ** 2 + ((y - OY) / (RY + 6)) ** 2 <= 1 && !open(x, y);
  s.fill(STONE, (x, y, z) => z >= 24 && z < 26 && vous(x, y));
  s.paint((x, y) => {
    const a = Math.atan2((y - OY) / (RY + 3), (x - OX) / (RX + 3)), n = 11, k = Math.floor(a / (Math.PI / n)), f = a / (Math.PI / n) - k;
    if (k === 5) return CHALK;
    return k % 2 ? ASH : mix(STONE, CHALK, 0.3);
  }, (x, y, z) => z >= 24 && vous(x, y));
  s.fill(CHALK, (x, y, z) => z >= 24 && z < 27 && y >= OY + RY - 1 && y < OY + RY + 8 && Math.abs(x - OX) <= 2.5 + (y - OY - RY) * 0.3);   // keystone, proud
  // the carved oak mantel on a moulding, dentils along its face
  s.box(2, 52, 0, 94, 54, 27, DARK);
  s.box(0, 54, 0, 96, 60, 30, OAK); s.box(0, 59, 0, 96, 60, 30, BISC); s.box(0, 54, 29, 96, 55, 30, DARK);
  for (let x = 0; x < 96; x++) for (let y = 55; y < 58; y++) s.dot(x, y, 29, x % 6 < 3 ? (y === 57 ? BISC : CIDER) : DARK);   // carved egg-and-dart band (flush)
  s.box(0, 58, 29, 96, 59, 31, OAK); s.box(0, 58, 30, 96, 59, 31, CIDER);
  // chimney breast: a lower stage with the plaque, a set-back upper stage, a cornice at the top
  s.box(16, 60, 0, 80, 100, 20, STONE); face(16, 80, 60, 100, 20, 4, 20, 10); side(16, 60, 100, 0, 20, 4, 20, 10); side(79, 60, 100, 0, 20, 4, 20, 10);
  s.box(15, 98, 0, 81, 101, 22, ROCK); s.box(15, 100, 0, 81, 101, 22, lighten(ROCK, 0.18));
  s.box(20, 101, 0, 76, 122, 17, STONE); face(20, 76, 101, 122, 17, 5, 20, 10); side(20, 101, 122, 0, 17, 5, 20, 10); side(75, 101, 122, 0, 17, 5, 20, 10);
  s.box(17, 122, 0, 79, 128, 20, ROCK); s.box(17, 125, 0, 79, 128, 20, mix(ROCK, CHALK, 0.4)); s.box(17, 127, 0, 79, 128, 20, CHALK); s.box(17, 122, 19, 79, 123, 20, SHALE);
  // the gold swallow plaque on teal enamel
  const PX = 48, PY = 80, PR = 14, onPlaque = (x, y, z) => z >= 20 && z < 23 && (x - PX) ** 2 + (y - PY) ** 2 <= (PR + 1.5) ** 2;
  s.fill(GOLD, Q((x, y, z) => z >= 20 && z < 22 && (x - PX) ** 2 + (y - PY) ** 2 <= PR * PR));                  // a chunky round medallion
  s.paint(TEAL, (x, y, z) => onPlaque(x, y, z) && z >= 21 && (x - PX) ** 2 + (y - PY) ** 2 <= (PR - 2.5) ** 2);                         // enamel, flush in the rim
  s.paint(SHINE, (x, y, z) => onPlaque(x, y, z) && z >= 21 && (x - PX) ** 2 + (y - PY) ** 2 > (PR - 2.5) ** 2 && (x - PX) - (y - PY) < -10);
  s.fill(GOLD, (x, y, z) => z >= 22 && z < 23 && [1, 3].includes(emblemMask('swallow', (x - PX) / 9, (y - PY - 1) / 9, 1.2)));
  s.paint(SHINE, (x, y, z, cur) => (cur === GOLD && emblemMask('swallow', (x - PX) / 9, (y + 1.5 - PY - 1) / 9, 1.2) === 0 ? SHINE : null), (x, y, z) => z >= 22 && onPlaque(x, y, z));
  // brass candlesticks on the mantel (unlit), a pewter plate leaning on the breast
  for (const cx of [8, 88]) {
    s.box(cx - 2, 60, 20, cx + 2, 61, 24, BRASS); s.box(cx - 1, 61, 21, cx + 1, 69, 23, GOLD); s.box(cx - 1, 69, 21, cx + 1, 78, 23, CREAM);
  }
  // firedogs and three big logs (end grain showing)
  for (const fx of [33, 63]) { s.box(fx - 1, 5, 8, fx + 2, 8, 22, IRON); s.box(fx - 1, 5, 20, fx + 2, 15, 22, IRON); s.fill(BRASS, Ell(fx + 0.5, 16, 21, 2, 2, 2)); s.dot(fx, 17, 21, GOLD); }
  s.fill('#6a4228', Cyl('x', 10.5, 11, 4, 30, 67)); s.fill('#5e3a22', Cyl('x', 10, 17, 3.6, 31, 66));
  s.fill('#6e4630', Cyl('x', 17, 14, 3.4, 35, 61));
  s.paint((x, y, z, cur) => (LOGS.includes(cur) ? BISC : null), (x, y, z) => y < 22 && (x < 31.2 || x > 64.8));
  s.paint((x, y, z, cur) => (cur === '#6a4228' || cur === '#5e3a22' ? '#34201a' : null), (x, y, z) => x > 33 && x < 63 && y > 12.5 && y < 15);
  // embers: glowing patches across the firebox floor
  const em = sculpt(0, 0, 0, 96, 12, 32);
  em.box(30, 5, 19, 66, 6, 22, '#ff6a2a'); em.box(34, 5, 20, 62, 6, 21, '#ffb040'); em.box(28, 5, 7, 68, 6, 9, '#e0481a'); em.box(36, 5, 7, 60, 6, 8, '#ff7a2a');
  em.box(27, 5, 9, 30, 6, 19, '#e0481a'); em.box(66, 5, 9, 69, 6, 19, '#e0481a'); em.box(40, 6, 14, 44, 7, 17, '#ffb040'); em.box(52, 6, 15, 56, 7, 18, '#ff6a2a');
  const parts = { hearth: { s }, embers: { s: em, parent: 'hearth', pivot: [48, 5, 14] } };
  FLAMES.forEach(([cx, cz, y0, h, w], i) => { parts['flame' + i] = { s: chunkyFlame(sculpt(cx - 8, y0, cz - 8, cx + 8, y0 + h + 2, cz + 8), cx, y0, cz, h, w), parent: 'hearth', pivot: [cx, y0, cz] }; });
  return assemble([48, 16], parts, { animate });
}
const FLAMES = [[40, 15, 14, 18, 4.2], [48, 12, 16, 26, 5.2], [56, 15, 14, 19, 4.2]];
function animate(p, { t, reduced }) {
  FLAMES.forEach((_, i) => { flicker(p['flame' + i], t, reduced, { ph: i * 0.19, amp: 0.2, lean: 0.08 }); glow(p['flame' + i], '#ffa860', 0.3); });
  glow(p.embers, '#ff5a20', reduced ? 0.6 : 0.45 + 0.3 * wobble(t, 0.4));
}

export default {
  id: 'grand-hearth',
  build,
  animate,
  light: { color: '#ff9a4a', intensity: 4.5, distance: 420, at: [0, 22, -2] },
};
