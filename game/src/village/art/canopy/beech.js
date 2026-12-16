import { sculpt, assemble } from '../../../home/art/lib/furniture-b.js';

export function beech() {
  const s = sculpt(-20, 0, -16, 20, 54, 16);
  const bark = '#523637', ridge = '#805842', split = '#ba855a';
  const wine = '#652538', claret = '#892f3c', madder = '#ad3f39';
  const copper = '#cc5936', persimmon = '#ed773b', sun = '#f6a44e';

  // A fluted foot and a long warm seam turning round the right side.
  s.box(-2, 0, -2, 2, 18, 2, bark);
  s.box(-3, 0, -1, -2, 7, 2, ridge);
  s.box(0, 0, 2, 2, 12, 3, ridge);
  s.box(-1, 18, -2, 3, 27, 2, bark);
  s.box(1, 10, -2, 3, 23, 2, ridge);

  // The lost limb has torn downwards.
  s.box(3, 18, -1, 7, 21, 2, bark);
  s.box(7, 17, -1, 9, 20, 2, ridge);
  s.box(8, 16, 0, 10, 18, 2, split);

  // First sweep, low and well forward of the crown.
  s.box(-5, 20, 0, 0, 24, 5, ridge);
  s.box(-9, 23, 3, -3, 27, 7, bark);
  s.box(-14, 24, 4, -5, 31, 12, wine);
  s.box(-18, 27, 1, -3, 35, 10, claret);
  s.box(-16, 27, 10, -7, 33, 15, madder);
  s.box(-20, 29, 5, -13, 34, 12, madder);
  s.box(-13, 31, 8, -1, 35, 13, copper);
  s.box(-16, 33, 12, -8, 35, 16, persimmon);
  s.box(-15, 35, 3, -5, 38, 10, copper);
  s.box(-18, 34, 5, -12, 36, 9, persimmon);

  // Curl behind the bole and out to the right. Leave sky inside the fork.
  s.box(-1, 27, -4, 3, 32, 0, bark);
  s.box(3, 28, -4, 8, 32, -1, ridge);
  s.box(6, 31, -5, 10, 36, -2, bark);
  s.box(7, 31, -7, 16, 38, 2, wine);
  s.box(5, 34, -9, 18, 41, 4, claret);
  s.box(10, 36, -13, 17, 44, -5, madder);
  s.box(10, 36, -3, 20, 42, 4, madder);
  s.box(9, 38, 3, 17, 43, 8, copper);
  s.box(14, 42, -3, 20, 44, 4, persimmon);
  s.box(6, 41, -8, 15, 45, -1, copper);
  s.box(8, 45, -6, 13, 46, 0, sun);

  // The leader rolls back left; the brightest fans tip forward again.
  s.box(-5, 31, -5, 0, 35, -1, ridge);
  s.box(-8, 34, -7, -4, 40, -3, bark);
  s.box(-13, 37, -10, -4, 44, 0, wine);
  s.box(-16, 40, -12, -9, 48, -2, claret);
  s.box(-12, 41, -13, 0, 50, 2, madder);
  s.box(-9, 40, 0, -2, 46, 6, claret);
  s.box(-10, 43, -16, -2, 49, -10, claret);
  s.box(-18, 44, -8, -11, 48, 0, madder);
  s.box(-6, 45, -9, 4, 51, -1, copper);
  s.box(-12, 46, 1, -3, 50, 5, copper);
  s.box(-5, 48, -1, 2, 51, 4, persimmon);
  s.box(-14, 48, -11, -6, 52, -2, copper);
  s.box(-9, 50, -10, 1, 54, -2, persimmon);
  s.box(-9, 52, -5, -2, 54, -1, sun);

  return assemble([0, 0], { tree: { s } });
}
