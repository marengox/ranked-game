// Wildbloom Trousers (legs, rare): the 24x24 inventory icon.
import { iconGrid, bake, fill, R, P, OR } from './lib/kit.js';
import { WILD, CLOVER3, stamp } from './lib/art-sets-warm.js';

const THREAD = '#f6eed8', SHADE = '#cdbd92';

const RAMPS = { ...WILD, cord: ['#d4e09c', '#a2b66c', '#80964e', '#5e7438', '#1e2a12'] };

const GRASS = ['#5a9a3c', '#7cc04c', '#4a8434'];

export default {
  id: 'wildbloom-trousers',
  icon: (() => {
    const g = iconGrid(), over = [];
    fill(g, 'cord', OR(R(5, 3, 19, 8.4), P([[5, 8], [11.6, 8], [10.8, 21], [5.4, 21]]), P([[12.4, 8], [19, 8], [18.6, 21], [13.2, 21]])));
    fill(g, 'cord2', P([[12.4, 8], [19, 8], [18.6, 21], [13.2, 21]]));
    fill(g, 0, P([[11.6, 11], [12, 8.4], [12.4, 11], [13.2, 21.4], [10.8, 21.4]]));
    fill(g, 'sage', P([[5.4, 17.4], [10.9, 17.4], [10.8, 21], [5.4, 21]])); fill(g, 'sage2', P([[13.1, 17.4], [18.7, 17.4], [18.6, 21], [13.2, 21]]));
    fill(g, 'leaf', R(6, 10, 11, 15)); stamp(g, over, CLOVER3, 7, 11, THREAD, SHADE);
    fill(g, 'daisy', OR(R(14, 10, 17, 11), R(15, 9, 16, 12))); over.push([15, 10, '#ffd34d']);
    over.push([7, 16, GRASS[0]], [8, 15, GRASS[1]], [8, 16, GRASS[1]], [10, 16, GRASS[2]], [15, 16, GRASS[1]], [16, 15, GRASS[0]], [16, 16, GRASS[0]]);
    fill(g, 'leaf', R(8.5, 4, 15.5, 5.5)); over.push([10, 4, '#b8ec96'], [13, 4, '#b8ec96']);
    return bake(g, over, RAMPS);
  })(),
};
