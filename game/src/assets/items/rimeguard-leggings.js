// Rimeguard Leggings (legs, rare): the 24x24 inventory icon.
import { iconGrid, bake, fill, R, P, SQ, OR } from './lib/kit.js';
import { RIME } from './lib/art-sets-cold.js';

const SEAM = '#3a4668';

export default {
  id: 'rimeguard-leggings',
  icon: (() => {
    const g = iconGrid();
    fill(g, 'quilt', OR(R(5, 3, 19, 8), P([[5, 8], [11.5, 8], [11, 21], [6, 21]]), P([[12.5, 8], [19, 8], [18, 21], [13, 21]])));
    fill(g, 'quilt2', P([[12.5, 8], [19, 8], [18, 21], [13, 21]]));
    fill(g, 0, OR(P([[11, 12], [12.5, 8], [12.5, 21], [11, 21]])));
    fill(g, 'strap', R(5, 3.6, 19, 6));
    fill(g, 'steel', OR(SQ(8.4, 13.5, 2.6, 2.4), SQ(15.6, 13.5, 2.6, 2.4)));
    fill(g, 'fur', OR(R(5.8, 18, 10.6, 21), R(13.4, 18, 18.2, 21)));
    return bake(g, [[8, 13, '#68d0f0'], [15, 13, '#68d0f0'], [7, 12, '#ffffff'], [14, 12, '#ffffff'], [11, 4, '#ffffff'], [12, 4, '#ffffff'], [7, 9, SEAM], [8, 9, SEAM], [9, 9, SEAM], [15, 9, SEAM], [16, 9, SEAM], [17, 9, SEAM]], RIME);
  })(),
};
