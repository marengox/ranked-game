// Bar back (hall, floor 3x1, ~70 tall, against the wall behind the bar, facing +Z towards the counter): a low oak keg
// rack with five ale kegs stacked three-and-two (brass hoops, brass spigots on the bottom row), a back-bar plank,
// and above it a hutch with two bays of coloured bottles on shelves around a chalk menu board, under a crown moulding.
// The bottle glass glows softly (separate 'glow' part; animate() sets its emissive). OWNER: hall-art-fittings.
// Parts: bar (static: rack, kegs, hutch, shelves, menu, bottle necks and corks), glow (bottle glass).
import { sculpt, assemble, glow, wobble, mix, darken, lighten } from '../../home/art/lib/furniture-b.js';

const PLUM = '#442637', DARK = '#582e31', OAK = '#a35434', CIDER = '#c2743b', BISC = '#e69a51', CREAM = '#fff1c7';
const BRASS = '#c77621', BRASSD = darken(BRASS, 0.3), GOLD = '#ffb739', SLATE = '#3d4768', CHALK = '#ffe2bc';
// lit bottle glass: amber, teal, rose, green, violet; each bottle has a pale core lifted towards SHINE (it reads as lamp-lit)
const GLASS = ['#e99b34', '#17868a', '#ed6a46', '#27a264', '#ffb739', '#55b4a3', '#cc3d32', '#9865ba'], SHINE = '#ffec8f';
const PLANK = 38;   // the back-bar plank top (bottles stand on it)

// shapes on a 2-voxel lattice: chunky steps (and a quarter of the faces) for the round things
const Q = (f, q = 2) => (x, y, z) => f(Math.floor(x / q) * q + q / 2, Math.floor(y / q) * q + q / 2, Math.floor(z / q) * q + q / 2);
// a keg lying along z (round head facing +z): oak staves lit on the upper left, a brass hoop, a chime ring and boards
function keg(s, cx, cy, r, spigot) {
  const z0 = 6, z1 = 28, inR = (rr) => Q((x, y) => (x - cx) ** 2 + (y - cy) ** 2 <= rr * rr);
  const body = inR(r), ang = (x, y) => Math.atan2(y - cy, x - cx);
  s.fill(OAK, (x, y, z) => z >= z0 && z < z1 && body(x, y, z));
  const mine = (x, y, z) => z >= z0 && z < z1 && body(x, y, z);   // paint only this keg
  s.paint((x, y) => (ang(x, y) > 0.9 && ang(x, y) < 2.8 ? CIDER : null), (x, y, z) => z < z1 - 1 && mine(x, y, z));
  s.paint((x, y) => (y > cy + 1 && x < cx + 3 ? GOLD : BRASS), (x, y, z) => z >= 21 && z < 24 && mine(x, y, z));
  const head = inR(r - 2);
  s.paint((x, y) => (!head(x, y, 0) ? DARK : (y > cy + 2 && x < cx + 2 ? BISC : CIDER)), (x, y, z) => z >= z1 - 1 && mine(x, y, z));
  if (spigot) { s.box(cx - 1, cy - 4, z1, cx + 1, cy - 2, z1 + 3, BRASS); s.box(cx - 1, cy - 3, z1, cx + 1, cy - 2, z1 + 3, GOLD); }
}
// a bottle: square glass body into the glow grid, neck and cork into the static grid
function bottle(s, g, x0, y0, z0, h, col, jug) {
  const w = jug ? 4 : 3;
  g.box(x0, y0, z0, x0 + w, y0 + h, z0 + 3, col); g.box(x0, y0 + 1, z0, x0 + 1, y0 + h - 1, z0 + 3, lighten(col, 0.4));
  const cx = x0 + 1, cw = jug ? 2 : 1;                                                       // the glowing core on the front face
  g.box(x0 + 1, y0, z0 + 2, x0 + w, y0 + h, z0 + 3, mix(col, SHINE, 0.3));
  g.box(cx, y0 + 1, z0 + 2, cx + cw, y0 + h - 1, z0 + 3, mix(col, SHINE, 0.6)); g.box(cx, y0 + 2, z0 + 2, cx + cw, y0 + h - 2, z0 + 3, mix(col, SHINE, 0.85));
  const nx = x0 + (jug ? 1 : 1), nw = jug ? 2 : 1;
  s.box(nx, y0 + h, z0 + 1, nx + nw, y0 + h + (jug ? 1 : 3), z0 + 2, darken(col, 0.35));
  s.box(nx, y0 + h + (jug ? 1 : 3), z0 + 1, nx + nw, y0 + h + (jug ? 2 : 4), z0 + 2, CREAM);
}

