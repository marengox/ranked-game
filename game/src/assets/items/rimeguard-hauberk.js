// Rimeguard Hauberk (torso, rare): the 24x24 inventory icon.
import { iconGrid, bake, fill, R, E, P, SQ, OR } from './lib/kit.js';
import { RIME } from './lib/art-sets-cold.js';

export default {
  id: 'rimeguard-hauberk',
  icon: (() => {
    const g = iconGrid();
    const sleeveL = P([[7, 6], [2, 10], [3, 15], [7, 13]]), sleeveR = P([[17, 6], [22, 10], [21, 15], [17, 13]]);
    fill(g, 'mail', OR(P([[7, 5], [17, 5], [17.5, 21], [6.5, 21]]), sleeveL, sleeveR));
    fill(g, 'steel', R(6.5, 18, 17.5, 20));
    fill(g, 'fur', OR(E(12, 5.5, 8, 3.2), E(4, 9, 3, 2.4), E(20, 9, 3, 2.4)));
    fill(g, 0, P([[10, 4], [14, 4], [12, 8.5]]));
    fill(g, 'plate', SQ(12, 13, 3.4, 3.6));
    const ov = [[12, 11, '#5aa8e0'], [11, 12, '#5aa8e0'], [12, 12, '#ffffff'], [13, 12, '#5aa8e0'], [12, 13, '#5aa8e0'], [11, 14, '#5aa8e0'], [13, 14, '#5aa8e0'], [12, 15, '#5aa8e0'], [12, 8, '#68d0f0']];
    return bake(g, ov, RIME);
  })(),
};
