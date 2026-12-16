import { sculpt, assemble } from '../../../home/art/lib/furniture-b.js';

export function rime() {
  const s = sculpt(-13, 0, -10, 12, 49, 11);
  const bark = '#523637', grain = '#805842';
  const deep = '#203C3C', pine = '#264843', fir = '#315B50', sage = '#407064';
  const rim = '#A5B4D0', chalk = '#DADFE1';

  // Buttress and a split of warm bark on the exposed stem.
  s.box(-2,  0, -2,  2,  6,  2, bark);
  s.box(-2,  5, -1,  1, 16,  2, bark);
  s.box(-1, 15, -1,  1, 34,  1, bark);
  s.box( 1,  0, -1,  3,  3,  1, grain);
  s.box(-2,  4,  1, -1, 13,  2, grain);
  s.box(-1, 13,  1,  1, 16,  2, grain);

  // The low arm falls toward the viewer, splitting into two hanging planes.
  s.box(-4, 22, -4,  3, 28,  3, deep);
  s.box(-7, 20, -3,  1, 25,  4, pine);
  s.box(-10,18,  0, -4, 22,  6, fir);
  s.box(-13,16,  2, -8, 20,  7, pine);
  s.box(-7, 17,  4, -2, 21,  9, pine);
  s.box(-6, 16,  9, -3, 19, 11, fir);
  s.box( 1, 18, -8,  6, 23,  1, deep);
  s.box( 4, 17, -9,  8, 21, -4, pine);
  s.box( 0, 19,  2,  5, 23,  6, fir);

  s.box(-13,20,  3,-10, 21,  7, rim);
  s.box(-12,20,  3,-10, 21,  6, chalk);
  s.box(-10,22,  1, -7, 23,  6, rim);
  s.box(-10,23,  1, -7, 24,  5, chalk);
  s.box(-7, 21,  6, -3, 22,  9, rim);
  s.box(-7, 21,  6, -4, 22,  8, chalk);
  s.box( 6, 21, -9,  8, 22, -5, rim);

  // A shorter arm turns away, leaving a bite of sky above the low shelf.
  s.box(-3, 27, -7,  3, 32,  0, pine);
  s.box( 1, 24,-10,  6, 28, -4, fir);
  s.box(-8, 26, -4, -2, 30,  0, fir);
  s.box( 0, 28, -4,  6, 34,  4, pine);
  s.box( 4, 26, -5,  9, 31,  2, fir);
  s.box( 8, 25, -6, 12, 29, -1, pine);
  s.box( 1, 24,  2,  6, 29,  8, fir);
  s.box( 4, 23,  6,  7, 27,  9, pine);

  s.box( 1, 28,-10,  5, 29, -7, rim);
  s.box( 2, 28,-10,  5, 29, -8, chalk);
  s.box( 9, 29, -6, 12, 30, -1, rim);
  s.box( 9, 30, -5, 12, 31, -2, chalk);
  s.box( 6, 31, -1,  9, 32,  2, chalk);
  s.box( 1, 29,  5,  6, 30,  8, rim);
  s.box( 2, 30,  5,  6, 31,  8, chalk);

  // Ragged shoulders, then a bare green spire crooked into the wind.
  s.box(-3, 30, -3,  3, 38,  3, deep);
  s.box(-7, 34, -2,  0, 39,  3, fir);
  s.box(-6, 33,  3, -2, 37,  6, pine);
  s.box( 2, 34, -4,  6, 38,  1, fir);
  s.box( 5, 33, -4,  7, 36, -1, pine);
  s.box(-2, 36, -2,  3, 42,  3, fir);
  s.box(-2, 37, -5,  1, 40, -2, sage);
  s.box( 0, 35,  3,  3, 40,  5, sage);
  s.box(-4, 39, -1, -1, 44,  2, pine);
  s.box( 1, 40, -2,  4, 43,  1, sage);
  s.box(-1, 41, -1,  2, 46,  2, pine);
  s.box(-2, 45,  0,  0, 49,  2, sage);

  s.box(-7, 39, -2, -4, 40,  3, rim);
  s.box(-7, 40, -1, -4, 41,  3, chalk);
  s.box(-6, 37,  3, -3, 38,  6, chalk);
  s.box( 4, 38, -2,  6, 39,  0, rim);
  s.box( 3, 38, -4,  6, 39, -2, chalk);

  return assemble([0, 0], { tree: { s } });
}
