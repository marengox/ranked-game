// Silver Greaves (feet, uncommon): polished silver shin plates with a flared steel cuff and a pointed sabaton, held by a leather
// strap with a bronze buckle (the Bronze rank's buckle, one step on). Front: a bright shin ridge; back: a plain seam and a heel plate.
// The 3D version of src/assets/items/silver-greaves.js. Worn on both leg bones (the foot is part of the leg bone), over the trousers.
import { boneFrame, grow, union } from '../body/space.js';
import { foot, legOnly } from '../body/anatomy.js';
import { BRONZE } from './lib/vox-art-ranks.js';

const STRAP = '#4a2e1c', BUCKLE = '#ffcf94';

const legGrid = (bone, s) => () => {
  const f = boneFrame(bone), g = f.grid();
  const calf = legOnly(s), fo = foot(s);
  const out = (x) => s * x > 0;                           // keep the inner face flush with the other leg
  const skin = (shape, n) => (x, y, z) => out(x) && grow(shape, n)(x, y, z) <= 0;
  const plate = skin(calf, 1.3), cuff = skin(calf, 2), band = skin(calf, 1.8), boot = skin(fo, 1);
  // sabaton: the foot grown by 1 (the sole row darker), a pointed toe one voxel longer, a heel plate behind
  f.fillWhere(g, 'steel', (x, y, z) => y >= 0 && y < 4 && boot(x, y, z));
  f.fillWhere(g, 'plateLo', (x, y, z) => y >= 0 && y < 1 && boot(x, y, z));
  f.fillWhere(g, 'plate', (x, y, z) => y >= 1 && y < 3 && z >= 7 && z < 8 && Math.abs(x - s * 3) < 1.6);        // the point of the toe
  f.fillWhere(g, 'plate', (x, y, z) => y >= 3 && y < 4 && z >= 2.5 && boot(x, y, z));                          // instep plate
  // ankle joint (a darker ring), the shin plate, then a flared cuff on top (the tassets hang just above it)
  f.fillWhere(g, 'plateLo', (x, y, z) => y >= 4 && y < 5 && plate(x, y, z));
  f.fillWhere(g, 'plate', (x, y, z) => y >= 5 && y < 8 && plate(x, y, z));
  f.fillWhere(g, 'steel', (x, y, z) => y >= 8 && y < 9 && cuff(x, y, z));
  // strap round the shin and its buckle on the front
  f.fillWhere(g, STRAP, (x, y, z) => y >= 6 && y < 7 && band(x, y, z));
  f.fillWhere(g, 'bronze', (x, y, z) => y >= 6 && y < 8 && z >= 3.5 && z < 5 && Math.abs(x - s * 5) < 1.1 && band(x, y, z - 0.5));
  f.fillWhere(g, BUCKLE, (x, y, z) => y >= 7 && y < 8 && z >= 4 && z < 5 && Math.abs(x - s * 5) < 1.1 && band(x, y, z - 0.5));
  // front shin ridge (one voxel proud, two wide) above and below the strap
  f.fillWhere(g, 'white', (x, y, z) => ((y >= 5 && y < 6) || (y >= 7 && y < 8)) && z >= 4 && z < 5 && Math.abs(x - s * 3) < 1.1 && band(x, y, z - 0.5));
  // behind: a seam down the back of the shin and the heel plate
  f.fillWhere(g, 'plateLo', (x, y, z) => y >= 5 && y < 8 && z < -3 && Math.abs(x - s * 3) < 0.6 && plate(x, y, z + 0.5));
  f.fillWhere(g, 'steel', (x, y, z) => y >= 1 && y < 4 && z < -3 && z >= -4 && boot(x, y, z));
  return g;
};

export default {
  id: 'silver-greaves',
  ramps: {
    // polished silver, a touch bluer and darker than the shared silver so the plates keep their form (the 2D art's PLATE)
    plate: ['#ffffff', '#d6deec', '#a6b2ca', '#6f7c9c', '#171c2c'],
    steel: ['#eef3ff', '#b4bfd6', '#8693b0', '#5c6886', '#171c2c'],
    plateLo: ['#c6cfe2', '#8693b0', '#6a7694', '#4a5470', '#10141f'],
    white: ['#ffffff', '#ffffff', '#f2f6ff', '#d6deec', '#171c2c'],
    bronze: BRONZE,
  },
  worn: { legR: legGrid('legR', -1), legL: legGrid('legL', 1) },
};
