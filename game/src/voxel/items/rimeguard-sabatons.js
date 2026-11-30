// Rimeguard Sabatons (feet, rare): articulated steel boots with a pointed toe cap, a white fur cuff at the ankle, a leather ankle strap with a frost
// buckle and ice-blue cleats on the sole. Worn on both legs' grids (the foot is part of the leg bone).
import { boneFrame, sdBox } from '../body/space.js';
import { RIME_RAMPS, paintBy } from './lib/vox-art-sets-cold.js';

const bootGrid = (bone, s) => () => {
  const f = boneFrame(bone), g = f.grid(), c = s * 3;
  // blocky shapes with a small chamfer: flat planes mesh cheaply and stay clean at game distance
  const foot = sdBox(c, 1.9, 1.5, 3.9, 1.9, 5.5, 0.9), shaft = sdBox(c, 5.6, 0, 3.8, 3.1, 3.8, 1), cuff = sdBox(c, 8, 0, 4.4, 1.2, 4.4, 1);
  const outer = (x) => (s < 0 ? x < c - 2.6 : x > c + 2.6);
  paintBy(f, g, (x, y, z) => y >= 0 && (foot(x, y, z) <= 0 || (y >= 2.5 && shaft(x, y, z) <= 0)), (x, y, z) => {
    if (y < 1 && ((z > 4.2 && z < 8) || (z > -4 && z < -1.2))) return 'frost';       // the cleats: ice-blue blocks along the sole
    if (z > 3.4 && y < 3.2) return 'plate';                                          // the pointed toe cap
    if (y >= 5.2 && y < 6.4) return outer(x) && z > -1.5 && z < 1.5 ? 'frost' : 'strap'; // the ankle strap and its buckle
    return 'bsteel';
  });
  paintBy(f, g, (x, y, z) => cuff(x, y, z) <= 0 && y >= 6.4, 'fur');                  // the fur cuff round the ankle
  return g;
};
export default { id: 'rimeguard-sabatons', ramps: RIME_RAMPS, worn: { legR: bootGrid('legR', -1), legL: bootGrid('legL', 1) } };
