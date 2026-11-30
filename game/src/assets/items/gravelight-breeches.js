// Gravelight Breeches (legs, rare): the 24x24 inventory icon.
import { iconGrid, bake, fill, R, P, OR } from './lib/kit.js';
import { GRAVE, THREAD } from './lib/art-sets-cold.js';

export default {
  id: 'gravelight-breeches',
  icon: (() => {
    const g = iconGrid();
    fill(g, 'mothD', OR(R(5, 3, 19, 8), P([[5, 8], [11.5, 8], [11, 21], [6, 21]]), P([[12.5, 8], [19, 8], [18, 21], [13, 21]])));
    fill(g, 'mothD2', P([[12.5, 8], [19, 8], [18, 21], [13, 21]]));
    fill(g, 0, OR(P([[6, 21], [7.5, 19.5], [9, 21]]), P([[14, 21], [15.5, 19.5], [17, 21]]), P([[11, 12], [12.5, 8], [12.5, 21], [11, 21]])));
    fill(g, 'moth', OR(R(6.5, 16.5, 10.5, 21), R(13, 16.5, 17.5, 21)));
    const ov = [[11, 4, THREAD.lit], [12, 4, THREAD.hi]];
    for (let y = 9; y < 16; y++) { ov.push([7, y, THREAD.lit]); ov.push([17, y, THREAD.lit]); }
    for (let x = 6; x <= 17; x += 2) ov.push([x, 5 + 0, null].slice(0, 0).length ? [] : [x, 5, THREAD.warm]);
    return bake(g, ov.filter((q) => q.length), GRAVE);
  })(),
};
