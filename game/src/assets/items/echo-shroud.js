// Shroud of Echoes (back, epic): the 24x24 inventory icon.
import { iconGrid, bakeThin, fill, P, AND, R, path } from './lib/kit.js';
import { PAL } from './lib/art-boss-a.js';

const RAMPS = {
  deep: ['#a48ee8', '#7a62cc', '#6450b0', '#4c3c90', '#120a30'],
  mid: ['#cdbcfa', '#a892ee', '#8f7ad6', '#7260b8', '#120a30'],
  pale: ['#ffffff', '#e8e0fd', '#cfc2f5', '#aa9adc', '#25134c'],
  eye: PAL.echoGreen,
};

// the hem: y of the cloth's lower edge at x. A sine whose swing follows a bell envelope, like a recorded sound.
const hemAt = (base, cx, hw, ph = 0) => (x) => base + (0.7 + 2.4 * Math.exp(-(((x - cx) / (hw * 0.55)) ** 2))) * Math.sin((x - cx) * 0.74 + ph);

// A cape: outline polygon (left edge top to bottom, then right edge bottom to top), cut off by the hem wave, in three bands that
// follow the wave: deep at the shoulders, paler and paler toward the hem.
function cloak(g, poly, hem, skip, [b1, b2] = [6.5, 13.5]) {
  const shape = AND(P(poly), (x, y) => y < hem(x));
  fill(g, 'deep', shape);
  fill(g, 'mid2', AND(shape, (x, y) => y >= hem(x + 1.5) - b2));
  fill(g, 'pale3', AND(shape, (x, y) => y >= hem(x + 3) - b1));
  if (skip) fill(g, 0, skip);
}

export default {
  id: 'echo-shroud',
  icon: (() => {
    const g = iconGrid(), over = [];
    // a cloak hung up: wide shoulders pinched at the clasp, flaring to a wave hem
    cloak(g, [[7, 3], [5, 8], [2.5, 15], [0.8, 22], [23.2, 22], [21.5, 15], [19, 8], [17, 3]], hemAt(20.4, 12, 11, 0.5), null, [4.5, 9.5]);
    fill(g, 0, R(10, 2, 14, 4));
    path(g, 'pale', [[8, 4], [10, 6]]); path(g, 'pale', [[16, 4], [14, 6]]);
    fill(g, 'eye', R(10, 6, 14, 10));
    over.push([10, 6, '#f0fff6'], [11, 6, '#8cffc0'], [13, 9, '#1fa070']);
    return bakeThin(g, over, RAMPS);
  })(),
};
