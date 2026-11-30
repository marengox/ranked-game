// Frayed Rope (belt, common): the 24x24 inventory icon.
import { iconGrid, bake, fill, E, OR, path } from './lib/kit.js';

export default {
  id: 'rag-rope-belt',
  icon: (() => {
    const g = iconGrid();
    // a coil of rope with a loose end
    fill(g, 'rope', OR(E(11, 11, 8.5, 6.5)));
    fill(g, 0, E(11, 11, 4.6, 3));
    fill(g, 'rope2', E(18, 17, 2.5, 2.5));
    path(g, 'rope3', [[17, 19], [15, 22]]); path(g, 'rope3', [[19, 19], [21, 21]]);
    const o = [];
    for (let x = 3; x < 20; x++) for (let y = 5; y < 18; y++) if (g.m[y * g.w + x] === 'rope' && (x + y) % 3 === 0) o.push([x, y, '#e8d49c']);
    return bake(g, o);
  })(),
};
