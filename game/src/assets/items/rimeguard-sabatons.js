// Rimeguard Sabatons (feet, rare): the 24x24 inventory icon.
import { iconGrid, bakeThin, fill, R, E, P, AND, OR } from './lib/kit.js';
import { RIME } from './lib/art-sets-cold.js';

const BSTEEL = ['#d0e4f6', '#7ea0c6', '#6488b2', '#46689a', '#14243e'];

export default {
  id: 'rimeguard-sabatons',
  icon: (() => {
    // side view: a steel boot with a pointed plate toe, a fur cuff and ice cleats
    const g = iconGrid();
    const boot = { ...RIME, bsteel: BSTEEL };
    fill(g, 'bsteel', OR(R(7, 5, 15.5, 15), P([[7, 14], [15.5, 14], [21.5, 17], [21.5, 19.4], [5.5, 19.4], [5.5, 16]])));
    fill(g, 'plate', P([[14.5, 14.6], [21.5, 17], [21.5, 19.4], [12.5, 19.4]]));
    fill(g, 'bsteel2', R(7, 10.4, 15.5, 11.8));
    fill(g, 'fur', OR(AND(E(11.2, 5.6, 6.2, 3), (x, y) => y > 2.6), R(5.4, 4.6, 17, 8)));
    const ov = [[8, 12, '#ffffff'], [9, 8, '#ffffff'], [17, 17, '#ffffff'], [18, 17, '#ffffff']];
    for (let x = 6; x < 22; x += 2) ov.push([x, 19, RIME.frost[2]]);
    return bakeThin(g, ov, boot);
  })(),
};
