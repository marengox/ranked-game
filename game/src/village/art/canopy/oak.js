import { sculpt, assemble } from '../../../home/art/lib/furniture-b.js';

export function oak() {
  const s = sculpt(-23, 0, -21, 23, 49, 21);
  const bark = '#523637', ridge = '#805842';
  const hem = '#294C3A', shade = '#366342', leaf = '#437A46';
  const moss = '#588C47', light = '#719C4E', sun = '#9DBE5B';

  // A fluted foot narrows into a leftward kink, then doubles back at the fork.
  s.box(-2, 0, -2, 2, 9, 2, bark);
  s.box(-3, 0, -2, -1, 5, 2, ridge);
  s.box(0, 0, 1, 2, 9, 3, ridge);
  s.box(-3, 9, -2, 1, 19, 2, bark);
  s.box(-2, 9, 1, 0, 17, 2, ridge);
  s.box(-1, 18, -3, 4, 25, 2, bark);

  // The heavy low arm turns forward, well clear of the upper canopy.
  s.box(-8, 16, -1, -2, 20, 3, ridge);
  s.box(-14, 19, 0, -6, 22, 4, bark);
  s.box(-15, 21, 2, -11, 25, 6, ridge);
  s.box(-21, 22, 1, -10, 26, 12, hem);
  s.box(-23, 25, -1, -9, 31, 13, leaf);
  s.box(-19, 24, 10, -12, 29, 16, shade);
  s.box(-20, 31, 1, -12, 33, 11, light);

  // Three higher limbs fan out at different depths.
  s.box(2, 22, -4, 10, 26, 0, ridge);
  s.box(7, 25, -4, 12, 31, 1, bark);
  s.box(-4, 24, -3, 1, 31, 1, ridge);
  s.box(-6, 29, -4, -2, 35, 2, bark);
  s.box(-2, 26, 1, 2, 29, 10, bark);
  s.box(0, 28, 8, 4, 34, 12, ridge);

  // Back shoulders. Keep a wedge of daylight above the low arm.
  s.box(-17, 34, -14, -5, 39, 1, hem);
  s.box(-19, 37, -16, -4, 43, 3, leaf);
  s.box(-21, 36, -8, -12, 41, 5, shade);
  s.box(-16, 43, -11, -5, 46, 1, light);
  s.box(5, 29, -16, 16, 35, -3, hem);
  s.box(3, 32, -18, 18, 40, 0, shade);
  s.box(6, 35, -21, 14, 40, -16, leaf);
  s.box(3, 40, -15, 14, 44, -5, moss);

  // The right edge droops, with a shorter sunlit turn at the front.
  s.box(11, 27, 0, 20, 32, 12, hem);
  s.box(8, 31, -3, 23, 37, 11, leaf);
  s.box(14, 34, 7, 21, 39, 15, moss);
  s.box(10, 37, -1, 19, 41, 9, light);

  // Broad crown, broken into offset planes instead of concentric tiers.
  s.box(-9, 32, -7, 8, 37, 9, hem);
  s.box(-11, 37, -9, 11, 45, 10, moss);
  s.box(-15, 39, 1, -7, 44, 10, leaf);
  s.box(-6, 45, -6, 9, 48, 8, light);
  s.box(-9, 44, -3, 1, 49, 5, light);
  s.box(-6, 47, 1, 0, 49, 6, sun);
  s.box(5, 42, 5, 12, 46, 11, light);

  s.box(-6, 30, 7, 6, 35, 18, hem);
  s.box(-9, 34, 5, 7, 41, 19, leaf);
  s.box(-4, 36, 18, 4, 40, 21, moss);
  s.box(-7, 41, 6, 6, 44, 15, light);
  s.box(-9, 39, 12, -3, 42, 17, moss);

  return assemble([0, 0], { tree: { s } });
}
