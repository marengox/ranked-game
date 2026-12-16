import { sculpt, assemble } from '../../../home/art/lib/furniture-b.js';

export function build() {
  const s = sculpt(-10, 0, -8, 12, 23, 7), b = s.box;
  const olive = '#748438', lime = '#abc84c';
  const straw = '#c99a43', grain = '#efb94e', chaff = '#ffe18b';

  // The long straw bends above a folded pair of broad leaves.
  b(-10, 0, -3, -6, 5, 1, olive);
  b(-6, 2, -3, -3, 7, 0, lime);
  b(-8, 0, -8, -5, 3, -5, lime);
  b(-8, 0, -5, -6, 11, -3, straw);
  b(-6, 9, -5, -4, 20, -3, straw);

  // Leave air below the pale crown, with one heavy spikelet hanging low.
  b(-4, 14, -5, -1, 18, -2, grain);
  b(-5, 20, -6, -1, 23, -3, chaff);
  b(-1, 19, -6, 2, 22, -4, grain);

  // Shorter foreground spray swept farther downwind.
  b(-1, 0, -1, 4, 4, 2, olive);
  b(2, 0, 4, 6, 6, 7, lime);
  b(2, 0, 2, 4, 9, 4, straw);
  b(4, 7, 2, 6, 15, 4, straw);
  b(6, 11, 1, 8, 14, 4, grain);
  b(4, 15, 2, 9, 18, 5, grain);
  b(9, 14, 2, 12, 17, 5, chaff);

  return assemble([0, 0], { detail: { s } });
}

export default { id: 'oat', build };
