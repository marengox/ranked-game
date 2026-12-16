import { sculpt, assemble } from '../../../home/art/lib/furniture-b.js';

export function build() {
  const s = sculpt(-16, 0, -14, 16, 22, 14), b = s.box;
  const shade = '#545B35', olive = '#798139', leaf = '#A6AD3E';
  const sun = '#C8C448', bloom = '#EBA82B';

  // A crooked, low knot runs diagonally between the two shoulders.
  b(-11, 0, -9, -2, 5, 1, shade);
  b(-6, 0, -4, 5, 5, 7, shade);
  b(2, 0, 3, 10, 5, 10, shade);
  b(-9, 5, -5, 10, 10, 6, olive);

  // The back crest hooks downwind. Leave the saddle open all the way to the knot.
  b(-13, 5, -11, -2, 14, -1, olive);
  b(-11, 10, -14, -5, 14, -11, leaf);
  b(-10, 14, -11, 0, 19, -2, leaf);
  b(-6, 16, -6, 0, 19, -1, sun);
  b(-5, 19, -8, -1, 22, -5, bloom);
  b(0, 16, -5, 2, 19, -1, bloom);

  // Shorter forward spray and a low skirt pressed out against the sand.
  b(3, 5, 3, 13, 12, 11, leaf);
  b(6, 12, 3, 15, 16, 9, sun);
  b(12, 16, 5, 16, 18, 8, bloom);
  b(-8, 3, 7, 2, 8, 11, olive);
  b(-4, 8, 7, 2, 11, 14, leaf);

  // Flanking shoots break up the outline end-on.
  b(-16, 4, -5, -9, 9, 4, olive);
  b(-16, 9, -1, -10, 12, 4, leaf);
  b(5, 5, -10, 10, 10, -5, leaf);
  b(8, 10, -10, 13, 13, -7, bloom);

  return assemble([0, 0], { detail: { s } });
}

export default { id: 'gorse', build };
