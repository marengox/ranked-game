// Wildbloom Sandals (feet, rare): the 24x24 inventory icon.
import { iconGrid, bake, fill, R, P, OR } from './lib/kit.js';
import { WILD } from './lib/art-sets-warm.js';

const BUD = '#ff9ec4', STEM = '#4cae52', STEM_D = '#2c7a38';

export default {
  id: 'wildbloom-sandals',
  icon: (() => {
    const g = iconGrid(), over = [];
    // a sandal in three-quarter view: a woven sole with a toe loop, a heel strap, a sage ankle cuff tied with a flower, a sprout at the heel
    fill(g, 'reed', P([[3, 16.5], [18, 16.5], [21.5, 18.4], [21.5, 20.6], [19, 22], [5, 22], [2.4, 20.4]]));
    fill(g, 'reed2', P([[2.4, 19], [21.5, 19], [21.5, 20.6], [19, 22], [5, 22], [2.4, 20.4]]));
    fill(g, 'reed3', OR(R(5, 16.5, 7, 19), R(11, 16.5, 13, 19), R(17, 17, 19, 19.4), R(8, 19, 10, 22), R(14, 19, 16, 22)));
    fill(g, 'reed', P([[4, 12], [6.6, 12], [7.6, 16.6], [4.2, 16.6]]));                     // heel strap
    fill(g, 'reed', P([[10.4, 12.4], [13, 12.4], [16.2, 16.6], [13.4, 16.6]]));            // instep strap
    fill(g, 'reed2', P([[16.2, 12.6], [18.8, 14], [19.2, 17], [16.6, 16.8]]));              // toe loop
    fill(g, 'sage', R(3.6, 7.6, 12.6, 12.8));                                                  // ankle cuff
    fill(g, 'sage2', R(3.6, 7.6, 12.6, 9.4));
    fill(g, 'bloom', OR(R(7, 9, 12, 10), R(8, 8, 11, 12), R(7.6, 8.6, 11.4, 11.4)));
    over.push([9, 10, '#ffd34d']);
    fill(g, 'leaf', P([[11.4, 8.6], [15, 6.6], [14, 10]]));
    fill(g, 'leaf', R(1, 12, 2.2, 17)); over.push([1, 12, BUD], [1, 13, STEM], [1, 14, STEM], [2, 15, STEM_D]);
    return bake(g, over, WILD);
  })(),
};
