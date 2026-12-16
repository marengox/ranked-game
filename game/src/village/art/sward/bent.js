import { sculpt, assemble } from '../../../home/art/lib/furniture-b.js';

export function build() {
  const s = sculpt(-12, 0, -7, 10, 11, 7), b = s.box;
  const meadow = '#729947', leaf = '#95B74F', straw = '#C5CB68';

  // The tallest fold catches the wind above a lower, forward blade.
  b(-3, 0, -7, 0, 5, -4, meadow);
  b(-2, 5, -7, 1, 8, -4, leaf);
  b(0, 8, -7, 3, 11, -4, straw);
  b(-1, 0, -4, 1, 4, -2, leaf);

  // Long trailing heel on the left, short one on the right.
  b(-12, 0, 0, -9, 2, 3, meadow);
  b(-9, 0, 0, -6, 4, 3, meadow);
  b(-7, 4, 0, -4, 8, 3, leaf);

  b(4, 0, 3, 7, 2, 4, meadow);
  b(4, 0, 4, 7, 3, 6, meadow);
  b(6, 3, 5, 10, 6, 7, leaf);

  return assemble([0, 0], { detail: { s } });
}

export default { id: 'bent', build };
