// Rimeguard Leggings (legs, rare): quilted slate-blue leggings with a leather belt at the hip, fur-trimmed steel knee cops (front) and a strapped
// knee back. Horizontal seams make the quilting; a frost rivet sits on each cop. Worn on the hips (the waist) and both legs.
import { boneFrame, sdBox, grow } from '../body/space.js';
import { pelvis } from '../body/anatomy.js';
import { RIME_RAMPS, paintBy } from './lib/vox-art-sets-cold.js';

const SEAM = '#3a4668'; // quilting thread, a shade under the cloth
const tube = (s) => sdBox(s * 3, 9.8, 0, 3.5, 6.8, 3.5, 1.4); // the leg of the leggings, ankle to hip

const legGrid = (bone, s) => () => {
  const f = boneFrame(bone), g = f.grid(), t = tube(s), c = s * 3;
  paintBy(f, g, (x, y, z) => t(x, y, z) <= 0, (x, y, z) => {
    if (y >= 5.5 && y < 7.5 && z < -2.5) return 'strap';           // the strapped knee back
    return Math.floor(y) % 4 === 3 ? SEAM : 'quilt';               // quilting: a seam every fourth row
  });
  // the knee cop on the front: steel plate, a fur rim above and below, a frost rivet in the middle
  paintBy(f, g, (x, y, z) => z >= 3 && z < 5 && Math.abs(x - c) < 2.6 && y >= 4.5 && y < 10.5 && !(Math.abs(x - c) > 1.6 && (y < 5.5 || y >= 9.5)), (x, y, z) => {
    if (y < 5.5 || y >= 9.5) return 'fur';
    if (z >= 4 && Math.abs(x - c) < 1.1 && Math.abs(y - 7.5) < 1.1) return 'frost';
    return 'plate';
  });
  return g;
};
function hipsGrid() {
  const f = boneFrame('hips'), g = f.grid(), p = grow(pelvis, 1);
  paintBy(f, g, (x, y, z) => p(x, y, z) <= 0 && y > 9, (x, y) => (y >= 13 && y < 15 ? 'strap' : 'quilt'));
  // a frost buckle on the belt
  paintBy(f, g, (x, y, z) => z >= 5 && z < 6 && Math.abs(x) < 1.1 && y >= 12.5 && y < 15.5, 'frost');
  return g;
}
export default { id: 'rimeguard-leggings', ramps: RIME_RAMPS, worn: { legR: legGrid('legR', -1), legL: legGrid('legL', 1), hips: hipsGrid } };
