// Wall shelf (wall 2x1): a wooden plank on two braces, with a stack of books, a row of standing books, a small potted
// succulent and a jar of gold coins on it. OWNER: home-art-furniture-b.
import { sculpt, assemble, Cyl, Ell, PAL } from '../lib/furniture-b.js';

const W = PAL.wood, L = PAL.leaf;

function build() {
  const s = sculpt(0, 0, 0, 64, 32, 14);
  const y0 = 8;
  s.box(2, y0, 0, 62, y0 + 3, 12, W.lt);                    // the plank
  s.box(2, y0 + 2, 0, 62, y0 + 3, 12, W.pl);
  s.box(2, y0, 10, 62, y0 + 3, 12, W.md);                   // a front lip
  s.box(2, y0 + 2, 10, 62, y0 + 3, 12, W.pl);
  for (const bx of [10, 50]) for (let i = 0; i < 7; i++) s.box(bx, y0 - 1 - i, 0, bx + 2, y0 - i, Math.min(11, 2 + i * 1.5 | 0), W.dk);   // braces
  const top = y0 + 3;
  // a stack of three flat books at the left
  const flat = (x0, y, len, h, col, band) => { s.box(x0, y, 1, x0 + len, y + h, 9, col); s.box(x0, y, 8, x0 + len, y + h, 9, '#efe2c4'); s.box(x0, y + 1, 8, x0 + len, y + h - 1, 9, '#efe2c4'); s.box(x0, y, 1, x0 + 1, y + h, 9, band); };
  flat(5, top, 15, 3, '#2e5a8a', '#1e3e66'); flat(6, top + 3, 13, 3, '#a8323e', '#7a2230'); flat(5, top + 6, 14, 2, '#3e7a4a', '#2a5634');
  // standing books, one leaning
  const stand = (x0, wd, h, col, band, lean = 0) => { for (let i = 0; i < h; i++) { const off = lean ? Math.round(i * lean) : 0; s.box(x0 + off, top + i, 2, x0 + off + wd, top + i + 1, 9, col); } s.box(x0 + (lean ? Math.round((h - 1) * lean) : 0), top + h - 1, 2, x0 + (lean ? Math.round((h - 1) * lean) : 0) + wd, top + h, 9, band); };
  stand(24, 3, 12, '#c48c24', '#8a5a10'); stand(27, 3, 14, '#7a4a8a', '#5a3068'); stand(30, 2, 11, '#b24a2a', '#7a301c'); stand(32, 3, 13, '#2e8a8a', '#1e5e5e'); stand(36, 3, 11, '#a8323e', '#7a2230', 0.3);
  // succulent in a small clay pot
  s.fill(PAL.clay.md, Cyl('y', 47, 5.5, 3.6, top, top + 5)); s.fill(PAL.clay.lt, Cyl('y', 47, 5.5, 4.2, top + 4, top + 6));
  s.fill(L.md, Ell(47, top + 8, 5.5, 4.4, 3.2, 3.8)); s.fill(L.lt, Ell(47, top + 10, 5.5, 2.6, 2.2, 2.4)); s.paint(L.dk, (x, y, z, cur) => (cur === L.md && y < top + 8 ? L.dk : null), () => true);
  s.dot(47, top + 12, 6, '#f08ab0'); s.dot(46, top + 12, 6, '#f6c0d4'); s.dot(48, top + 12, 6, '#f6c0d4');
  // jar of coins
  s.fill('#cfe8f0', Cyl('y', 57, 5.5, 4.2, top, top + 11)); s.fill(PAL.brass.lt, Cyl('y', 57, 5.5, 4.6, top + 11, top + 13));
  s.fill(PAL.brass.md, (x, y, z) => y >= top + 1 && y < top + 7 && (x - 57) ** 2 + (z - 5.5) ** 2 <= 3.6 ** 2);
  s.paint('#fff2a8', (x, y, z, cur) => ((cur === PAL.brass.md && ((x * 2 + y) % 5 === 0)) ? '#fff2a8' : null), () => true);
  return assemble([32, 0], { shelf: { s } });
}

export default { id: 'wall-shelf', build };
