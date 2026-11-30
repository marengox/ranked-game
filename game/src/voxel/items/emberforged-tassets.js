// Emberforged Tassets (legs, rare): soot-black cloth under riveted thigh plates, with obsidian knee guards that still glow. The lava
// sits in the gaps between the plates. Front: knee guards with a hot gem; back: a ragged ember seam up the calf instead.
// Voxel version of assets/items/emberforged-tassets.js. Worn on both legs (cloth, plates, knee guard) and the hips (the upper
// lame and the waist). The plates stand one voxel proud of the pelvis (front face z = 6), so no two bones share a plane.
import { frame, FORGE } from './lib/vox-art-sets-warm.js';
import { grow, sdBox } from '../body/space.js';
import { legOnly } from '../body/anatomy.js';

const HEM = 4.5;   // the cloth ends here (the boots start just below the knee guard)

function legGrid(bone, s) {
  const f = frame(bone), g = f.grid(), lg = legOnly(s), cloth = grow(lg, 1), box = sdBox(s * 3.6, 11.5, 0.5, 4.2, 3, 5.4, 1.2);
  const xi = (x) => s * x;
  const inCloth = (x, y, z) => xi(x) > 0 && y >= HEM && cloth(x, y, z) <= 0;
  const inPlate = (x, y, z) => xi(x) > 0 && y >= 10 && y < 13 && box(x, y, z) <= 0;
  f.fillWhere(g, 'cloth', inCloth);
  // the lower thigh lame, a lava gap above it (the upper lame is on the hips), a dark hem under it
  f.fillWhere(g, s < 0 ? 'steel2' : 'steel', (x, y, z) => inPlate(x, y, z) && y < 12);
  f.fillWhere(g, 'ember', (x, y, z) => inPlate(x, y, z) && y >= 12);
  f.fillWhere(g, 'plate', (x, y, z) => inPlate(x, y, z) && y < 11);
  for (const u of [1.5, 5.5]) f.dot(g, 'hot', s * u, 11.5, 6.5);
  // the knee guard: an obsidian block with a hot gem on the front of the knee
  const guard = (x, y, z) => xi(x) > 0.9 && xi(x) < 6.1 && y >= 7 && y < 10 && z > 2.5 && z < 5.6 ;
  f.fillWhere(g, 'amethyst', guard);
  f.fillWhere(g, 'obsid', (x, y, z) => guard(x, y, z) && (xi(x) < 1.9 || xi(x) > 5.1 || y >= 9));
  for (const [u, y] of [[3, 7.5], [4, 7.5], [3, 8.5], [4, 8.5]]) f.dot(g, y > 8 ? 'magma' : 'ember', s * u, y, 5.5);
  // back: a ragged ember seam up the calf
  for (const [y, du] of [[4.5, 0], [5.5, 0], [6.5, 1], [7.5, 1], [8.5, 0], [9.5, 0]]) f.dot(g, 'ember', s * (3 + du), y, -3.5);
  return g;
}

function hipsGrid() {
  const f = frame('hips'), g = f.grid(), box = sdBox(0, 14.9, 0.5, 7.7, 2.5, 5.4, 1.2);
  f.fillWhere(g, 'cloth', (x, y, z) => y >= 13 && box(x, y, z) <= 0);
  f.fillWhere(g, 'steel', (x, y, z) => y >= 13 && y < 15 && box(x, y, z) <= 0);        // the upper lame, level with the plates below
  return g;
}

export default {
  id: 'emberforged-tassets',
  ramps: { ...FORGE },
  worn: { legR: () => legGrid('legR', -1), legL: () => legGrid('legL', 1), hips: hipsGrid },
};
