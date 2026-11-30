// Gravelight Breeches (legs, rare): slate wool breeches, bloused at the knee and tapering into dark stockings, with a lantern-yellow side
// stripe down each leg and a stitched waistband. Worn on the hips (the waist, under the coat) and both legs.
import { boneFrame, sdBox, grow } from '../body/space.js';
import { pelvis, legOnly } from '../body/anatomy.js';
import { GRAVE_RAMPS, paintBy } from './lib/vox-art-sets-cold.js';

// a leg of wool: a straight thigh (7 wide), bloused to 8 at the knee, then a snug stocking down to the ankle
const wool = (s) => {
  const thigh = sdBox(s * 3, 12, 0, 3.5, 5, 3.5, 1.4), blouse = sdBox(s * 3, 7.2, 0, 4, 2, 4, 1.4), sock = grow(legOnly(s), 0.6);
  return (x, y, z) => (y >= 9.2 ? thigh(x, y, z) : y >= 5.2 ? blouse(x, y, z) : sock(x, y, z));
};

const legGrid = (bone, s) => () => {
  const f = boneFrame(bone), g = f.grid(), w = wool(s);
  paintBy(f, g, (x, y, z) => w(x, y, z) <= 0, (x, y, z) => {
    if (y < 5.2) return 'gboot';   // the stocking
    if (y < 6.2) return 'moth';    // the gathered band at the knee
    // the side stripe on the outer face, 3 voxels deep
    if (Math.abs(z) < 1.6 && ((s < 0 && x < s * 3 - 3) || (s > 0 && x > s * 3 + 3)) && y > 6.2) return 'thread';
    return 'mothD';
  });
  return g;
};
function hipsGrid() {
  const f = boneFrame('hips'), g = f.grid(), p = grow(pelvis, 1);
  paintBy(f, g, (x, y, z) => p(x, y, z) <= 0 && y > 9, 'mothD');
  return g;
}
export default { id: 'gravelight-breeches', ramps: GRAVE_RAMPS, worn: { legR: legGrid('legR', -1), legL: legGrid('legL', 1), hips: hipsGrid } };
