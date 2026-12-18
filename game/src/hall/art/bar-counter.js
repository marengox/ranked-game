// Bar counter (hall, floor 3x1, 56 tall): the carved oak tavern counter. The customer side (+Z) has four raised
// panels with carved rosette bosses between fluted pilasters, a cornice under a polished overhanging top and a brass
// foot rail; the barkeep side (-Z) is plain boarding with an open shelf. On top: a brass tap tower with three ale tap
// handles (tavern red, guild teal, market green) over an iron drip tray, three wooden ale mugs and a pewter tankard.
// OWNER: hall-art-fittings. Parts: counter (static). Seats/collision belong to the hall runtime.
import { sculpt, assemble, Cyl, Ell, darken, lighten } from '../../home/art/lib/furniture-b.js';

const PLUM = '#442637', DARK = '#582e31', OAK = '#a35434', CIDER = '#c2743b', BISC = '#e69a51', CREAM = '#fff1c7';
const BRASS = '#c77621', BRASSD = darken(BRASS, 0.3), GOLD = '#ffb739', SHINE = '#ffec8f', GREY = '#8490a0', SLATE = '#3d4768';
const PEWTER = '#a7acb8', PEWTERD = '#6e7486';
const TOP = 35;   // the bar top surface

// a wooden ale mug with two brass hoops, foam and a handle on +x
function mug(s, cx, cz, h = 7) {
  s.fill(OAK, Cyl('y', cx, cz, 2.6, TOP, TOP + h));
  s.paint(CIDER, (x, y, z) => y >= TOP && y < TOP + h && x < cx - 0.2 && (x - cx) ** 2 + (z - cz) ** 2 <= 2.6 ** 2);   // lit staves on the left
  s.fill(BRASS, (x, y, z) => (y >= TOP + h - 3 && y < TOP + h - 2) && (x - cx) ** 2 + (z - cz) ** 2 <= 2.9 ** 2);
  s.fill(CREAM, Cyl('y', cx, cz, 2.4, TOP + h, TOP + h + 1));
  s.box(cx + 2, TOP + 2, cz - 0.5, cx + 4, TOP + 3, cz + 0.5, DARK); s.box(cx + 3, TOP + 2, cz - 0.5, cx + 4, TOP + h - 2, cz + 0.5, DARK); s.box(cx + 2, TOP + h - 3, cz - 0.5, cx + 4, TOP + h - 2, cz + 0.5, DARK);
}

