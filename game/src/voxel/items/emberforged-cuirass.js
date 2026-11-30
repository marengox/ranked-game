// Emberforged Cuirass (torso, rare): cracked black-iron plate over an obsidian core, lava glowing in the seams. A high collar,
// spiked pauldrons, vambraces and three lames of faulds. The front has an obsidian core framed by lava seams; the back an obsidian
// spine with a vent of molten light between the shoulder blades. Sleeveless: the bare arms show between pauldron and vambrace.
// Voxel version of assets/items/emberforged-cuirass.js. Worn on the torso (chest, collar), the hips (faulds) and both arms
// (pauldron, vambrace).
import { frame, FORGE } from './lib/vox-art-sets-warm.js';
import { grow, sdBox, sdCylY, sub, union } from '../body/space.js';
import { torso, pelvis, neck, arm } from '../body/anatomy.js';

const waist = union(grow(torso, 1.8), grow(pelvis, 1.9));
const hole = grow(neck, 1.5);
const CH_Y = 17;                                         // the chest plate's lower edge (row 17 up); below it the lames of the faulds
const skirt = union(grow(torso, 1.6), grow(pelvis, 1.7));
// rows, top to bottom: a lava gap, a lame, a lava gap, a lame, a hem
const FAULDS = [[16, 17, 'ember'], [14, 16, 'steel2'], [13, 14, 'ember'], [11, 13, 'steel'], [10, 11, 'forge']];
const chest = (x, y, z) => y >= CH_Y && grow(torso, 1.8)(x, y, z) <= 0 && hole(x, y, z) > 0;
const collar = (x, y, z) => y >= 24 && sdCylY(0, 0.5, 5.0, 24, 27.6)(x, y, z) <= 0 && sdCylY(0, 0.5, 3.0, 23, 28)(x, y, z) > 0;
const front = (x, y, z) => (chest(x, y, z) && !chest(x, y, z + 1));
const back = (x, y, z) => (chest(x, y, z) && !chest(x, y, z - 1));

function bodyGrid(bone) {
  const f = frame(bone), g = f.grid();
  f.fillWhere(g, 'plate', chest);
  f.fillWhere(g, 'steel2', (x, y, z) => front(x, y, z) && Math.abs(x) > 4 && Math.abs(x) < 6.2 && y > 18);    // pec plates either side of the core
  f.fillWhere(g, 'forge', (x, y, z) => front(x, y, z) && Math.abs(x) >= 6.2 && y >= 24);                       // the shoulder line
  // the faulds: two lames with hot gaps between them
  for (const [y0, y1, mat] of FAULDS) f.fillWhere(g, mat, (x, y, z) => y >= y0 && y < y1 && skirt(x, y, z) <= 0);
  // the obsidian core in front, framed by lava: a panel, two vertical seams and a branch to each shoulder
  f.fillWhere(g, 'obsid', (x, y, z) => front(x, y, z) && Math.abs(x) < 3 && y >= 18.5 && y < 24.5);
  f.fillWhere(g, 'magma', (x, y, z) => front(x, y, z) && Math.abs(x) >= 3 && Math.abs(x) < 4 && y >= 18.5 && y < 24.5);
  f.fillWhere(g, 'magma', (x, y, z) => front(x, y, z) && Math.abs(x) < 3 && y >= 17.5 && y < 18.5);
  f.dot(g, 'magma', 0, 21.5, 7.5);
  // cracks in the pec plates: a jagged ember line from the seam outwards, a different one on each side
  const cracks = new Set([[5, 23], [5, 22], [6, 22], [6, 21], [6, 20], [5, 19], [-6, 22], [-6, 21], [-5, 21], [-5, 20], [-6, 19]].map(([cx, cy]) => cx + ',' + cy));
  f.fillWhere(g, 'ember', (x, y, z) => front(x, y, z) && cracks.has(Math.floor(x) + ',' + Math.floor(y)));
  // bronze rivets on the shoulders of the plate
  const rivets = new Set(['-7,19', '6,19', '-7,23', '6,23']);
  f.fillWhere(g, 'hot', (x, y, z) => front(x, y, z) && rivets.has(Math.floor(x) + ',' + Math.floor(y)));
  // the high collar
  f.fillWhere(g, 'plate', collar);
  f.fillWhere(g, 'steel2', (x, y, z) => collar(x, y, z) && y >= 26.5);
  // the back: a lighter yoke over the shoulder blades, an obsidian spine and a molten vent between them
  f.fillWhere(g, 'steel2', (x, y, z) => back(x, y, z) && y >= 22.5 && Math.abs(x) < 6.2);
  f.fillWhere(g, 'forge', (x, y, z) => back(x, y, z) && y >= 21.5 && y < 22.5 && Math.abs(x) < 6.2);
  f.fillWhere(g, 'obsid', (x, y, z) => back(x, y, z) && Math.abs(x) < 2.6 && y >= 18);
  f.fillWhere(g, 'magma', (x, y, z) => back(x, y, z) && Math.abs(x) < 1.6 && y >= 19.5 && y < 23);
  f.fillWhere(g, 'ember', (x, y, z) => back(x, y, z) && Math.abs(x) < 2.6 && Math.abs(x) >= 1.6 && y >= 19.5 && y < 23);
  f.fillWhere(g, 'ember', (x, y, z) => back(x, y, z) && Math.abs(x) < 1.6 && y >= 18 && y < 19.5);
  return g;
}

// a domed pauldron over the shoulder with a hot rim and an obsidian spike, and a vambrace round the forearm
function armGrid(bone, s) {
  const f = frame(bone), g = f.grid(), box = sdBox(s * 9.3, 24.6, 0, 3.7, 3.2, 3.4, 1.3);
  const cap = (x, y, z) => box(x, y, z) <= 0 && y >= 21.8;
  f.fillWhere(g, 'steel', cap);
  f.fillWhere(g, 'forge', (x, y, z) => cap(x, y, z) && y >= 24.8 && y < 25.8);
  f.fillWhere(g, 'ember', (x, y, z) => cap(x, y, z) && y < 22.8);
  // the spike: a 2 x 2 obsidian stub on the outer top with a single block over it
  f.fillWhere(g, 'obsid', (x, y, z) => y >= 27 && y < 28 && Math.abs(s * x - 10.5) < 1.1 && Math.abs(z) < 1.1);
  f.fillWhere(g, 'obsid', (x, y, z) => y >= 26 && y < 27 && Math.abs(s * x - 10.5) < 1.6 && Math.abs(z) < 1.6 && cap(x, y - 0.5, z));
  // the vambrace: a plate band above the wrist with a bronze row at its top and a lava line under it
  const forearm = grow(arm(s), 1);
  f.fillWhere(g, 'steel2', (x, y, z) => y >= 16 && y < 20 && forearm(x, y, z) <= 0);
  f.fillWhere(g, 'forge', (x, y, z) => y >= 19 && y < 20 && forearm(x, y, z) <= 0);
  f.fillWhere(g, 'ember', (x, y, z) => y >= 16 && y < 17 && forearm(x, y, z) <= 0);
  return g;
}

export default {
  id: 'emberforged-cuirass',
  ramps: { ...FORGE },
  worn: { torso: () => bodyGrid('torso'), hips: () => bodyGrid('hips'), armR: () => armGrid('armR', -1), armL: () => armGrid('armL', 1) },
};
