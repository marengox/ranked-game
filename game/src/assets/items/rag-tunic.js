// Patched Tunic (torso, common): the 24x24 inventory icon.
import { iconGrid, bake, fill, R, P, OR } from './lib/kit.js';

const THREAD = '#e6d8b0';

export default {
  id: 'rag-tunic',
  icon: (() => {
    const g = iconGrid();
    fill(g, 'burlap', OR(P([[7, 5], [17, 5], [16, 21], [8, 21]]), P([[7, 5], [2, 9.5], [3, 14.5], [7, 13]]), P([[17, 5], [22, 9.5], [21, 14.5], [17, 13]])));
    fill(g, 'burlap2', OR(P([[7, 5], [2, 9.5], [3, 14.5], [7, 13]]), P([[17, 5], [22, 9.5], [21, 14.5], [17, 13]])));
    fill(g, 0, P([[9.5, 4], [14.5, 4], [12, 8.5]]));
    fill(g, 'patchBlue', R(9, 10, 13, 14)); fill(g, 'patchRed', R(13, 15, 16, 19));
    fill(g, 0, OR(P([[8, 21], [9.5, 19.6], [11, 21]]), P([[13, 21], [14.5, 19.6], [16, 21]])));
    return bake(g, [[9, 10, THREAD], [11, 10, THREAD], [9, 12, THREAD], [12, 13, THREAD], [10, 13, THREAD], [13, 15, THREAD], [15, 15, THREAD], [14, 18, THREAD]]);
  })(),
};
