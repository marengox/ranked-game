// Fireplace (floor 2x1, against a wall): a warm limestone surround with an arched firebox, a slate hearth, a walnut
// mantel on two corbels with two candlesticks and a vase of wheat, and a stepped chimney breast. Inside: two stacked logs on iron
// andirons, a bed of embers and four tongues of flame that flicker; it lights the room (warm, strong, flickering).
// OWNER: home-art-furniture-b. Parts: hearth (static), embers (pulse), flame0..flame3 (pivot at their base).
import { sculpt, assemble, flame, flicker, glow, wobble, Cyl, Cap, Ell, PAL, hash, pick, lighten, darken } from '../lib/furniture-b.js';

const STONES = ['#bcad94', '#c6b8a0', '#b0a088', '#c0b199', '#cabda7'], MORTAR = '#6e6258', SOOT = '#2c2430';
const W = PAL.wood, B = PAL.brass;
// ashlar on a face: blocks 16 wide, 8 tall, every other course shifted half a block; u runs along the face
function stone(u, y, key) {
  const c = Math.floor(y / 8), ry = y % 8, bu = (u + (c % 2) * 8 + 160) % 16, bi = Math.floor((u + (c % 2) * 8 + 160) / 16);
  if (ry === 7 || bu === 15) return MORTAR;
  let col = pick(STONES, hash(c, bi, key));
  if (ry === 6) col = lighten(col, 0.12); else if (ry === 0) col = darken(col, 0.1);
  return col;
}

