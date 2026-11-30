// Wildbloom Sandals (feet, rare): woven-reed soles, a T-strap over the instep and an ankle band tied with a flower. Small sprouts
// with pink buds grow at the sole's outer edge. The bare foot shows through between the straps. Voxel version of
// assets/items/wildbloom-sandals.js. Worn on both legs' grids (the foot is part of the leg bone).
import { frame, WILD, mod } from './lib/vox-art-sets-warm.js';
import { grow } from '../body/space.js';
import { foot, legOnly } from '../body/anatomy.js';

function legGrid(bone, s) {
  const f = frame(bone), g = f.grid(), sole = grow(foot(s), 1), ankle = grow(legOnly(s), 1);
  const xi = (x) => s * x;
  const inSole = (x, y, z) => xi(x) > 0 && y >= 0 && y < 2 && sole(x, y, z) <= 0;
  // the woven sole: reed in 2 x 2 checks, so the weave reads from the top and the side
  f.fillWhere(g, 'reed', inSole);
  f.fillWhere(g, 'reed2', (x, y, z) => inSole(x, y, z) && mod(Math.floor(xi(x) / 2) + Math.floor((z + 4) / 2), 2) === 1);
  // the T-strap: a band across the instep, wrapping the sides, and a stripe along the top to the toes
  const strapBand = (x, y, z) => xi(x) > 0 && y >= 2 && y < 4 && z > 1.9 && z < 4.1 && sole(x, y, z) <= 0;
  const strapTop = (x, y, z) => xi(x) > 2 && xi(x) < 4.1 && y >= 2 && y < 4 && z >= 4 && z < 6.1 && sole(x, y, z) <= 0;
  f.fillWhere(g, 'reed', (x, y, z) => strapBand(x, y, z) || strapTop(x, y, z));
  // the ankle band: sage cloth round the ankle, with the flower tied on the outside (pink on the right foot, white on the left)
  f.fillWhere(g, 'sage', (x, y, z) => xi(x) > 0 && y >= 3 && y < 5 && ankle(x, y, z) <= 0);
  const ox = s * 7.5;
  for (const [dz, dy] of [[0, 1], [-1, 0], [1, 0], [0, -1]]) f.dot(g, s < 0 ? 'bloom' : 'daisy', ox, 4.5 + dy, 0.5 + dz);
  f.dot(g, 'sun', ox, 4.5, 0.5);
  // a sprout with a pink bud at the heel and one at the toe, on the sole's outer edge
  for (const z of [-2.5, 5.5]) { f.dot(g, 'leaf', s * 6.5, 2.5, z); f.dot(g, 'leaf', s * 6.5, 3.5, z); f.dot(g, 'bloom', s * 6.5, 4.5, z); f.dot(g, 'deep', s * 5.5, 3.5, z); }
  return g;
}

export default {
  id: 'wildbloom-sandals',
  ramps: { ...WILD },
  worn: { legR: () => legGrid('legR', -1), legL: () => legGrid('legL', 1) },
};
