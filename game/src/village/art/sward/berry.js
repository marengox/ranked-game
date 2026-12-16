import { sculpt, assemble } from '../../../home/art/lib/furniture-b.js';

export function build() {
  const s = sculpt(-16, 0, -16, 16, 28, 16), b = s.box;
  const cane = '#493039', shade = '#174738', bottle = '#216546';
  const leaf = '#39844d', tip = '#66a54f', ripe = '#f33946';

  // A snag low across the feet, hooking back up under the right spray.
  b(-6, 0, 1, -2, 6, 5, cane);
  b(2, 0, -6, 5, 14, -2, cane);
  b(1, 0, 4, 4, 5, 8, cane);
  b(1, 5, 4, 11, 8, 8, cane);
  b(9, 8, 4, 11, 11, 8, cane);

  // Low, fruit-heavy fold rolling out to the left.
  b(-13, 6, 0, 0, 13, 12, shade);
  b(-16, 9, -4, -10, 15, 4, bottle);
  b(-10, 13, 4, -1, 17, 11, leaf);
  b(-13, 10, 12, -9, 14, 16, ripe);
  b(-7, 8, 12, -4, 11, 15, ripe);

  // The second spray spills forward, then lifts at the outer edge.
  b(0, 11, 0, 13, 18, 9, bottle);
  b(2, 14, 9, 9, 19, 13, leaf);
  b(5, 18, 0, 16, 21, 7, leaf);
  b(10, 15, 9, 14, 19, 13, ripe);

  // Taller back cane with a sunlit tip turned into the gap.
  b(-9, 14, -12, 7, 22, 0, bottle);
  b(-12, 17, -9, -9, 24, -1, leaf);
  b(-9, 22, -10, 5, 25, -3, leaf);
  b(-1, 25, -6, 5, 28, 0, tip);
  b(-8, 19, -16, -4, 23, -12, ripe);
  b(7, 18, -12, 11, 22, -8, ripe);
  b(-5, 20, 0, -1, 24, 4, ripe);

  return assemble([0, 0], { detail: { s } });
}

export default { id: 'berry', build };
