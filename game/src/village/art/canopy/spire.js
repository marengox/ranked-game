import { sculpt, assemble } from '../../../home/art/lib/furniture-b.js';

export function spire() {
  const s = sculpt(-14, 0, -14, 14, 80, 14);
  const shade = '#264843', deep = '#2b5351', pine = '#356460';
  const blue = '#40706b', bloom = '#50857a', bud = '#799b76';

  // Bark stays visible between the lowest pendants.
  s.box(-2, 0, -2, 2, 32, 2, '#523637');
  s.box(-2, 0, 1, 0, 20, 2, '#805842');
  s.box(-3, 0, -1, -1, 6, 2, '#70483a');
  s.box(1, 0, -2, 3, 4, 1, '#60403a');
  s.box(-1, 32, -1, 2, 68, 2, '#523637');

  // Long skirt. The west arm breaks forward and falls clear of the next tier.
  s.box(-4, 23, -4, 5, 34, 4, shade);
  s.box(-5, 24, -5, 2, 31, 5, deep);
  s.box(-10, 20, -2, -5, 27, 6, pine);
  s.box(-14, 17, 1, -9, 23, 5, deep);
  s.box(-12, 22, 0, -8, 25, 4, bloom);
  s.box(-9, 19, -8, -4, 25, -3, shade);
  s.box(-4, 21, -10, 4, 29, -3, deep);
  s.box(0, 17, -13, 5, 24, -8, pine);
  s.box(3, 23, -7, 9, 31, 2, pine);
  s.box(7, 20, -6, 12, 27, 0, blue);
  s.box(9, 16, -4, 12, 22, 0, deep);
  s.box(3, 19, 0, 9, 26, 7, shade);
  s.box(-4, 21, 3, 4, 29, 9, pine);
  s.box(-6, 16, 7, -1, 24, 12, deep);
  s.box(-3, 23, 7, 3, 27, 10, blue);
  s.box(1, 19, 8, 5, 23, 13, pine);

  // High left elbow; the opposite sweep hangs almost a tier lower.
  s.box(-3, 32, -4, 4, 47, 4, deep);
  s.box(-6, 37, -4, 0, 44, 3, pine);
  s.box(-9, 36, -5, -4, 41, 1, blue);
  s.box(-11, 33, -4, -7, 38, 0, bloom);
  s.box(-6, 34, -8, 2, 41, -3, deep);
  s.box(-5, 32, -11, -1, 37, -7, blue);
  s.box(0, 35, -7, 7, 43, 0, pine);
  s.box(4, 30, -10, 9, 38, -5, deep);
  s.box(3, 35, -2, 9, 41, 5, blue);
  s.box(7, 31, 1, 11, 38, 7, pine);
  s.box(10, 28, 3, 13, 35, 6, deep);
  s.box(-4, 35, 2, 4, 43, 7, pine);
  s.box(-7, 33, 4, -2, 39, 9, blue);
  s.box(0, 31, 5, 6, 38, 10, deep);
  s.box(2, 28, 8, 5, 34, 12, pine);

  // A shorter, steeper fan with its longest hanging blade to the left.
  s.box(-3, 44, -3, 4, 58, 3, pine);
  s.box(-6, 48, -2, 1, 55, 5, blue);
  s.box(-8, 44, 1, -3, 51, 7, bloom);
  s.box(-10, 41, 3, -7, 47, 6, pine);
  s.box(-6, 46, -6, -1, 53, -1, deep);
  s.box(-7, 43, -8, -4, 49, -4, blue);
  s.box(-1, 48, -7, 5, 55, -2, blue);
  s.box(2, 44, -9, 6, 51, -6, pine);
  s.box(3, 47, -3, 8, 53, 2, bloom);
  s.box(6, 43, -2, 9, 49, 2, blue);
  s.box(-1, 46, 2, 5, 54, 6, pine);
  s.box(1, 42, 5, 5, 49, 9, blue);

  // Tight upper whorl, then a single spike of new growth.
  s.box(-2, 54, -2, 3, 68, 3, blue);
  s.box(-5, 58, -4, 0, 64, 1, bloom);
  s.box(-7, 55, -4, -4, 61, -1, pine);
  s.box(0, 56, -6, 4, 63, -1, pine);
  s.box(2, 57, 0, 6, 65, 4, bloom);
  s.box(4, 54, 2, 7, 60, 5, blue);
  s.box(-4, 55, 2, 1, 62, 6, blue);
  s.box(-2, 64, -1, 1, 72, 3, bloom);
  s.box(-1, 67, -2, 2, 77, 1, blue);
  s.box(-1, 74, -1, 1, 80, 1, bud);

  return assemble([0, 0], { tree: { s } });
}
