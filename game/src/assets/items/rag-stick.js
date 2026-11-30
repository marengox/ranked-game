// Walking Stick (main hand, common): the 24x24 inventory icon.
import { iconGrid, bake, fill, P, E, path } from './lib/kit.js';

export default {
  id: 'rag-stick',
  icon: (() => {
    const g = iconGrid();
    fill(g, 'wood', P([[4, 21.5], [20, 6], [21.5, 7.5], [6, 23]]));
    path(g, 'wood2', [[19, 7], [17, 3]]); path(g, 'wood3', [[20, 6], [22, 3]]); path(g, 'wood2', [[20, 7], [22, 9]]);
    fill(g, 'wood4', E(12, 15, 1.5, 1.5));
    fill(g, 'darkwood', P([[4, 21.5], [6, 23], [5, 22.5]]));
    return bake(g, [[8, 17, '#573c20']]);
  })(),
};