function build() {
  const s = sculpt(0, 0, 0, 96, 72, 32), g = sculpt(0, 0, 0, 96, 72, 32);
  // keg rack: plinth, end posts, a dark back board, cradle chocks
  s.box(0, 0, 2, 96, 2, 30, PLUM);
  s.box(2, 2, 0, 94, PLANK - 3, 3, DARK);
  for (const x0 of [0, 92]) { s.box(x0, 0, 0, x0 + 4, PLANK, 30, OAK); s.box(x0, 0, 29, x0 + 4, PLANK, 30, CIDER); s.box(x0, 0, 29, x0 + 1, PLANK, 30, BISC); }
  for (const x of [16, 48, 80]) keg(s, x, 12, 9.5, true);
  for (const x of [32, 64]) keg(s, x, 22, 9.5, false);
  // the back-bar plank
  s.box(0, PLANK - 3, 0, 96, PLANK, 31, CIDER); s.box(0, PLANK - 1, 0, 96, PLANK, 31, BISC); s.box(0, PLANK - 3, 30, 96, PLANK - 2, 31, DARK);
  // hutch: back boards, ends, dividers around the menu bay, one shelf per side bay, crown moulding
  s.box(2, PLANK, 0, 94, 66, 3, DARK);
  for (const [x0, x1] of [[0, 4], [92, 96], [34, 37], [59, 62]]) { s.box(x0, PLANK, 0, x1, 66, 14, OAK); s.box(x0, PLANK, 13, x1, 66, 14, CIDER); s.box(x0, PLANK, 13, x0 + 1, 66, 14, BISC); }
  for (const [x0, x1] of [[4, 34], [62, 92]]) { s.box(x0, 51, 0, x1, 53, 13, CIDER); s.box(x0, 52, 0, x1, 53, 13, BISC); s.box(x0, 50, 11, x1, 53, 13, DARK); s.box(x0, 52, 11, x1, 53, 13, OAK); }
  s.box(0, 66, 0, 96, 68, 15, OAK); s.box(0, 66, 14, 96, 67, 15, DARK); s.box(0, 68, 0, 96, 71, 17, CIDER); s.box(0, 70, 0, 96, 71, 17, BISC);
  // the chalk menu board: oak frame, slate, title, four lines with prices, a little mug
  s.box(37, 41, 3, 59, 64, 6, OAK); s.box(37, 63, 3, 59, 64, 6, BISC); s.box(37, 41, 3, 38, 63, 6, BISC);
  s.box(39, 43, 5, 57, 62, 6, 0); s.box(39, 43, 3, 57, 62, 5, SLATE);
  s.box(41, 58, 4, 55, 60, 5, CHALK); s.box(43, 58, 4, 44, 60, 5, SLATE); s.box(48, 58, 4, 49, 60, 5, SLATE);   // the title
  for (const [y, w] of [[54, 8], [51, 10], [48, 6], [45, 9]]) { s.box(41, y, 4, 41 + w, y + 1, 5, CHALK); s.box(53, y, 4, 55, y + 1, 5, GOLD); }
  // bottles: two bays, on the plank and on the shelf; glass glows, necks and corks do not
  let k = 0;
  for (const x0 of [6, 64]) for (const [y0, hs] of [[PLANK, [8, 6, 9, 7, 6]], [53, [7, 9, 6, 8, 7]]]) {
    for (let i = 0; i < 4; i++, k++) bottle(s, g, x0 + 1 + i * 7, y0, 5 + (i % 2) * 2, hs[i], GLASS[(k * 3) % GLASS.length], (i + k) % 3 === 1);
  }
  return assemble([48, 16], { bar: { s }, glow: { s: g, parent: 'bar', pivot: [48, 0, 16] } }, { animate });
}
// the glass glows (the bar's second warm focal point after the hearth) and breathes a little (steady under reduced motion)
function animate(p, { t, reduced }) { glow(p.glow, '#ffbb55', reduced ? 0.6 : 0.55 + 0.1 * wobble(t * 0.25, 0.6)); }

export default { id: 'bar-back', build, animate };
