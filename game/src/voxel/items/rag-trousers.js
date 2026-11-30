// Rope-tied Trousers (legs, common): faded grey rag cloth, cut off raggedly at the calf. Knee patches and the rope tie
// are in front; the back has one seat patch. Worn on both legs and the hips (the waist under the tunic).
import { boneFrame, sdBox, grow } from '../body/space.js';
import { pelvis } from '../body/anatomy.js';
import { RAG, RAG_D, BLUE, RED, THREAD, ROPE, ROPE_D } from '../body/rags.js';

// a straight tube, cut off raggedly at the calf: front 1 voxel lower than the back, and a notch in the middle of the front
const legCloth = (s) => { const box = sdBox(s * 3.5, 10.5, 0, 3.5, 5.5, 4, 1.4); return (x, y, z) => Math.max(box(x, y, z), (z > 0 ? 5 : 6) - y); };
function patch(f, g, mat, x0, y0, x1, y1, z) {
  for (let x = x0; x < x1; x++) for (let y = y0; y < y1; y++) {
    const stitch = (x === x0 || x === x1 - 1) && (y === y0 || y === y1 - 1); // a thread stitch in each corner
    f.dot(g, stitch ? THREAD : mat, x + 0.5, y + 0.5, z + 0.5);
  }
}
const legGrid = (bone, s) => () => {
  const f = boneFrame(bone), g = f.grid(), c = legCloth(s);
  f.fillWhere(g, RAG, (x, y, z) => c(x, y, z) <= 0);
  if (s < 0) patch(f, g, BLUE, -5, 6, -1, 10, 4);   // right knee, front
  else patch(f, g, RED, 2, 7, 5, 10, 4);            // left knee, front
  if (s > 0) patch(f, g, RED, 1, 6, 4, 10, -5);     // seat patch on the left thigh, back
  // the rope tie: a knot and a loose end hanging from the waist
  f.dot(g, ROPE, s * 0.5, 10.5, 4.5); f.dot(g, ROPE_D, s * 0.5, 9.5, 4.5); f.dot(g, ROPE, s * 0.5, 8.5, 4.5);
  return g;
};
function hipsGrid() {
  const f = boneFrame('hips'), g = f.grid(), p = grow(pelvis, 0.6);
  f.fillWhere(g, RAG, (x, y, z) => p(x, y, z) <= 0);
  return g;
}
export default { id: 'rag-trousers', worn: { legR: legGrid('legR', -1), legL: legGrid('legL', 1), hips: hipsGrid } };
