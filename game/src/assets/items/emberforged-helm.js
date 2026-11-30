// Emberforged Helm (head, rare): the 24x24 inventory icon.
import { iconGrid, bake, fill, R, P, E, OR } from './lib/kit.js';
import { FORGE, LAVA, lavaLight, isLava } from './lib/art-sets-warm.js';

const RAMPS = { ...FORGE, visor: ['#2a2030', '#0e0914', '#0c0811', '#07040b', '#000000'] };

export default {
  id: 'emberforged-helm',
  icon: (() => {
    const g = iconGrid(), over = [];
    fill(g, 'obsid', P([[11, 2], [13, 2], [13.6, 6], [10.4, 6]]));                        // crest
    fill(g, 'obsid2', P([[5, 12], [2.5, 8], [2, 3], [4.4, 7], [6.6, 10]]));              // horns
    fill(g, 'obsid2', P([[19, 12], [21.5, 8], [22, 3], [19.6, 7], [17.4, 10]]));
    fill(g, 'forge', OR(E(12, 11, 7.2, 7.4), R(5, 11, 19, 19)));
    fill(g, 0, P([[5, 19], [7, 21.5], [17, 21.5], [19, 19]]));
    fill(g, 'forge', P([[5, 12], [19, 12], [18, 20], [15, 22], [9, 22], [6, 20]]));
    fill(g, 'plate', P([[6, 16.5], [18, 16.5], [17, 20], [15, 22], [9, 22], [7, 20]]));
    fill(g, 'plate2', R(5.5, 8.4, 18.5, 10.2));
    fill(g, 'visor', R(6, 11, 18, 15));
    for (let x = 7; x <= 16; x++) over.push([x, 12, Math.abs(x - 11.5) < 1.5 ? LAVA.core : Math.abs(x - 11.5) < 3.5 ? LAVA.hot : LAVA.mid], [x, 13, Math.abs(x - 11.5) < 2.5 ? LAVA.mid : LAVA.dim]);
    fill(g, 'visor', OR(R(9, 17.5, 10, 20.5), R(11.5, 17.5, 12.5, 20.5), R(14, 17.5, 15, 20.5)));
    over.push([2, 3, LAVA.hot], [2, 4, LAVA.mid], [22, 3, LAVA.hot], [22, 4, LAVA.mid], [7, 16, '#e8a85a'], [16, 16, '#e8a85a'], [12, 3, LAVA.mid]);
    return lavaLight(bake(g, over, RAMPS), isLava);
  })(),
};
