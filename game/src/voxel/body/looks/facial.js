// Facial hair, in the hair's colour, painted on the skull's surface (flat) or one or two voxels proud of it. Cells are
// [column, row] for the left half (the right mirrors); the mouth's cells (row 28 x -1..1, the corners at row 29 x +-2) are
// never covered by a beard, except by a moustache's row. Drawn after the face, before the eyewear.
import { facePaint, frontZ, f } from './surface.js';
import { set } from '../../engine.js';

const MOUTH = new Set(['0,28', '1,28', '-1,28', '2,29', '-2,29']);
const free = (c, r) => !MOUTH.has(c + ',' + r);
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const rect = (c0, c1, r0, r1) => range(r0, r1).flatMap((r) => range(c0, c1).map((c) => [c, r]));

// each style: a list of [cells, proud] layers; cells hold the left half and the centre column (mirrored by the painter)
const STYLES = {
  none: [],
  // a shadow of hair over the jaw, chin and upper lip (flat, in a mix of skin and hair)
  stubble: { flat: true, layers: [[[...rect(0, 6, 26, 27), ...rect(0, 7, 28, 28), ...rect(0, 8, 29, 29), ...rect(0, 2, 30, 30)], 0]] },
  // Ben's goatee: a moustache over the smile and a tuft under it (the original, flat)
  goatee: { layers: [[[[0, 29], [1, 29], [2, 29], [0, 27], [1, 27], [0, 26]], 0]] },
  // a moustache over the mouth, one voxel proud, and the row under the nose
  moustache: { layers: [[[[0, 29], [1, 29], [2, 29], [3, 29], [1, 30], [2, 30]], 1]] },
  // a short beard: chin and jaw, one voxel proud, round the mouth; sideburns up to the ears
  'short-beard': { layers: [[[...rect(0, 5, 26, 27), ...rect(2, 6, 28, 28), ...rect(3, 7, 29, 29), ...rect(7, 9, 28, 31)], 1], [[...rect(0, 2, 29, 29)], 1]] },
  // a full beard: to the cheeks, two voxels at the chin, hanging below it, with a moustache
  'full-beard': { layers: [[[...rect(0, 6, 26, 27), ...rect(2, 7, 28, 28), ...rect(3, 8, 29, 30), ...rect(5, 9, 31, 33)], 1], [[...rect(0, 4, 26, 27)], 2], [[...rect(0, 3, 29, 29), [1, 30], [2, 30]], 1], [[...rect(0, 4, 24, 25)], 1]] },
  // a thin line along the jaw from the chin up to the sideburns
  'chin-strap': { flat: true, layers: [[[...rect(0, 5, 26, 26), [6, 27], [7, 27], [7, 28], [8, 28], [8, 29], [9, 29], ...rect(9, 9, 30, 33)], 0]] },
  // a wide moustache with the ends turned up
  handlebar: { layers: [[[[0, 29], [1, 29], [2, 29], [3, 29], [4, 29], [1, 30], [2, 30], [5, 30], [5, 31], [6, 31]], 1]] },
};
export const FACIAL_IDS = Object.freeze(Object.keys(STYLES));

export function paintFacial(g, style, { hair, stubble }) {
  const st = STYLES[style];
  if (!st || Array.isArray(st)) return;
  const mat = st.flat && style === 'stubble' ? stubble : hair;
  for (const [cells, proud] of st.layers) for (const [c, r] of cells) {
    if (!free(c, r) && !(style === 'moustache' || style === 'handlebar' || style === 'goatee')) continue;
    for (const x of c === 0 ? [0] : [c, -c]) {
      if (r >= 26) facePaint(g, x, r, mat, proud);
      else { const z = frontZ(x, 26); if (z >= 0) set(g, Math.floor(x - f().offset[0]), r - f().offset[1], z + proud, mat); }
    }
  }
}
