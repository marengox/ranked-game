// Gravelight Boots (feet, rare): the 24x24 inventory icon.
import { iconGrid, bake, fill, R, P, OR } from './lib/kit.js';
import { GRAVE, THREAD } from './lib/art-sets-cold.js';

export default {
  id: 'gravelight-boots',
  icon: (() => {
    const g = iconGrid();
    fill(g, 'gboot', OR(R(7, 3, 15, 15), P([[7, 15], [15, 15], [20, 18], [20, 20], [5, 20], [5, 17]])));
    fill(g, 'moth', R(6.5, 3, 15.5, 7));
    fill(g, 'gboot3', R(5, 19, 20, 20.6));
    const ov = [[8, 5, THREAD.lit], [10, 5, THREAD.lit], [12, 5, THREAD.lit], [14, 5, THREAD.lit], [11, 11, THREAD.lit]];
    return bake(g, ov, GRAVE);
  })(),
};
