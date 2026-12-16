import { sculpt, assemble } from '../../../home/art/lib/furniture-b.js';

export function build() {
  const s = sculpt(-13, 0, -8, 14, 18, 8), b = s.box;
  const stem = '#60853e', leaf = '#83a946', tip = '#aac654';
  const cream = '#fff9df', honey = '#f5ac2b';

  // The tallest head sits behind the other two; the near flower is still opening.
  function daisy(x, y, z, span, depth) {
    b(x - 1, 0, z - 1, x + 1, y, z + 1, stem);
    b(x - span, y, z - 1, x + 3, y + 2, z + 1, cream);
    b(x - 1, y, z - depth, x + 1, y + 2, z + 3, cream);
    b(x - 1, y + 2, z - 1, x + 1, y + 3, z + 1, honey);
  }
  daisy(-4, 15, -5, 3, 3);
  daisy(-10, 12, 1, 3, 2);
  daisy(1, 9, 5, 2, 2);

  // A closed bud beyond the gap, with two low leaves splayed outwards.
  b(8, 0, -2, 10, 7, 0, stem);
  b(8, 7, -2, 11, 10, 0, '#d7db76');
  b(10, 1, -2, 14, 3, 0, tip);
  b(8, 0, 0, 10, 4, 3, leaf);

  // Broken edges on the two longest leaves, turned across one another.
  b(-3, 2, -6, 2, 4, -4, leaf);
  b(0, 4, -6, 2, 7, -4, leaf);
  b(-11, 1, 2, -9, 3, 7, tip);
  b(-11, 3, 5, -9, 5, 7, tip);
  b(-5, 0, 4, 0, 3, 6, leaf);

  return assemble([0, 0], { detail: { s } });
}

export default { id: 'daisy', build };
