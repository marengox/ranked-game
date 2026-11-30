// Gravelight Hood (head, rare): the 24x24 inventory icon.
import { iconGrid, bake, fill, R, E, AND, OR } from './lib/kit.js';
import { GRAVE, THREAD } from './lib/art-sets-cold.js';

const WAX = { ...GRAVE, candle: ['#fffaec', '#ecdfc2', '#c4b490', '#988862', '#34281a'] };

export default {
  id: 'gravelight-hood',
  icon: (() => {
    // front view of the hood: moth-grey cowl, an amber-lined opening with two lantern eyes in the dark, a lit candle on the crown
    const g = iconGrid();
    const body = OR(E(12, 13.5, 8.8, 8.2), AND(R(3.4, 13, 20.6, 21.2), (x, y) => y < 20.4 + 0.9 * Math.abs(Math.sin(x * 0.9))));
    fill(g, 'moth', body);
    fill(g, 'lining', E(12, 14.6, 6, 6.6));
    fill(g, 'dark', E(12, 14.8, 4, 4.8));
    fill(g, 'candle', R(10.2, 3.6, 13.8, 7.4));
    fill(g, 'thread', E(12, 1.9, 1.5, 2));
    const ov = [[12, 1, THREAD.hi], [12, 2, THREAD.hi], [10, 14, THREAD.hi], [14, 14, THREAD.hi], [10, 15, THREAD.lit], [14, 15, THREAD.lit]];
    for (let x = 4; x < 20; x += 2) if (body(x + 0.5, 19.5)) ov.push([x, 19, THREAD.lit]);
    return bake(g, ov, { ...WAX, dark: ['#2c2438', '#161020', '#161020', '#0e0a16', '#07050c'] });
  })(),
};
