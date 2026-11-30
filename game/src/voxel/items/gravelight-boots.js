// Gravelight Boots (feet, rare): dark ankle boots with a folded moth-grey cuff stitched in lantern-yellow thread, a pale toe cap, a strap with a
// yellow buckle across the instep and a dark sole. Worn on both legs' grids (the foot is part of the leg bone).
import { boneFrame, sdBox, grow } from '../body/space.js';
import { foot, legOnly } from '../body/anatomy.js';
import { GRAVE_RAMPS, paintBy } from './lib/vox-art-sets-cold.js';

const bootGrid = (bone, s) => () => {
  const f = boneFrame(bone), g = f.grid();
  const fo = grow(foot(s), 1), shaft = grow(legOnly(s), 0.9), cuff = sdBox(s * 3, 6.6, 0, 3.7, 1.5, 3.7, 1.2);
  const inBoot = (x, y, z) => y >= 0 && ((y < 6 && (fo(x, y, z) <= 0 || (y > 2 && shaft(x, y, z) <= 0))) || cuff(x, y, z) <= 0);
  const outer = (x) => (s < 0 ? x < s * 3 - 2.4 : x > s * 3 + 2.4);
  paintBy(f, g, inBoot, (x, y, z) => {
    if (y >= 7.6) return 0;
    if (y >= 5.6) return y >= 6.4 && y < 7.1 ? 'thread' : 'moth';       // the folded cuff, a thread line along its middle
    if (y < 1) return 'mothD';                                         // the sole
    if (z > 4.6 && y < 4) return 'mothD';                             // the toe cap
    // a strap across the instep (a band round the foot), and its buckle on the outer side
    if (z > 1.4 && z < 3.2 && y < 4) return outer(x) && z < 2.6 && y > 1.4 && y < 3.4 ? 'thread' : 'mothD';
    return 'gboot';
  });
  return g;
};
export default { id: 'gravelight-boots', ramps: GRAVE_RAMPS, worn: { legR: bootGrid('legR', -1), legL: bootGrid('legL', 1) } };
