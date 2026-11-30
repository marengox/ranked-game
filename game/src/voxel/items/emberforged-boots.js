// Emberforged Boots (feet, rare): soot-black leather boots with iron toe caps and shin plates; the soles glow where they meet the
// ground and leave a few embers behind. The shin plate and toe cap are front-only; the heel and an ember seam are back-only.
// Voxel version of assets/items/emberforged-boots.js. Worn on both legs' grids (the foot is part of the leg bone).
import { frame, FORGE } from './lib/vox-art-sets-warm.js';
import { grow } from '../body/space.js';
import { foot, legOnly } from '../body/anatomy.js';

function legGrid(bone, s) {
  const f = frame(bone), g = f.grid(), sole = grow(foot(s), 1), shaft = grow(legOnly(s), 1), flare = grow(legOnly(s), 1.6);
  const xi = (x) => s * x;
  const inBoot = (x, y, z) => xi(x) > 0 && ((y >= 0 && sole(x, y, z) <= 0) || (y >= 2 && y < 7 && shaft(x, y, z) <= 0));
  f.fillWhere(g, 'cloth', inBoot);
  // the glowing sole: the row on the ground, and a lava line round the welt above it
  f.fillWhere(g, 'magma', (x, y, z) => xi(x) > 0 && y >= 0 && y < 1 && sole(x, y, z) <= 0);
  f.fillWhere(g, 'forge', (x, y, z) => xi(x) > 0 && y >= 1 && y < 2 && sole(x, y, z) <= 0);
  // the toe cap: a short iron cap over the toes
  f.fillWhere(g, 'steel2', (x, y, z) => xi(x) > 0 && y >= 1 && y < 3.6 && z > 4.5 && sole(x, y, z) <= 0);
  f.fillWhere(g, 'hot', (x, y, z) => xi(x) > 2.9 && xi(x) < 4.1 && y >= 3 && y < 4 && z > 4.5 && z < 5.6 && sole(x, y, z) <= 0);
  // the cuff: a flared iron ring on top of the shaft with bronze rivets; the shin plate in front
  f.fillWhere(g, 'forge', (x, y, z) => xi(x) > 0 && y >= 5.5 && y < 7 && flare(x, y, z) <= 0);
  f.fillWhere(g, 'plate', (x, y, z) => xi(x) > 0 && y >= 6 && y < 7 && flare(x, y, z) <= 0);
  for (const [u, z] of [[1.5, 4.5], [5.5, 4.5], [1.5, -3.5], [5.5, -3.5]]) f.dot(g, 'hot', s * u, 6.5, z);
  f.fillWhere(g, 'steel', (x, y, z) => xi(x) > 1.4 && xi(x) < 5.6 && y >= 3.5 && y < 5.5 && z > 2.9 && z < 4.6 && shaft(x, y, z + 0.5) <= 0);
  // the heel: an ember seam down the back of the shaft, and two embers left on the ground behind
  for (const y of [2.5, 3.5, 4.5, 5.5]) f.dot(g, 'ember', s * 3.5, y, -3.5);
  f.dot(g, 'ember', s * 3.5, 0.5, -4.5); f.dot(g, 'magma', s * 2.5, 0.5, -4.5);
  return g;
}

export default {
  id: 'emberforged-boots',
  ramps: { ...FORGE },
  worn: { legR: () => legGrid('legR', -1), legL: () => legGrid('legL', 1) },
};
