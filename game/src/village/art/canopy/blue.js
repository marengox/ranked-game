import { sculpt, assemble } from '../../../home/art/lib/furniture-b.js';

export function blue() {
  const s = sculpt(-18, 0, -18, 18, 71, 18);
  const shade = '#264843', deep = '#295354', blue = '#326264';
  const pine = '#407064', sea = '#4c7e75', sage = '#62947d', chalk = '#96b69a';

  // Fluted foot, with a warm split up the sunward edge.
  s.box(-2, 0, -2, 2, 26, 2, '#523637');
  s.box(-3, 0, -1, 0, 9, 2, '#674339');
  s.box(0, 0, -2, 3, 6, 1, '#704a3c');
  s.box(0, 0, 1, 2, 18, 2, '#805842');

  // Skirt. The two longest sweeps fall past one another on the diagonal.
  s.box(-8, 23, -7, 8, 37, 8, shade);
  s.box(-13, 21, -5, -6, 30, 7, deep);
  s.box(-16, 18, -2, -10, 26, 5, blue);
  s.box(-18, 21, 0, -15, 28, 5, pine);
  s.box(-18, 27, 1, -15, 30, 5, chalk);
  s.box(-13, 16, 6, -7, 24, 12, deep);
  s.box(-10, 22, 4, -3, 28, 14, blue);
  s.box(-7, 20, 13, -2, 25, 17, sea);
  s.box(-10, 27, 1, -1, 32, 10, pine);

  // Leave sky under the front fork and between the two rear tails.
  s.box(2, 24, 3, 11, 31, 12, blue);
  s.box(5, 20, 8, 10, 26, 15, pine);
  s.box(7, 23, -5, 14, 29, 5, pine);
  s.box(11, 21, -9, 17, 26, 0, blue);
  s.box(9, 17, -11, 14, 23, -5, deep);
  s.box(2, 21, -13, 11, 28, -5, deep);
  s.box(0, 19, -18, 6, 25, -11, blue);
  s.box(-6, 26, -11, 6, 32, -3, pine);
  s.box(-12, 23, -13, -5, 29, -6, blue);
  s.box(-11, 27, -14, -7, 31, -10, sage);

  // Heavy shoulder rolls to the right, above the first recessed band.
  s.box(-6, 35, -6, 7, 49, 6, deep);
  s.box(4, 35, -7, 12, 42, 6, blue);
  s.box(9, 33, 0, 15, 39, 8, pine);
  s.box(13, 36, 2, 17, 42, 6, sea);
  s.box(14, 41, 2, 17, 44, 5, chalk);
  s.box(2, 39, -3, 10, 45, 6, pine);
  s.box(-2, 35, 4, 8, 42, 10, pine);
  s.box(1, 33, 9, 6, 39, 14, blue);
  s.box(-8, 38, 3, 1, 44, 9, sea);
  s.box(-12, 36, -4, -5, 42, 6, blue);
  s.box(-14, 34, -8, -8, 39, -1, deep);
  s.box(-9, 36, -11, -2, 43, -4, pine);
  s.box(-5, 34, -14, 2, 39, -8, blue);
  s.box(2, 37, -10, 9, 44, -4, sea);
  s.box(-5, 42, -6, 5, 46, 5, pine);

  // Shorter, higher fans swing back across the trunk.
  s.box(-3, 47, -5, 6, 60, 4, deep);
  s.box(-8, 48, -6, 1, 54, 4, blue);
  s.box(-11, 46, 0, -5, 51, 7, sea);
  s.box(-11, 50, 3, -8, 54, 7, sage);
  s.box(-10, 48, -9, -5, 52, -3, pine);
  s.box(-4, 49, 2, 5, 55, 8, pine);
  s.box(-2, 47, 6, 2, 52, 11, sea);
  s.box(4, 48, -3, 9, 54, 5, blue);
  s.box(7, 46, -7, 12, 51, 0, pine);
  s.box(1, 49, -10, 8, 55, -4, sea);
  s.box(3, 53, -11, 6, 57, -8, chalk);
  s.box(-4, 53, -5, 5, 57, 5, sea);

  // Bent leader, feathered on one side.
  s.box(-2, 59, -5, 5, 64, 3, pine);
  s.box(-5, 58, -4, 1, 61, 1, blue);
  s.box(3, 58, -1, 8, 62, 4, sea);
  s.box(0, 60, 2, 4, 64, 6, sage);
  s.box(0, 62, -7, 5, 66, -1, sea);
  s.box(1, 64, -4, 5, 68, 0, pine);
  s.box(3, 67, -4, 5, 71, -2, sage);

  return assemble([0, 0], { tree: { s } });
}
