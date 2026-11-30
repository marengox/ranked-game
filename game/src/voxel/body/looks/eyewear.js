// Eyewear, in the eyewear colour: frames one voxel proud of the face (the lenses are rings the eyes show through, except
// sunglasses and goggles, which are filled), with arms back to the ears. Cells are [column, row] for the LEFT lens (the right
// mirrors); a frame row 32..36 surrounds the eye rows 33..35. Part of the face layer, so a face-hiding item hides it.
import { facePaint } from './surface.js';
import { set } from '../../engine.js';
import { skull, ears } from '../anatomy.js';
import { f } from './surface.js';

const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const ring = (x0, x1, r0, r1) => [...range(x0, x1).flatMap((c) => [[c, r0], [c, r1]]), ...range(r0 + 1, r1 - 1).flatMap((r) => [[x0, r], [x1, r]])];
const fillRect = (x0, x1, r0, r1) => range(r0, r1).flatMap((r) => range(x0, x1).map((c) => [c, r]));
const ARMS = [[7, 35], [8, 35], [9, 35]];
const ARMS_FAR = [[8, 35], [9, 35]];
const DARK = '#17131f', GLINT = '#6a5f86', AMBER = '#7a5a2e';

// frame: the frame cells; bridge: cells on the centre line / both sides; arms; fill: [cells, material] of lenses
const STYLES = {
  none: null,
  // the original: round gold rings with cut corners, a bridge and arms
  round: { frame: [[2, 36], [3, 36], [4, 36], [5, 36], [1, 35], [6, 35], [1, 34], [6, 34], [1, 33], [6, 33], [2, 32], [3, 32], [4, 32], [5, 32]], bridge: [[0, 35]], arms: ARMS },
  square: { frame: ring(2, 6, 32, 36), bridge: [[0, 35], [1, 35]], arms: ARMS_FAR },
  rectangle: { frame: ring(1, 7, 32, 36), bridge: [[0, 35]], arms: [[8, 35], [9, 35]] },
  // aviators: amber lenses, wide at the top and narrowing to the bottom, a double bridge
  aviator: { frame: [...range(1, 7).map((c) => [c, 36]), [1, 35], [7, 35], [1, 34], [7, 34], [2, 33], [6, 33], [3, 32], [4, 32], [5, 32]], bridge: [[0, 36], [0, 34]], arms: ARMS_FAR, fill: [[...fillRect(2, 6, 34, 35), ...fillRect(3, 5, 33, 33)], AMBER], glint: [2, 35], glintMat: '#d8b070' },
  // sunglasses: dark filled lenses in a frame, with a glint
  sunglasses: { frame: ring(1, 7, 32, 36), bridge: [[0, 35], [0, 36]], arms: ARMS_FAR, fill: [fillRect(2, 6, 33, 35), DARK], glint: [2, 35] },
  // goggles: round filled lenses, a thick frame, and a strap round the head
  goggles: { frame: [...ring(1, 7, 32, 36)], bridge: [[0, 35], [0, 34], [0, 33]], arms: [], fill: [fillRect(2, 6, 33, 35), 'lens'], strap: true },
  // a monocle on his left eye, with a chain down the cheek
  monocle: { frame: [[2, 36], [3, 36], [4, 36], [5, 36], [1, 35], [6, 35], [1, 34], [6, 34], [1, 33], [6, 33], [2, 32], [3, 32], [4, 32], [5, 32]], single: true, chain: [[7, 32], [7, 31], [8, 30], [8, 29], [8, 28]] },
};
export const EYEWEAR_IDS = Object.freeze(Object.keys(STYLES));

export function paintEyewear(g, style, color) {
  const st = STYLES[style];
  if (!st) return;
  const both = (cells, mat, proud = 1) => { for (const [c, r] of cells) { facePaint(g, c, r, mat, proud); if (!st.single || c === 0) { if (c !== 0) facePaint(g, -c, r, mat, proud); } } };
  if (st.fill) both(...[st.fill[0], st.fill[1], 1]);
  if (st.glint) { facePaint(g, st.glint[0], st.glint[1], st.glintMat ?? GLINT, 1); facePaint(g, -(st.glint[0] + 4), st.glint[1], st.glintMat ?? GLINT, 1); }
  both(st.frame, color);
  if (!st.single) both(st.bridge ?? [], color);
  if (!st.single) both(st.arms ?? [], color);
  if (st.chain) for (const [c, r] of st.chain) facePaint(g, c, r, color, 1);
  if (st.strap) { // the strap: rows 36 and 37 round the head, flush with the hair (it replaces what is there), except the front and the ears
    const fr = f();
    for (let z = 0; z < g.d; z++) for (const row of [36, 37]) for (let x = 0; x < g.w; x++) {
      const [mx, my, mz] = fr.toModel(x + 0.5, row - fr.offset[1] + 0.5, z + 0.5);
      if (skull(mx, my, mz) <= 0 || skull(mx, my, mz) > 2 || ears(mx, my, mz) <= 0) continue;
      if (Math.abs(mx) < 8 && mz > 2) continue; // the front is the lenses' business
      set(g, x, row - fr.offset[1], z, color);
    }
  }
}
