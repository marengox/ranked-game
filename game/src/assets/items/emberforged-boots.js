// Emberforged Boots (feet, rare): the 24x24 inventory icon.
import { iconGrid, bake, fill, R, P } from './lib/kit.js';
import { FORGE, LAVA, lavaLight } from './lib/art-sets-warm.js';

const RIVET = '#f4b868';

// brighter metal than FORGE's plates, so the shin guard and the toe cap read against the soot-black leather
const EXTRA = {
  bcap: ['#e4dcee', '#9c94aa', '#716a80', '#48435a', '#08060a'],
  bcap2: ['#e4dcee', '#9c94aa', '#716a80', '#48435a', '#08060a'],
  bshin: ['#cfc6dc', '#837c92', '#5f5970', '#3e3a4c', '#08060a'],
  bshin2: ['#cfc6dc', '#837c92', '#5f5970', '#3e3a4c', '#08060a'],
};

const RAMPS = { ...FORGE, ...EXTRA };

export default {
  id: 'emberforged-boots',
  icon: (() => {
    const g = iconGrid(), over = [];
    // a boot in profile: shaft, cuff, foot, toe cap, glowing sole
    fill(g, 'cloth', P([[6, 3], [14, 3], [14.6, 14], [20.4, 15.6], [21.6, 19], [3.6, 19], [4.4, 14]]));
    fill(g, 'plate2', R(5.4, 3, 14.6, 6));
    fill(g, 'bshin', P([[7, 7], [13.6, 7], [13.6, 13], [7, 13]]));
    fill(g, 'bcap', P([[16.6, 15.4], [20.4, 15.8], [21.6, 19], [16.6, 19]]));
    fill(g, 'forge', R(3.6, 19, 21.6, 21));
    for (let x = 4; x < 21; x++) over.push([x, 20, x % 3 === 1 ? LAVA.hot : x % 3 === 2 ? LAVA.mid : LAVA.dim]);
    over.push([6, 4, RIVET], [13, 4, RIVET], [3, 21, LAVA.mid], [2, 19, LAVA.hot]);
    return lavaLight(bake(g, over, RAMPS), (c) => c === LAVA.core || c === LAVA.hot, '#ff6a14', 0.22);
  })(),
};
