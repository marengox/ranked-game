// Emberforged Tassets (legs, rare): the 24x24 inventory icon.
import { iconGrid, bake, fill, R, P, E, OR } from './lib/kit.js';
import { FORGE, LAVA, lavaLight } from './lib/art-sets-warm.js';

const RIVET = '#f4b868';

// lighter plate ramps than the shared FORGE ones, so the thigh lames read as metal and not as a dark block
const EXTRA = {
  tp1: ['#d2cade', '#8a8396', '#645e72', '#403b4c', '#08060a'], tp2: ['#d2cade', '#8a8396', '#645e72', '#403b4c', '#08060a'],
  tq1: ['#c8bed6', '#7a7288', '#58526a', '#3a3548', '#08060a'], tq2: ['#c8bed6', '#7a7288', '#58526a', '#3a3548', '#08060a'],
  to1: ['#c4aedc', '#7a5e98', '#563f72', '#372549', '#06030a'], to2: ['#c4aedc', '#7a5e98', '#563f72', '#372549', '#06030a'],
  tk1: ['#b8a4d0', '#6a5088', '#4a3866', '#30213f', '#06030a'], tk2: ['#b8a4d0', '#6a5088', '#4a3866', '#30213f', '#06030a'],
  tn1: ['#b49ccc', '#6a5086', '#4a3764', '#30203f', '#06030a'], tn2: ['#b49ccc', '#6a5086', '#4a3764', '#30203f', '#06030a'],
};

const RAMPS = { ...FORGE, ...EXTRA };

export default {
  id: 'emberforged-tassets',
  icon: (() => {
    const g = iconGrid(), over = [];
    fill(g, 'cloth', OR(R(5, 3, 19, 6), P([[5, 6], [11.5, 6], [11, 21], [6, 21]]), P([[12.5, 6], [19, 6], [18, 21], [13, 21]])));
    fill(g, 0, P([[11, 8], [12.5, 6], [12.5, 21], [11, 21]]));
    fill(g, 'tp1', OR(P([[5, 6], [11.2, 6], [11.2, 11], [5.4, 11]]), P([[12.8, 6], [19, 6], [18.6, 11], [12.8, 11]])));
    fill(g, 'tq2', OR(P([[5.4, 11], [11.2, 11], [11, 15.4], [5.8, 15.4]]), P([[12.8, 11], [18.6, 11], [18.2, 15.4], [13, 15.4]])));
    fill(g, 'tk1', OR(E(8.4, 17.4, 3, 2.6), E(15.6, 17.4, 3, 2.6)));
    fill(g, 0, R(10.4, 3, 13.6, 4.4));
    for (const x of [6, 7, 9, 10, 13, 15, 16, 18]) over.push([x, 11, x % 2 ? LAVA.mid : LAVA.dim]);
    over.push([8, 17, LAVA.hot], [8, 18, LAVA.mid], [15, 17, LAVA.hot], [15, 18, LAVA.mid], [6, 8, RIVET], [18, 8, RIVET]);
    return lavaLight(bake(g, over, RAMPS), (c) => c === LAVA.core || c === LAVA.hot, '#ff6a14', 0.22);
  })(),
};
