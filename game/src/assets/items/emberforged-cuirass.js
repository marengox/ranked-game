// Emberforged Cuirass (torso, rare): the 24x24 inventory icon.
import { iconGrid, bake, fill, P, E, OR } from './lib/kit.js';
import { FORGE, LAVA, seam, lavaLight, isLava } from './lib/art-sets-warm.js';

const RIVET = '#e8a85a';

const GLOW = [LAVA.mid, LAVA.hot, LAVA.mid, LAVA.dim];

export default {
  id: 'emberforged-cuirass',
  icon: (() => {
    const g = iconGrid(), over = [];
    // spiked pauldrons, a high collar, the breastplate and two lames
    fill(g, 'obsid2', OR(P([[3.2, 7], [6, 7], [4, 2.2]]), P([[17.8, 7], [20.8, 7], [20, 2.2]])));
    fill(g, 'plate4', OR(E(5.6, 9.6, 3.8, 3.6), E(18.4, 9.6, 3.8, 3.6)));
    fill(g, 'plate', P([[6.5, 5], [17.5, 5], [18, 14], [16.5, 17], [7.5, 17], [6, 14]]));
    fill(g, 'plate2', P([[7.5, 3.6], [16.5, 3.6], [17, 6], [7, 6]]));
    fill(g, 0, P([[10, 3.6], [14, 3.6], [12, 6.4]]));
    fill(g, 'obsid', P([[10.2, 6], [13.8, 6], [13.4, 14], [10.6, 14]]));
    fill(g, 'forge2', P([[7, 17], [17, 17], [16.5, 19.6], [7.5, 19.6]]));
    fill(g, 'plate3', P([[7.6, 19.6], [16.4, 19.6], [15.6, 22], [8.4, 22]]));
    seam(g, [[12, 6], [12, 9], [11, 10], [11, 13]], GLOW, over);
    seam(g, [[8, 6], [7, 9], [6, 11]], [LAVA.mid, LAVA.dim], over); seam(g, [[16, 6], [17, 9], [18, 11]], [LAVA.mid, LAVA.dim], over);
    for (let x = 8; x < 16; x++) over.push([x, 17, x % 2 ? LAVA.mid : LAVA.hot]);
    over.push([12, 10, LAVA.core], [4, 2, LAVA.hot], [20, 2, LAVA.hot], [8, 8, RIVET], [16, 8, RIVET]);
    return lavaLight(bake(g, over, FORGE), isLava, '#ff6a14', 0.3);
  })(),
};
