import { sculpt, assemble } from '../../../home/art/lib/furniture-b.js';

export function larch() {
  const s = sculpt(-18, 0, -18, 18, 61, 18);
  const bark = '#523637', limb = '#805842', buff = '#ae8962', cream = '#e3d1a5';
  const shade = '#627b50', moss = '#94a951', mustard = '#c5b84a', gold = '#dfca60', straw = '#f1de89';

  // A fluted foot and a pale seam that breaks at the branch collars.
  s.box(-2,  0, -2,  2, 13,  2, bark);
  s.box(-3,  0,  0, -2,  6,  2, limb);
  s.box( 1,  0, -2,  3,  4,  0, limb);
  s.box(-1,  0,  1,  1, 10,  2, buff);
  s.box(-1,  6,  1,  0, 17,  2, cream);
  s.box(-1, 13, -2,  2, 31,  1, limb);
  s.box( 1,  9, -1,  2, 26,  1, buff);
  s.box( 0, 19,  0,  1, 30,  1, cream);
  s.box(-1, 31, -1,  1, 53,  1, limb);
  s.box(-1, 32,  0,  0, 43,  1, cream);
  s.box( 0, 40, -1,  1, 50,  0, buff);

  // Low arm: a drooping outer fork and a shorter spray reaching forward.
  s.box(-9, 20, -1, -1, 22,  1, bark);
  s.box(-14,19,  0, -7, 21,  3, limb);
  s.box(-11,20,  3, -9, 22,  9, limb);
  s.box(-16,18, -2,-10, 21,  5, shade);
  s.box(-18,16,  1,-15, 21,  4, moss);
  s.box(-17,21, -3,-12, 23,  3, mustard);
  s.box(-14,21, -6, -8, 25, -2, moss);
  s.box(-12,25, -5, -9, 27, -2, gold);
  s.box(-13,19,  7, -6, 23, 11, moss);
  s.box(-10,22,  5, -5, 25,  9, mustard);
  s.box(-13,18, 10, -9, 21, 13, gold);
  s.box(-8, 25,  6, -5, 27,  8, straw);

  // The long opposite bough lifts off the trunk, then falls away at the back.
  s.box( 2, 27, -2,  8, 29,  0, bark);
  s.box( 6, 28, -4, 14, 30, -1, limb);
  s.box(10, 27, -9, 12, 29, -4, limb);
  s.box( 9, 26, -8, 15, 29, -3, shade);
  s.box( 8, 24,-12, 13, 28, -7, moss);
  s.box(11, 23,-14, 14, 26,-10, mustard);
  s.box(13, 27, -6, 18, 31, -2, mustard);
  s.box(15, 31, -4, 18, 33, -2, straw);
  s.box( 8, 30, -5, 13, 34,  0, moss);
  s.box( 6, 33, -4, 10, 36, -1, gold);
  s.box( 5, 29,  0,  9, 32,  6, moss);
  s.box( 7, 28,  4, 12, 31,  8, mustard);
  s.box( 9, 31,  5, 12, 34,  7, gold);

  // A high fan turned across the lower one. Leave sky between its two lobes.
  s.box(-8, 37, -1, -1, 39,  1, limb);
  s.box(-7, 38, -8, -5, 40, -1, limb);
  s.box(-10,36, -9, -4, 39, -5, shade);
  s.box(-8, 37,-12, -2, 41, -8, moss);
  s.box(-6, 41,-11, -3, 43, -7, mustard);
  s.box(-13,35, -1, -7, 39,  3, moss);
  s.box(-11,39, -3, -5, 42,  2, mustard);
  s.box(-8, 41, -1, -4, 45,  2, gold);
  s.box(-10,38,  3, -6, 41,  7, gold);
  s.box(-12,36,  6, -9, 39,  9, straw);
  s.box(-6, 45,  0, -4, 47,  2, straw);

  // A swept shoulder, then a crooked candle of gold at the very top.
  s.box( 1, 45, -1,  6, 47,  1, limb);
  s.box( 4, 43, -3,  9, 47,  2, moss);
  s.box( 6, 46, -6, 11, 49, -2, mustard);
  s.box( 3, 47, -2,  7, 51,  3, gold);
  s.box( 2, 46,  3,  6, 49,  8, mustard);
  s.box( 4, 44,  7,  7, 47, 10, straw);
  s.box(-2, 51, -3,  4, 55,  2, moss);
  s.box(-6, 49, -4, -2, 53, -1, mustard);
  s.box(-5, 53, -6, -2, 55, -3, gold);
  s.box(-2, 52,  2,  2, 56,  5, gold);
  s.box(-1, 55, -2,  3, 58,  2, mustard);
  s.box( 1, 57, -1,  4, 59,  2, gold);
  s.box( 1, 59,  0,  3, 61,  2, straw);

  return assemble([0, 0], { tree: { s } });
}
