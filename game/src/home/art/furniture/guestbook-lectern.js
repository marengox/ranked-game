// Guestbook lectern (floor 1x1): the guestbook's object in the room. A walnut reading lectern: a stepped foot, a turned
// column, a sloped desk with a front lip, and an open book on it (leather covers, cream pages with lines of writing
// and a few blank ones, a red ribbon bookmark), plus an inkwell with a quill. Faces +z (the visitor stands in front).
// OWNER: home-art-furniture-b.
import { sculpt, assemble, Cyl, Cap, hash, PAL } from '../lib/furniture-b.js';

const W = PAL.walnut, WD = PAL.wood;
const ys = (z) => 30 + Math.round((24 - z) * 0.33);          // the desk's top surface at depth z (higher at the back)

function build() {
  const s = sculpt(0, 0, 0, 32, 56, 32);
  s.box(9, 0, 9, 23, 2, 23, W.md); s.box(10, 2, 10, 22, 4, 22, W.lt);          // stepped foot
  s.box(9, 0, 9, 23, 1, 23, W.dk);
  s.box(14, 4, 14, 18, 30, 18, WD.md); s.paint((x, y, z, cur) => (cur === WD.md ? WD.dk : null), (x, y) => x > 16.5 && y < 30);    // column
  s.box(13, 11, 13, 19, 14, 19, W.lt); s.box(13, 22, 13, 19, 24, 19, W.lt);    // turned rings
  s.box(12, 4, 12, 20, 6, 20, W.md);
  // the sloped desk: a board 3 thick, stepped with z; a front lip and side rails
  for (let z = 7; z < 27; z++) { const t = ys(z); s.box(5, t - 3, z, 27, t, z + 1, WD.lt); s.box(5, t - 1, z, 27, t, z + 1, WD.pl); s.box(5, t - 3, z, 6, t + 1, z + 1, WD.md); s.box(26, t - 3, z, 27, t + 1, z + 1, WD.md); }
  s.box(5, ys(25) - 3, 25, 27, ys(25) + 2, 27, W.lt);                         // lip
  for (let z = 10; z < 28; z += 6) s.box(14, 26 + (z % 3), z - 1, 18, 29, z + 0, W.dk);   // (hidden under the board) braces
  // the open book: covers, then two pages with a dip at the gutter
  for (let z = 9; z < 23; z++) {
    const t = ys(z);
    s.box(6, t, z, 24, t + 1, z + 1, '#7a2a2a');                               // cover
    s.box(7, t + 1, z, 15, t + 3, z + 1, '#f6ecd0'); s.box(17, t + 1, z, 25 - 1, t + 3, z + 1, '#f6ecd0');
    s.box(15, t + 1, z, 17, t + 2, z + 1, '#e2d4b0');                          // the gutter
    if (z >= 10 && z <= 21) {
      const y = t + 3, line = (z - 10) % 2 === 0;
      if (line) {
        for (let x = 8; x < 14; x++) if (hash(x, z, 1) > 0.22) s.dot(x, y - 1, z, '#5a4a40');
        if (z < 17) for (let x = 18; x < 24; x++) if (hash(x, z, 2) > 0.22) s.dot(x, y - 1, z, '#5a4a40');
        if (z === 19) for (let x = 18; x < 22; x++) s.dot(x, y - 1, z, '#2a3a8a');                // a fresh signature
      }
    }
  }
  s.box(7, ys(22) + 1, 22, 15, ys(22) + 3, 23, '#e2d4b0'); s.box(17, ys(22) + 1, 22, 24, ys(22) + 3, 23, '#e2d4b0');   // the page block edge
  s.box(6, ys(22), 22, 24, ys(22) + 1, 23, '#5e1e1e');
  // ribbon bookmark down the gutter and over the lip
  for (let z = 14; z < 24; z++) s.dot(16, ys(z) + 2, z, '#c8323a');
  s.box(16, ys(24) - 5, 24, 17, ys(24) + 1, 25, '#c8323a'); s.box(16, ys(24) - 5, 24, 17, ys(24) - 3, 25, '#9a2230');
  // inkwell and quill at the back right
  s.fill('#2a3a6a', Cyl('y', 26.5, 11, 1.8, ys(11) + 0, ys(11) + 3)); s.fill('#1a2448', Cyl('y', 26.5, 11, 1, ys(11) + 3, ys(11) + 3.5));
  s.fill('#f6f2e8', Cap([26.5, ys(11) + 3, 11], [29.5, ys(11) + 12, 9], 0.8)); s.fill('#e0d8c8', Cap([28, ys(11) + 8, 10], [29.8, ys(11) + 13, 8.6], 1.3));
  s.dot(26, ys(11) + 3, 11, '#1a2448');
  return assemble([16, 16], { lectern: { s } });
}

export default { id: 'guestbook-lectern', build };
