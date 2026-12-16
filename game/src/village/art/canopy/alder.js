import { sculpt, assemble } from '../../../home/art/lib/furniture-b.js';

export function alder() {
  const s = sculpt(-15, 0, -14, 18, 44, 15);
  const bark = '#523637', wood = '#805842', lichen = '#B6BF94';
  const shade = '#244B42', pool = '#306552', leaf = '#40835D', light = '#69A563', tip = '#9EC46E';

  // A straight foot, then the whole weight of the bole goes out over the river.
  s.box(-2, 0, -2, 2, 17, 2, bark);
  s.box(-3, 0, -1, -2, 5, 2, wood);
  s.box(-1, 0, 1, 2, 13, 2, wood);
  s.box(-2, 6, 1, 0, 8, 2, lichen);
  s.box(1, 12, 0, 2, 13, 2, lichen);
  s.box(-1, 16, -2, 5, 20, 2, bark);
  s.box(2, 19, -2, 8, 23, 2, bark);
  s.box(2, 19, 1, 7, 22, 2, wood);
  s.box(5, 22, -2, 10, 27, 2, bark);
  s.box(7, 26, -1, 11, 32, 2, wood);

  // Bank-side fork. Keep the gap above the elbow open to the sky.
  s.box(-2, 20, -3, 4, 23, 0, wood);
  s.box(-5, 22, -4, -1, 27, -1, bark);
  s.box(-7, 26, -4, -3, 29, -1, wood);
  s.box(-11, 26, -8, -4, 32, 2, shade);
  s.box(-14, 29, -6, -5, 35, 4, pool);
  s.box(-15, 25, -2, -11, 32, 3, leaf);
  s.box(-13, 23, 2, -8, 31, 6, pool);
  s.box(-10, 33, -7, -2, 38, 2, leaf);
  s.box(-13, 34, -2, -7, 37, 4, light);
  s.box(-8, 30, -12, 2, 36, -6, pool);
  s.box(-6, 28, -14, -1, 34, -10, leaf);

  // Dark hollow, with the crown rolling up and away from the near sprays.
  s.box(3, 28, -5, 12, 36, 5, shade);
  s.box(-2, 32, -4, 9, 38, 7, pool);
  s.box(9, 33, -9, 16, 38, -2, leaf);
  s.box(12, 31, -12, 17, 36, -6, pool);
  s.box(8, 36, -11, 14, 40, -5, light);
  s.box(-4, 34, -9, 7, 40, 3, leaf);
  s.box(4, 35, -6, 13, 40, 5, leaf);
  s.box(0, 38, 1, 9, 42, 8, light);
  s.box(-2, 39, -7, 6, 43, 2, light);
  s.box(4, 40, -4, 10, 44, 2, tip);

  // Near lobe breaks into two unequal ends.
  s.box(0, 28, 5, 7, 34, 11, shade);
  s.box(-3, 26, 9, 4, 33, 14, pool);
  s.box(-4, 23, 11, -1, 28, 14, leaf);
  s.box(3, 30, 10, 8, 34, 15, leaf);
  s.box(-2, 32, 7, 6, 36, 12, light);

  // The lowest bough hangs clear of the crown at the water's edge.
  s.box(9, 24, 1, 14, 27, 7, bark);
  s.box(10, 23, 4, 16, 29, 10, shade);
  s.box(14, 20, 6, 18, 26, 10, pool);
  s.box(15, 17, 8, 17, 22, 11, leaf);
  s.box(10, 21, 9, 13, 27, 13, leaf);
  s.box(11, 26, 7, 17, 29, 11, leaf);
  s.box(9, 28, 5, 14, 31, 9, light);

  return assemble([0, 0], { tree: { s } });
}
