// Platinum Tassets (legs, rare): the 24x24 inventory icon.
import { iconGrid, bake, fill, P, OR } from './lib/kit.js';

const TEAL = '#4fd6c0', TEAL_HI = '#ccfff4', QUILT_LINE = '#163a4a';

const MATS = {
  // platinum, kept blue-steel enough that the plates keep their form
  plat: ['#f6fcff', '#c9d9ea', '#94a9c6', '#5f7498', '#141e30'],
  quilt: ['#3f8a96', '#2a6677', '#214f60', '#163a4a', '#06141c'],
  gem: ['#ccfff4', '#4fd6c0', '#2ab5a2', '#1f8f86', '#06322e'],
};

export default {
  id: 'platinum-tassets',
  icon: (() => {
    const g = iconGrid();
    fill(g, 'quilt', OR(P([[5, 14], [11.5, 14], [11, 22], [6, 22]]), P([[12.5, 14], [19, 14], [18, 22], [13, 22]])));
    fill(g, 'quilt2', P([[12.5, 14], [19, 14], [18, 22], [13, 22]]));
    // pointed thigh plates, then flared hip plates over them
    fill(g, 'plat3', P([[5.5, 12], [11.6, 12], [11.6, 16], [9.6, 21.5], [7.6, 21.5], [5.5, 16]]));
    fill(g, 'plat4', P([[12.4, 12], [18.5, 12], [18.5, 16], [16.5, 21.5], [14.5, 21.5], [12.4, 16]]));
    fill(g, 'plat', P([[3.5, 3], [11.6, 3], [11.6, 9], [10.6, 13.5], [4.5, 13.5], [3.5, 9]]));
    fill(g, 'plat2', P([[12.4, 3], [20.5, 3], [20.5, 9], [19.5, 13.5], [13.4, 13.5], [12.4, 9]]));
    fill(g, 'gem', P([[12, 4.5], [15.2, 8.6], [12, 12.8], [8.8, 8.6]]));
    const o = [[10, 7, TEAL_HI], [10, 8, TEAL_HI], [11, 6, TEAL_HI]];
    for (let x = 5; x <= 10; x++) o.push([x, 13, TEAL]);
    for (let x = 14; x <= 19; x++) o.push([x, 13, TEAL]);
    for (const [x, y] of [[8, 21], [9, 21], [15, 21], [16, 21]]) o.push([x, y, TEAL]);
    return bake(g, o, MATS);
  })(),
};
