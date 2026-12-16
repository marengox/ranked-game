import { sculpt, assemble } from '../../../home/art/lib/furniture-b.js';

export function rowan() {
  const s = sculpt(-16, 0, -13, 16, 39, 14);
  const bark = '#523637', grain = '#805842';
  const shade = '#356344', leaf = '#548944', spring = '#85ad49', lime = '#adca59', tip = '#c5d96a';
  const berry = '#c52e29', scarlet = '#ff5031';

  // A thin kink in the bole, then three forks at different heights.
  s.box(-2, 0, -2, 2, 6, 2, bark);
  s.box(-1, 6, -1, 2, 11, 2, bark);
  s.box(0, 11, -1, 3, 15, 2, bark);
  s.box(1, 4, 1, 2, 14, 2, grain);
  s.box(-1, 15, -2, 2, 21, 1, bark);
  s.box(-3, 21, -3, 0, 25, 0, bark);
  s.box(-4, 25, -5, -1, 28, -2, bark);
  s.box(-4, 28, -6, -2, 32, -4, grain);

  // Low spray dipping forward, with fruit hanging beyond the lip.
  s.box(-5, 16, 0, 0, 19, 3, bark);
  s.box(-8, 18, 2, -4, 21, 6, grain);
  s.box(-12, 19, 4, -6, 23, 10, shade);
  s.box(-16, 21, 3, -9, 25, 9, leaf);
  s.box(-13, 22, 1, -4, 26, 10, spring);
  s.box(-11, 21, 9, -5, 25, 13, leaf);
  s.box(-8, 23, 8, -3, 26, 12, spring);
  s.box(-14, 25, 5, -7, 28, 11, lime);
  s.box(-12, 20, 11, -8, 23, 14, berry);
  s.box(-10, 19, 11, -8, 21, 13, berry);
  s.box(-13, 22, 10, -10, 24, 14, scarlet);

  // The outer end of the long fork turns up into the sun.
  s.box(0, 20, -1, 5, 23, 1, bark);
  s.box(4, 22, 0, 9, 25, 3, grain);
  s.box(6, 23, -2, 12, 27, 5, shade);
  s.box(4, 25, -5, 13, 30, 4, leaf);
  s.box(3, 26, 2, 10, 30, 9, spring);
  s.box(9, 25, 1, 16, 30, 7, spring);
  s.box(7, 29, -3, 15, 32, 5, lime);
  s.box(6, 29, 4, 11, 31, 8, lime);
  s.box(10, 32, -1, 14, 33, 4, tip);
  s.box(11, 24, 6, 15, 27, 9, berry);
  s.box(12, 23, 7, 14, 25, 10, scarlet);
  s.box(10, 26, 7, 13, 28, 10, scarlet);

  // Broad rear crown. Leave daylight either side of the leading stem.
  s.box(-8, 29, -9, 0, 34, -2, shade);
  s.box(-12, 31, -8, -5, 35, -1, leaf);
  s.box(-9, 32, -12, 2, 37, -3, spring);
  s.box(-4, 31, -10, 5, 35, -4, leaf);
  s.box(-7, 32, -4, 2, 36, 2, spring);
  s.box(-10, 35, -8, -3, 38, 0, lime);
  s.box(-4, 35, -13, 3, 38, -5, lime);
  s.box(-6, 37, -9, 0, 39, -3, tip);

  return assemble([0, 0], { tree: { s } });
}
