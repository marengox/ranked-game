// Footwraps (feet, common): the 24x24 inventory icon.
import { iconGrid, bake, fill, R, P, OR } from './lib/kit.js';

export default {
  id: 'rag-footwraps',
  icon: (() => {
    const g = iconGrid();
    fill(g, 'sack', OR(R(7, 3, 15, 13), P([[7, 13], [15, 13], [20, 16], [20, 20], [5, 20], [5, 15]])));
    fill(g, 'rag3', OR(R(7, 5, 15, 6.5), R(7, 8, 15, 9.5), R(7, 11, 15, 12.5)));
    fill(g, 'rag3', P([[7, 15], [9, 14], [20, 18], [20, 19.5], [18, 19.5]]));
    fill(g, 'sack2', P([[15, 4], [18, 8], [17, 12], [15.5, 9]]));
    return bake(g, [[8, 6, '#f6eed8'], [11, 9, '#f6eed8'], [13, 12, '#f6eed8']]);
  })(),
};