function build() {
  const s = sculpt(0, 0, 0, 96, 56, 32);
  // plinth and carcass
  s.box(3, 0, 4, 93, 3, 29, PLUM);
  s.box(2, 3, 3, 94, 32, 28, OAK);
  // barkeep side: plain vertical boards and an open shelf under the top
  s.box(6, 9, 3, 90, 27, 9, 0); s.box(6, 9, 8, 90, 27, 9, PLUM);
  s.box(6, 17, 3, 90, 18, 8, CIDER); s.box(6, 16, 3, 90, 17, 8, DARK);
  for (let x = 2; x < 94; x++) for (let y = 3; y < 32; y++) if (s.at(x, y, 3) && (y < 9 || y >= 27 || x < 6 || x >= 90)) s.dot(x, y, 3, x % 16 === 0 ? DARK : OAK);
  for (const [x, w, h, col] of [[10, 6, 5, SLATE], [17, 5, 7, '#c64434'], [70, 8, 4, CREAM], [80, 5, 6, '#27a264']]) s.box(x, 18, 4, x + w, 18 + h, 7, col);   // crocks and cloths
  // customer side: four bays of raised panels (bevels painted), each with a carved rosette boss
  const PIL = [2, 24, 46, 68, 90];
  for (let i = 0; i < 4; i++) {
    const b0 = PIL[i] + 4, b1 = PIL[i + 1], c0 = Math.round((b0 + b1) / 2);
    for (let y = 8; y < 26; y++) for (let x = b0 + 2; x < b1 - 2; x++) {
      const edge = y === 8 || y === 25 || x === b0 + 2 || x === b1 - 3, bev = y === 9 || y === 24 || x === b0 + 3 || x === b1 - 4;
      s.dot(x, y, 27, edge ? DARK : bev ? (y === 24 || x === b0 + 3 ? BISC : OAK) : CIDER);
    }
    s.box(c0 - 3, 14, 28, c0 + 3, 20, 29, OAK); s.box(c0 - 3, 19, 28, c0 + 3, 20, 29, BISC); s.box(c0 - 3, 14, 28, c0 - 2, 19, 29, BISC);
    s.box(c0 - 1, 16, 28, c0 + 1, 18, 29, GOLD);
  }
  // pilasters (flute painted) with a plinth and a capital
  for (const p of PIL) {
    s.box(p, 3, 28, p + 4, 29, 30, CIDER); s.box(p, 3, 28, p + 1, 29, 30, BISC); s.box(p + 3, 3, 28, p + 4, 29, 30, OAK);
    s.box(p + 1, 8, 29, p + 3, 24, 30, DARK);
    s.box(p - 1, 3, 28, p + 5, 6, 31, OAK); s.box(p - 1, 5, 30, p + 5, 6, 31, BISC);
  }
  // cornice under the overhang, then the polished top
  s.box(0, 29, 28, 96, 32, 31, OAK); s.box(0, 31, 28, 96, 32, 31, CIDER);
  s.box(0, 32, 1, 96, TOP, 32, CIDER); s.box(0, 32, 31, 96, 33, 32, DARK);
  s.box(0, TOP - 1, 1, 96, TOP, 32, BISC);
  s.box(2, TOP - 1, 28, 94, TOP, 29, lighten(BISC, 0.3)); s.box(10, TOP - 1, 6, 30, TOP, 7, lighten(BISC, 0.3)); s.box(64, TOP - 1, 6, 86, TOP, 7, lighten(BISC, 0.3));
  // brass foot rail on three brackets, gold end knobs
  s.fill(BRASS, Cyl('x', 7, 30.5, 1.4, 4, 92)); s.fill(GOLD, Cyl('x', 7.7, 30.4, 0.7, 4, 92));
  for (const x of [8, 48, 88]) s.box(x - 1, 6, 28, x + 1, 8, 30, BRASSD);
  for (const x of [4, 92]) s.fill(GOLD, Ell(x, 7, 30.5, 1.8, 1.8, 1.4));
  // tap tower: a brass bar with three spouts and tall handles, over an iron drip tray
  s.box(37, TOP, 6, 59, TOP + 6, 11, BRASS); s.box(37, TOP + 5, 6, 59, TOP + 6, 11, GOLD); s.box(37, TOP, 10, 59, TOP + 6, 11, BRASSD);
  s.box(36, TOP + 6, 5, 60, TOP + 7, 12, BRASSD); s.box(36, TOP + 6, 5, 60, TOP + 7, 11, GOLD);
  s.box(37, TOP, 12, 59, TOP + 1, 17, SLATE); for (let x = 38; x < 58; x += 2) s.box(x, TOP, 13, x + 1, TOP + 1, 16, GREY);
  for (const [cx, knob] of [[41, '#c64434'], [48, '#16757a'], [55, '#27a264']]) {
    s.box(cx - 1, TOP + 3, 11, cx + 1, TOP + 4, 14, GOLD); s.box(cx - 1, TOP + 1, 13, cx + 1, TOP + 4, 14, GOLD);
    s.box(cx - 1, TOP + 7, 7, cx + 1, TOP + 9, 10, BRASSD);                               // the collar
    s.box(cx - 1, TOP + 9, 8, cx + 1, TOP + 13, 10, OAK); s.box(cx - 1, TOP + 9, 8, cx, TOP + 13, 10, CIDER);
    s.box(cx - 2, TOP + 13, 7, cx + 2, TOP + 17, 11, knob); s.box(cx - 2, TOP + 16, 7, cx + 2, TOP + 17, 11, lighten(knob, 0.3));
    s.box(cx - 2, TOP + 13, 10, cx + 2, TOP + 14, 11, darken(knob, 0.3));
  }
  // three mugs and a pewter tankard with a lid
  mug(s, 13, 24); mug(s, 20, 27, 6); mug(s, 76, 25);
  s.fill(PEWTER, Cyl('y', 86, 21, 3, TOP, TOP + 9)); s.paint(PEWTERD, (x, y, z) => x > 87 && y >= TOP && y < TOP + 9 && (x - 86) ** 2 + (z - 21) ** 2 <= 9);
  s.fill(BRASS, (x, y, z) => y >= TOP + 1 && y < TOP + 2 && (x - 86) ** 2 + (z - 21) ** 2 <= 3.3 ** 2);
  s.fill(PEWTER, Cyl('y', 86, 21, 3.3, TOP + 9, TOP + 10)); s.box(85, TOP + 10, 20, 87, TOP + 11, 22, lighten(PEWTER, 0.3));
  s.box(89, TOP + 2, 20, 91, TOP + 8, 22, PEWTERD); s.box(89, TOP + 9, 20, 91, TOP + 11, 22, PEWTERD);
  // a few coins left on the bar
  s.box(27, TOP - 1, 22, 30, TOP, 24, GOLD); s.dot(28, TOP - 1, 22, SHINE);    // a few coins, flush with the top
  return assemble([48, 16], { counter: { s } });
}

export default { id: 'bar-counter', build };
