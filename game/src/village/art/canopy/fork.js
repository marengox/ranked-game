import { sculpt, assemble } from '../../../home/art/lib/furniture-b.js';

export function fork() {
  const s = sculpt(-17, 0, -13, 19, 54, 13);
  const bark = '#523637', heart = '#805842', snag = '#B09577';
  const deep = '#264843', pine = '#335B50', sage = '#407064', sun = '#6B9068', bud = '#95AC6C';

  // The old bole braces into the wind before it forks.
  s.box(-2, 0, -2, 2, 12, 2, bark);
  s.box(-3, 0, -1, -2, 6, 2, heart);
  s.box(0, 0, 2, 2, 4, 3, heart);
  s.box(-3, 12, -2, 1, 19, 2, bark);
  s.box(-2, 6, 1, 0, 18, 2, heart);
  s.box(-5, 19, -2, -1, 24, 2, bark);
  s.box(-7, 24, -2, -3, 31, 2, bark);
  s.box(-5, 21, 1, -3, 28, 2, heart);
  s.box(-8, 17, 0, -3, 19, 2, heart);
  s.box(-9, 16, 0, -7, 18, 2, snag);

  // Low, forward sweep. The two ends of the fan catch different light.
  s.box(-2, 19, 0, 4, 21, 3, heart);
  s.box(2, 20, 2, 8, 23, 6, bark);
  s.box(5, 19, 4, 10, 23, 9, deep);
  s.box(3, 22, 1, 12, 26, 8, pine);
  s.box(8, 21, 7, 16, 24, 11, sage);
  s.box(12, 23, 6, 18, 25, 9, sun);
  s.box(1, 24, 3, 7, 27, 10, sage);
  s.box(5, 26, 1, 13, 28, 6, sun);

  // A cropped shoulder on the windward side.
  s.box(-11, 25, 0, -7, 28, 4, heart);
  s.box(-14, 27, 2, -9, 30, 6, bark);
  s.box(-16, 28, 1, -11, 32, 8, deep);
  s.box(-17, 31, 4, -10, 34, 10, pine);
  s.box(-13, 30, 8, -7, 33, 13, sage);
  s.box(-15, 34, 3, -8, 36, 8, sage);
  s.box(-10, 33, 9, -4, 35, 12, sun);

  // Shorter leader kicks back and away, leaving the crotch open.
  s.box(-4, 27, -4, 1, 31, 0, heart);
  s.box(-1, 30, -6, 4, 34, -2, bark);
  s.box(2, 33, -7, 7, 36, -4, heart);
  s.box(5, 35, -7, 8, 40, -4, bark);
  s.box(7, 39, -6, 10, 43, -4, heart);
  s.box(9, 42, -6, 11, 46, -4, snag);
  s.box(4, 32, -10, 10, 35, -6, deep);
  s.box(7, 33, -13, 15, 36, -8, pine);
  s.box(12, 35, -12, 18, 37, -9, sage);
  s.box(7, 37, -6, 13, 40, 0, deep);
  s.box(6, 39, -9, 15, 42, -3, pine);
  s.box(11, 38, -3, 19, 41, 1, sage);
  s.box(14, 41, -5, 18, 43, -1, sun);
  s.box(10, 42, -9, 15, 44, -5, sage);

  // Taller spar, with a broken spur and a stripped tip above the last sail.
  s.box(-9, 31, 0, -6, 36, 4, heart);
  s.box(-11, 35, 2, -8, 41, 5, bark);
  s.box(-13, 39, 3, -10, 46, 6, heart);
  s.box(-16, 39, 3, -13, 41, 5, snag);
  s.box(-12, 45, 2, -9, 50, 5, bark);
  s.box(-10, 49, 2, -7, 52, 4, heart);
  s.box(-8, 51, 2, -6, 54, 4, snag);
  s.box(-11, 41, 4, -6, 45, 9, deep);
  s.box(-9, 43, 6, -2, 46, 11, pine);
  s.box(-6, 45, 7, 2, 47, 10, sage);
  s.box(-15, 44, 0, -10, 48, 6, deep);
  s.box(-13, 46, -3, -5, 50, 4, pine);
  s.box(-12, 47, 4, -5, 50, 8, sage);
  s.box(-7, 47, -1, 1, 51, 5, sage);
  s.box(-2, 48, -3, 5, 50, 1, sun);
  s.box(-11, 50, -1, -6, 52, 3, sun);
  s.box(-5, 51, 1, 1, 52, 4, bud);

  return assemble([0, 0], { tree: { s } });
}
