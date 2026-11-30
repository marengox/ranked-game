// Rope-tied Trousers (legs, common): the 24x24 inventory icon.
import { iconGrid, bake, fill, R, P, OR } from './lib/kit.js';

const THREAD = '#d8cdb0';

export default {
  id: 'rag-trousers',
  icon: (() => {
    const g = iconGrid();
    fill(g, 'rag', OR(R(5, 3, 19, 8), P([[5, 8], [11.5, 8], [11, 21], [6, 21]]), P([[12.5, 8], [19, 8], [18, 21], [13, 21]])));
    fill(g, 'rag2', P([[12.5, 8], [19, 8], [18, 21], [13, 21]]));
    fill(g, 0, OR(P([[6, 21], [7.5, 19.5], [9, 21]]), P([[14, 21], [15.5, 19.5], [17, 21]]), P([[11, 12], [12.5, 8], [12.5, 21], [11, 21]])));
    fill(g, 'patchBlue', R(6, 12, 10, 16)); fill(g, 'patchRed', R(14, 9, 17, 12));
    fill(g, 'rope', R(9, 4, 15, 5.5));
    return bake(g, [[6, 12, THREAD], [8, 12, THREAD], [6, 15, THREAD], [8, 15, THREAD], [14, 9, THREAD], [16, 9, THREAD], [10, 5, '#fff2c8'], [13, 5, '#fff2c8']]);
  })(),
};
