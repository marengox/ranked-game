import { sculpt, assemble } from '../../../home/art/lib/furniture-b.js';

export function aspen() {
  const s = sculpt(-12, 0, -11, 14, 62, 11);
  const scar = '#523637', twig = '#805842', ash = '#a79988', silver = '#e2dbc3';
  const shade = '#355d40', olive = '#628948', leaf = '#88ac50', lime = '#aecf59', honey = '#dacd65';

  // Pale paper curling round the darker side of the stem.
  s.box(-2,  0, -2,  2, 13,  2, ash);
  s.box(-2,  2, -1,  1, 13,  2, silver);
  s.box(-2, 13, -1,  1, 32,  2, silver);
  s.box(-1, 32, -1,  1, 49,  1, ash);
  s.box(-2,  5,  1,  0,  6,  2, scar);
  s.box( 0, 11,  0,  2, 12,  2, scar);
  s.box(-2, 17, -1, -1, 19,  1, scar);
  s.box(-1, 25,  1,  1, 26,  2, scar);

  // One small pendant clear of the crown.
  s.box( 1, 20,  0,  6, 22,  2, scar);
  s.box( 5, 22,  1, 11, 23,  3, twig);
  s.box( 9, 19,  1, 13, 23,  6, olive);
  s.box(11, 17,  4, 14, 21,  7, leaf);
  s.box( 8, 23,  2, 12, 26,  6, lime);

  // The forward fork curves back in, framing a window beside the trunk.
  s.box(-8, 27,  0, -2, 29,  2, twig);
  s.box(-10,26, -2, -5, 32,  4, shade);
  s.box(-12,29,  1, -8, 35,  6, leaf);
  s.box(-9, 32, -3, -5, 37,  5, olive);
  s.box(-9, 31,  5, -5, 36,  9, lime);
  s.box(-8, 29,  9, -5, 33, 11, honey);
  s.box(-8, 37, -1,  0, 41,  4, leaf);
  s.box(-10,38,  2, -6, 43,  6, lime);

  // Tall far spray, with the light breaking along its outside edge.
  s.box( 0, 31, -3,  6, 33, -1, twig);
  s.box( 4, 30, -7,  9, 36, -1, shade);
  s.box( 3, 34,-11,  8, 39, -6, leaf);
  s.box( 7, 36, -7, 12, 42, -2, lime);
  s.box( 5, 36, -2, 10, 40,  2, olive);
  s.box( 4, 40, -5,  8, 46,  1, leaf);
  s.box( 8, 42, -6, 11, 45, -3, honey);

  // Two overlapping shoulders taper into a wind-bent tip.
  s.box(-4, 39, -6,  4, 47,  1, olive);
  s.box(-8, 43, -9, -3, 49, -4, leaf);
  s.box(-7, 49, -8, -4, 52, -3, honey);
  s.box( 0, 43,  1,  6, 49,  7, leaf);
  s.box( 4, 41,  5,  8, 46,  9, lime);
  s.box(-3, 46,  4,  2, 52,  8, lime);
  s.box(-5, 47, -3,  3, 55,  4, leaf);
  s.box(-8, 48,  0, -5, 53,  5, lime);
  s.box( 3, 50, -5,  7, 56,  1, lime);
  s.box(-3, 55, -4,  4, 59,  3, lime);
  s.box(-4, 53,  3,  0, 57,  6, honey);
  s.box( 0, 59, -3,  4, 62,  1, honey);

  return assemble([0, 0], { tree: { s } });
}
