import { sculpt, assemble } from '../../../home/art/lib/furniture-b.js';

export function build() {
  const s = sculpt(-12, 0, -8, 12, 22, 11);
  const tar = '#273549', iron = '#485D70', red = '#D94735';
  const hemp = '#F9BB50', flax = '#F7DDA1';

  // Broad clipped iron lips, with a painted crown on the taller bitt.
  for (const [x, h] of [[-10, 16], [3, 13]]) {
    s.box(x, 0, -6, x + 7, h, 2, tar);
    s.box(x - 2, h, -6, x + 9, h + 3, 2, iron);
    s.box(x, h, -8, x + 7, h + 3, 4, iron);
  }
  s.box(-11, 19, -5, -2, 22, 1, red);
  s.box(-10, 19, -7, -3, 22, 3, red);

  // Two turns around the pair, open between the posts.
  for (const [y, rope] of [[6, hemp], [8, flax]]) {
    s.box(-11, y, -8, 11, y + 2, -6, rope);
    s.box(-11, y, 2, 11, y + 2, 4, rope);
    s.box(-12, y, -7, -10, y + 2, 3, rope);
    s.box(10, y, -7, 12, y + 2, 3, rope);
  }

  // The hitch slips forward into a loose end curling along the deck.
  s.box(-3, 5, 1, 0, 11, 6, '#CB773B');
  s.box(-2, 3, 4, 1, 8, 7, flax);
  s.box(-1, 0, 5, 2, 4, 8, flax);
  s.box(1, 0, 7, 4, 3, 10, flax);
  s.box(4, 0, 8, 8, 3, 11, hemp);

  return assemble([0, 0], { detail: { s } });
}

export default { id: 'bitts', build };
