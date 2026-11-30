// Gravelight Coat (torso, rare): the 24x24 inventory icon.
import { iconGrid, bake, fill, R, P, OR } from './lib/kit.js';
import { GRAVE, THREAD, MOTH_ROWS } from './lib/art-sets-cold.js';

export default {
  id: 'gravelight-coat',
  icon: (() => {
    const g = iconGrid();
    const body = P([[7, 5], [17, 5], [18, 21], [6, 21]]);
    fill(g, 'moth', OR(body, P([[7, 5], [2, 10], [3, 17], [7, 14]]), P([[17, 5], [22, 10], [21, 17], [17, 14]])));
    fill(g, 'moth2', OR(P([[7, 5], [2, 10], [3, 17], [7, 14]]), P([[17, 5], [22, 10], [21, 17], [17, 14]])));
    fill(g, 'mothD', R(6, 18, 19, 21));
    fill(g, 'mothD', OR(R(2.5, 15, 5, 17.5), R(19, 15, 21.5, 17.5)));
    fill(g, 0, P([[10, 4], [14, 4], [12, 9]]));
    fill(g, 0, P([[11.5, 17], [12.5, 17], [13.5, 21], [10.5, 21]]));
    const ov = [[12, 11, THREAD.lit], [12, 14, THREAD.lit], [9, 18, THREAD.lit], [11, 18, THREAD.lit], [14, 18, THREAD.lit], [16, 18, THREAD.lit]];
    { const col = { a: '#6a4410', d: '#5a3a0c', y: THREAD.lit, w: THREAD.warm, e: '#6a4410' }; MOTH_ROWS.forEach((row, j) => [...row].forEach((ch, i) => { if (ch !== '.') ov.push([9 + i, 6 + j, col[ch]]); })); }
    return bake(g, ov, GRAVE);
  })(),
};