function build() {
  const s = sculpt(0, 0, 0, 64, 90, 32);
  // body, mantel, chimney breast: solid first, then the pattern on the faces
  s.box(8, 3, 0, 56, 44, 20, STONES[0]);
  s.box(14, 48, 0, 50, 72, 14, STONES[0]); s.box(18, 72, 0, 46, 86, 11, STONES[0]);
  const face = (x0, x1, y0, y1, zf, key) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) s.dot(x, y, zf - 1, stone(x, y, key)); };
  const side = (xs, y0, y1, z0, z1, key) => { for (let y = y0; y < y1; y++) for (let z = z0; z < z1; z++) s.dot(xs, y, z, stone(z, y, key + 5)); };
  face(8, 56, 3, 44, 20, 1); side(8, 3, 44, 0, 20, 1); side(55, 3, 44, 0, 20, 1);
  face(14, 50, 48, 72, 14, 2); side(14, 48, 72, 0, 14, 2); side(49, 48, 72, 0, 14, 2);
  face(18, 46, 72, 86, 11, 3); side(18, 72, 86, 0, 11, 3); side(45, 72, 86, 0, 11, 3);
  for (let x = 14; x < 50; x++) for (let z = 0; z < 14; z++) s.dot(x, 71, z, MORTAR);   // the set-back between breast and upper stack
  s.box(15, 86, 0, 49, 89, 13, darken(STONES[2], 0.25)); s.box(15, 88, 0, 49, 89, 13, STONES[3]); // cap
  // the firebox: an arched opening cut from the front down to a back wall 5 deep
  const arch = (x, y) => ((x - 32) / 12) ** 2 + ((y - 26) / 8) ** 2 <= 1;
  const open = (x, y) => (x >= 20 && x < 44 && y >= 3 && y < 26) || arch(x, y);
  s.fill(0, (x, y, z) => z >= 5 && open(x, y));
  const near = (x, y) => open(x, y) || open(x - 1.4, y) || open(x + 1.4, y) || open(x, y - 1.4);
  s.paint((x, y, z, cur) => (z < 19 ? (z < 5.5 ? (Math.floor(y / 4) % 2 ? SOOT : '#362c34') : (y > 8 ? '#3a3038' : '#463a3c')) : null), (x, y, z) => z < 19 && near(x, y));
  // hearth slab with a checked top, and the slab under the fire
  s.box(4, 0, 6, 60, 3, 31, '#7e7a90');
  for (let x = 4; x < 60; x++) for (let z = 6; z < 31; z++) s.dot(x, 2, z, ((x >> 3) + (z >> 3)) % 2 ? '#9a96ae' : '#8a869e');
  for (let x = 20; x < 44; x++) for (let z = 5; z < 20; z++) s.dot(x, 2, z, '#403438');
  // mantel on two corbels
  s.box(2, 44, 0, 62, 48, 27, W.md); s.box(2, 47, 0, 62, 48, 27, W.pl); s.box(2, 44, 24, 62, 46, 27, W.dk); s.box(2, 46, 26, 62, 47, 27, W.lt);
  for (const cx of [10, 50]) { s.box(cx, 40, 20, cx + 4, 44, 25, STONES[1]); s.box(cx, 40, 20, cx + 4, 41, 25, darken(STONES[1], 0.15)); }
  // logs on andirons
  s.fill(PAL.iron.md, (x, y, z) => (x >= 21 && x < 24 || x >= 40 && x < 43) && y >= 3 && y < 6 && z >= 8 && z < 16);
  s.fill(PAL.iron.lt, Ell(22.5, 6.6, 12, 1.7, 1.7, 1.7)); s.fill(PAL.iron.lt, Ell(41.5, 6.6, 12, 1.7, 1.7, 1.7));
  s.fill('#6a4228', Cyl('x', 6.2, 11, 2.7, 23, 41)); s.fill('#5e3a22', Cyl('x', 5.2, 8, 2.2, 24, 40));
  s.fill('#6e4630', Cap([24.5, 9.7, 14.2], [39.5, 10.3, 12.2], 2.3));
  s.paint('#c89a60', (x, y, z, cur) => (cur === '#6a4228' || cur === '#5e3a22' || cur === '#6e4630') && (x < 24.1 || x > 39.9) ? '#c89a60' : null, (x, y, z) => y < 14 && (x < 24.5 || x > 39.5));
  s.paint('#34201a', (x, y, z, cur) => (cur === '#6a4228' ? '#34201a' : null), (x, y, z) => x > 25 && x < 39 && y > 7.4 && y < 9.4);   // charred tops
  // mantel decor: two candlesticks and a vase of wheat
  for (const cx of [8, 56]) {
    s.fill(B.md, Cyl('y', cx, 18, 3, 48, 50)); s.box(cx - 1, 50, 17, cx + 1, 56, 19, B.md); s.fill(B.lt, Cyl('y', cx, 18, 2.2, 56, 57));
    s.fill('#f4ead0', Cyl('y', cx, 18, 1.5, 57, 65)); s.paint((x, y, z, cur) => (cur === '#f4ead0' ? '#dccfae' : null), (x, y) => x > cx + 0.5 && y > 57 && y < 65);
    s.dot(cx, 65, 17, '#2a2018');
  }
  s.fill('#e8dcc0', Cyl('y', 32, 18, 3.4, 48, 53)); s.fill('#e8dcc0', Cyl('y', 32, 18, 2.2, 53, 56)); s.paint((x, y, z, cur) => (cur === '#e8dcc0' ? '#b8a888' : null), (x, y) => y < 49);
  for (const [dx, dz, h] of [[-1, 0, 12], [1, 1, 14], [0, -1, 13]]) { s.box(32 + dx, 56, 18 + dz, 33 + dx, 56 + h - 3, 19 + dz, '#c8a850'); s.box(32 + dx, 56 + h - 3, 18 + dz, 33 + dx, 56 + h, 19 + dz, '#e8c860'); }
  // embers
  const em = sculpt(0, 0, 0, 64, 12, 32);
  em.box(23, 3, 15, 41, 4, 18, '#ff6a2a'); em.box(25, 3, 16, 39, 4, 17, '#ffb040'); em.box(22, 3, 7, 42, 4, 9, '#e0481a'); em.box(26, 3, 7, 38, 4, 8, '#ff7a2a'); em.box(21, 3, 10, 23, 4, 14, '#e0481a'); em.box(41, 3, 10, 43, 4, 14, '#e0481a');   // glowing patches between the logs
  const parts = { hearth: { s }, embers: { s: em, parent: 'hearth', pivot: [32, 3, 12] } };
  const F = [[28, 11, 7, 15, 3], [33, 12, 8, 20, 3.8], [38, 11, 7, 14, 3], [31, 15, 9, 12, 2.6]];
  F.forEach(([cx, cz, y0, h, w], i) => { parts['flame' + i] = { s: flame(sculpt(0, y0, 0, 64, y0 + h + 1, 32), cx, y0, cz, h, w), parent: 'hearth', pivot: [cx, y0, cz] }; });
  return assemble([32, 16], parts, { animate });
}
function animate(p, { t, reduced }) {
  for (let i = 0; i < 4; i++) { flicker(p['flame' + i], t, reduced, { ph: i * 0.23, amp: 0.2, lean: 0.09 }); glow(p['flame' + i], '#ffa860', 0.3); }
  glow(p.embers, '#ff5a20', reduced ? 0.6 : 0.45 + 0.3 * wobble(t, 0.4));
}

export default {
  id: 'fireplace',
  build,
  animate,
  light: { color: '#ff9a50', intensity: 3.2, distance: 300, at: [0, 16, -2] },
};
