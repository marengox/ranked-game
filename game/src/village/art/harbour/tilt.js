// Fisher's awning — a sailcloth lean-to, open toward the quay (+Z).
import { sculpt, assemble } from '../../../home/art/lib/furniture-b.js';

export function build() {
  const s = sculpt(-50, 0, -33, 50, 105, 32);
  const { box } = s;
  const oak = '#734435', cedar = '#b67846', sap = '#edb264';
  const rust = '#963b2d', ochre = '#e18721', honey = '#ffc340', flax = '#ffedbb';

  // Rear uprights double as table legs. The knees carry the forward spar.
  for (const x of [-39, 39]) {
    box(x-3, 0, -25, x+3, 96, -18, oak);
    box(x-3, 0, 16, x+3, 26, 23, oak);
    box(x-4, 22, -26, x+4, 28, 25, cedar);
    box(x-3, 28, -23, x+3, 92, -18, cedar);
    for (let i = 0; i < 9; i++) {
      const z = -18 + 5*i, y = 42 + 4*i;
      box(x-2, y, z, x+2, Math.min(y+9, 76), z+5, oak);
    }
    box(x-4, 42, -26, x+4, 47, -17, sap);
  }
  box(-46, 91, -26, 46, 97, -20, oak);
  box(-48, 70, 20, 48, 76, 27, oak);

  // Daylight between the planks and under the apron.
  box(-38, 20, 17, 38, 28, 23, oak);
  box(-34, 21, 22, 34, 26, 24, cedar);
  for (const z of [-16, -5, 6, 17]) {
    box(-46, 28, z, 46, 32, z+9, z === -5 ? cedar : sap);
  }

  // Small enamel scale, with a dial and a shallow clipped-corner brass pan.
  const teal = '#216566', brass = '#cb8131', glint = '#ffe18a';
  box(18, 32, 1, 36, 35, 17, teal);
  box(21, 35, 3, 33, 44, 15, teal);
  box(23, 36, 15, 31, 43, 16, flax);
  box(26, 39, 15, 28, 43, 16, rust);
  box(18, 44, 3, 36, 47, 15, brass);
  box(14, 47, 3, 40, 50, 15, glint);
  box(17, 47, 0, 37, 50, 18, glint);
  box(17, 48, 3, 37, 49, 15, honey);
  box(17, 49, 3, 37, 50, 15, 0);

  // The sail drops steeply from its roll and flattens as it comes under tension.
  // Carry one broad unsullied stripe over the lip and down the second scallop.
  const folds = [
    [-33, -27, 105, honey], [-27, -20, 102, ochre], [-20, -14, 98, ochre],
    [-14, -8, 94, honey], [-8, -1, 90, honey], [-1, 6, 87, honey],
    [6, 14, 84, honey], [14, 23, 82, honey], [23, 32, 81, ochre],
  ];
  for (const [i, [z, end, top, tone]] of folds.entries()) {
    box(-50, top-6, z, 50, top, end, tone);
    box(-30, top-6, z, -10, top, end, flax);
    // Bleached fish mark on the outer face; forked tail toward the stripe.
    const mark = (a, b, near, far, color = flax) => {
      const from = Math.max(z, near), to = Math.min(end, far);
      if (from >= to) return;
      box(a, top-1, from, b, top, to, color);
      // Continue the print down the riser wherever it crosses a fold.
      if (end < far) box(a, folds[i+1][2], end-1, b, top, end, color);
    };
    mark(1, 6, -10, -3);
    mark(1, 6, 5, 12);
    mark(5, 10, -6, 8);
    mark(9, 38, -3, 5);
    mark(14, 34, -7, 9);
    mark(20, 29, -10, 12);
    mark(29, 32, -3, 1, rust);
  }

  // The wind has torn a bite from the last pendant.
  for (const x of [-50, -30, -10, 10, 30]) {
    const cloth = x === -30 ? flax : ochre;
    box(x, 72, 29, x+20, 79, 32, cloth);
    box(x+2, 69, 29, x+18, 72, 32, cloth);
    box(x+5, 66, 29, x+15, 69, 32, x === -30 ? sap : rust);
  }
  box(38, 66, 29, 45, 71, 32, 0);
  box(41, 71, 29, 45, 75, 32, 0);
  box(-50, 79, 29, 50, 81, 32, honey);
  box(-30, 79, 29, -10, 81, 32, flax);

  return assemble([0, 0], { detail: { s } });
}

export default { id: 'tilt', build };
