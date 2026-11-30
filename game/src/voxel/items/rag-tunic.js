// Patched Tunic (torso, common): burlap with stitched patches, a torn V collar, ragged hem and sleeves. Front and back
// differ: two patches and the V in front; a spine seam, a stitched yoke and one patch behind. Drab on purpose.
// Worn on the torso (body and patches), the hips (the skirt) and both arms (short ragged sleeves).
import { boneFrame, grow, sdBox, inter, above } from '../body/space.js';
import { neck } from '../body/anatomy.js';
import { BURLAP, BURLAP_D, BLUE, RED, THREAD, tunic, sleeve } from '../body/rags.js';

// The V of the collar: carved from the front, from the neck down to y 21.
const inV = (x, y, z) => z > 3 && y >= 20.9 && Math.abs(x) < (y - 20.9) * 0.62;

// A stitched patch lying on the cloth: cells x0..x1, y0..y1 (model voxel corners), the layer starting at z.
function patch(f, g, mat, x0, y0, x1, y1, z) {
  for (let x = x0; x < x1; x++) for (let y = y0; y < y1; y++) {
    const stitch = (x === x0 || x === x1 - 1) && (y === y0 || y === y1 - 1); // a thread stitch in each corner
    f.dot(g, stitch ? THREAD : mat, x + 0.5, y + 0.5, z + 0.5);
  }
}

function torsoGrid() {
  const f = boneFrame('torso'), g = f.grid();
  f.fillWhere(g, BURLAP, (x, y, z) => tunic(x, y, z) <= 0 && !inV(x, y, z));
  // the collar: a darker frayed rim round the neck hole and along the V
  f.fillWhere(g, BURLAP_D, (x, y, z) => tunic(x, y, z) <= 0 && !inV(x, y, z) && y > 23.9 && grow(neck, 1.9)(x, y, z) <= 0);
  f.fillWhere(g, BURLAP_D, (x, y, z) => tunic(x, y, z) <= 0 && !inV(x, y, z) && z > 3 && inV(x * 0.82, y + 0.9, z));
  // front: a blue patch high on the right of the chest, a red one lower on the left
  patch(f, g, BLUE, -6, 18, -2, 23, 6);
  patch(f, g, RED, 2, 16, 6, 19, 6);
  // back: a seam down the spine, a stitched yoke, a blue patch low on the right
  for (let y = 15; y < 25; y++) f.dot(g, BURLAP_D, 0.5, y + 0.5, -4.5);
  for (let x = -6; x < 6; x += 2) f.dot(g, THREAD, x + 0.5, 22.5, -4.5);
  patch(f, g, BLUE, -6, 16, -2, 20, -6);
  return g;
}
function hipsGrid() {
  const f = boneFrame('hips'), g = f.grid();
  f.fillWhere(g, BURLAP, (x, y, z) => tunic(x, y, z) <= 0);
  return g;
}
const sleeveGrid = (bone, s) => () => { const f = boneFrame(bone), g = f.grid(); f.fillWhere(g, BURLAP, (x, y, z) => sleeve(s)(x, y, z) <= 0); return g; };

export default {
  id: 'rag-tunic',
  worn: { torso: torsoGrid, hips: hipsGrid, armR: sleeveGrid('armR', -1), armL: sleeveGrid('armL', 1) },
};
