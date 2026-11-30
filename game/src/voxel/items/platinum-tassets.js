// Platinum Tassets (legs, rare): a flared platinum hip skirt and a pointed thigh plate on each leg, edged in the Platinum rank's
// teal, over deep-teal quilted breeches. Front: a teal gem on the join of the hip plates. Back: flat squared plates and a spine seam.
// The 3D version of src/assets/items/platinum-tassets.js. Worn on the hips (the skirt of plates) and both leg bones (breeches and
// thigh plates). The skirt stands one voxel proud of a tunic's hem, so it shows with the rag tunic on.
import { boneFrame, grow, sdBox, union } from '../body/space.js';
import { legOnly } from '../body/anatomy.js';
import { PLATINUM } from './lib/vox-art-ranks.js';

const TEAL_HI = '#ccfff4';

// the hip skirt: a short flared box, y 11..14 (it stands one voxel proud of a tunic's hem), wider and deeper at the hem row
const skirt = union(sdBox(0, 12.5, 0.5, 8.7, 1.5, 6.3, 1.2), sdBox(0, 11.5, 0.5, 8.95, 0.5, 6.9, 0.45));

function hipsGrid() {
  const f = boneFrame('hips'), g = f.grid();
  const inSkirt = (x, y, z) => y >= 11 && y < 14 && skirt(x, y, z) <= 0;
  f.fillWhere(g, 'plat', inSkirt);
  f.fillWhere(g, 'teal', (x, y, z) => y < 12 && inSkirt(x, y, z));                 // the teal edge round the hem
  f.fillWhere(g, 'platLo', (x, y, z) => y >= 13 && inSkirt(x, y, z));              // a darker top row under the belt
  // front: the gem on the join of the hip plates (a flat diamond, inset: the grid ends one voxel further out)
  const gemRows = { 13: [-1, 1], 12: [-2, 2], 11: [-1, 1] };
  for (const [yy, [x0, x1]] of Object.entries(gemRows)) {
    const y = Number(yy);
    f.fillWhere(g, 'gem', (x, py, z) => z >= 6 && py >= y && py < y + 1 && x >= x0 && x < x1);
  }
  f.dot(g, TEAL_HI, -0.5, 12.5, 6.5);
  // behind: a spine seam down the middle of the skirt
  f.fillWhere(g, 'platLo', (x, y, z) => z < -5 && y >= 12 && y < 14 && x >= -0.5 && x < 0.5);
  return g;
}

const legGrid = (bone, s) => () => {
  const f = boneFrame(bone), g = f.grid();
  const leg = legOnly(s), out = (x) => s * x > 0;
  const skin = (n) => (x, y, z) => out(x) && grow(leg, n)(x, y, z) <= 0;
  const breech = skin(1.3), plateSkin = skin(1.8);
  // quilted breeches from the hip to just above the boot, with a folded cuff and one stitch line
  f.fillWhere(g, 'quilt', (x, y, z) => y >= 4 && y < 16 && breech(x, y, z));
  f.fillWhere(g, 'quiltLo', (x, y, z) => y >= 7 && y < 8 && breech(x, y, z));
  f.fillWhere(g, 'quiltHi', (x, y, z) => y >= 4 && y < 5 && breech(x, y, z));
  // the thigh plate in front: pointed, hanging from the skirt to y 8, a teal edge along its slopes and tip
  const half = (y) => 1.6 + (y - 8) * 0.6;
  const front = (x, y, z) => y >= 8 && y < 12 && z >= 3.5 && plateSkin(x, y, z) && Math.abs(x - s * 3) <= half(y);
  f.fillWhere(g, 'plat', front);
  f.fillWhere(g, 'teal', (x, y, z) => front(x, y, z) && Math.abs(x - s * 3) > half(y) - 0.9);
  // behind: one flat squared plate with a teal hem
  const back = (x, y, z) => y >= 9 && y < 12 && z < -3 && plateSkin(x, y, z);
  f.fillWhere(g, 'plat', back);
  f.fillWhere(g, 'teal', (x, y, z) => back(x, y, z) && y < 10);
  return g;
};

export default {
  id: 'platinum-tassets',
  ramps: {
    plat: PLATINUM,                                                     // platinum, blue-steel enough that the plates keep their form
    platLo: ['#c9d9ea', '#94a9c6', '#7088aa', '#5f7498', '#141e30'],
    teal: ['#ccfff4', '#4fd6c0', '#2ab5a2', '#1f8f86', '#06322e'],
    gem: ['#ccfff4', '#4fd6c0', '#2ab5a2', '#1f8f86', '#06322e'],
    quilt: ['#3f8a96', '#2a6677', '#214f60', '#163a4a', '#06141c'],     // deep-teal quilted breeches
    quiltLo: ['#2a6677', '#163a4a', '#10303c', '#0c2430', '#06141c'],
    quiltHi: ['#8fd0d6', '#5aa6b0', '#3f8a96', '#2a6677', '#06141c'],
  },
  worn: { hips: hipsGrid, legR: legGrid('legR', -1), legL: legGrid('legL', 1) },
};
