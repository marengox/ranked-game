// Footwraps (feet, common): sackcloth strips wound round the foot and the ankle, one loose end hanging off the outer
// ankle. Worn on both legs' grids (the foot is part of the leg bone).
import { boneFrame, grow, sdBox } from '../body/space.js';
import { foot, legOnly } from '../body/anatomy.js';
import { SACK, SACK_D } from '../body/rags.js';

const legGrid = (bone, s) => () => {
  const f = boneFrame(bone), g = f.grid(), fo = grow(foot(s), 1), an = grow(legOnly(s), 1);
  f.fillWhere(g, SACK, (x, y, z) => y >= 0 && z < 4.5 && fo(x, y, z) <= 0); // the toes stay bare
  f.fillWhere(g, SACK, (x, y, z) => y >= 3 && y < 6 && an(x, y, z) <= 0);
  // strips: dark rings round the foot (z bands) and the ankle (y bands), one light-on-dark diagonal over the instep
  f.fillWhere(g, SACK_D, (x, y, z) => y >= 0 && z < 4.5 && fo(x, y, z) <= 0 && ((z >= 0 && z < 1) || (z >= 3 && z < 4)));
  f.fillWhere(g, SACK_D, (x, y, z) => y >= 4 && y < 5 && an(x, y, z) <= 0);
  // the loose end: a strip hanging off the outer ankle, curling out at the tip
  for (const [y, dz] of [[5.5, 0], [4.5, 0], [3.5, 0.5], [2.5, 1]]) f.dot(g, SACK_D, s * 7.5, y, 1.5 + dz);
  return g;
};
export default { id: 'rag-footwraps', worn: { legR: legGrid('legR', -1), legL: legGrid('legL', 1) } };
