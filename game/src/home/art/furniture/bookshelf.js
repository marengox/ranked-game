// Bookshelf: an oak case with four shelves, a walnut back, and rows of books in the room's accent colours. Sits at the
// back of its cell (z = 1) so it stands against a wall. Art: home-art-furniture-a.
import { canvas, modelRamps } from '../lib/furniture-a.js';

// [width, height, colour] per book, left to right; the row fills the shelf from x = 6. A hand-made rhythm, not noise.
const ROWS = [
  [[3, 10, 'plum'], [2, 11, 'gold'], [3, 9, 'teal'], [2, 10, 'rust'], [3, 11, 'tunic'], [2, 9, 'linen'], [3, 10, 'moss'], [2, 11, 'plum'], [3, 8, 'gold'], [2, 10, 'teal']],
  [[2, 10, 'tunic'], [3, 11, 'rust'], [2, 9, 'moss'], [3, 10, 'plum'], [3, 11, 'linen'], [2, 8, 'teal'], [3, 10, 'gold']],
  [[3, 9, 'teal'], [2, 11, 'plum'], [3, 10, 'tunic'], [2, 9, 'gold'], [3, 11, 'rust'], [2, 10, 'moss']],
];
const SHELVES = [5, 19, 33]; // y of the first row of books on each shelf

const build = () => {
  const p = canvas(1, 1, 56);
  p.box('walnut', 3, 0, 2, 29, 3, 14);             // plinth
  p.boxS('oak', 2, 0, 1, 5, 53, 15);               // sides
  p.box('walnut', 5, 3, 1, 27, 53, 2);             // back panel
  for (const y of [3, 17, 31, 45]) p.box('oak', 5, y, 2, 27, y + 2, 15); // shelves
  p.box('oak', 1, 53, 1, 31, 56, 16);              // top
  ROWS.forEach((row, i) => {
    let x = 6;
    const y0 = SHELVES[i];
    for (const [w, h, m] of row) {
      if (x + w > 26) break;
      p.box(m, x, y0, 4, x + w, y0 + h, 14);
      p.box('gold', x, y0 + h - 3, 13, x + w, y0 + h - 2, 14);           // a gold band on the spine
      x += w;
    }
    if (i === 0) { p.box('brass', 23, y0, 6, 26, y0 + 4, 12); p.box('gold', 24, y0 + 4, 7, 25, y0 + 7, 11); } // a little brass trophy
  });
  p.box('rust', 7, 47, 4, 25, 49, 14);             // a flat stack on the top shelf
  p.box('tunic', 8, 49, 5, 24, 51, 13);
  p.box('cream', 9, 51, 6, 23, 52, 12);
  return p.model(modelRamps('oak', 'walnut', 'linen', 'plum', 'teal', 'rust'));
};

export default { id: 'bookshelf', build };
