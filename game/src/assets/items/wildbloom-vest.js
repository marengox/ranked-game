// Wildbloom Vest (torso, rare): the 24x24 inventory icon.
import { iconGrid, bake, fill, P, AND } from './lib/kit.js';
import { WILD, CLOVER5, stamp } from './lib/art-sets-warm.js';

const THREAD = '#f6eed8', SHADE = '#cdbd92', PIPE = '#c9f2a0', STITCH = '#b8ec96';

const RAMPS = { ...WILD, vest: ['#b4ec8c', '#54b45a', '#3c964a', '#286c3a', '#0e2c18'], shirt: ['#fffaf0', '#f0e6cc', '#d4c8a8', '#b0a484', '#2e2a1c'] };

export default {
  id: 'wildbloom-vest',
  icon: (() => {
    const g = iconGrid(), over = [];
    const sl = [P([[7, 4], [3.5, 8], [4.5, 12.5], [8, 11]]), P([[17, 4], [20.5, 8], [19.5, 12.5], [16, 11]])];
    fill(g, 'vest', AND(P([[7, 4], [17, 4], [18, 20.5], [6, 20.5]]), (x, y) => y < 20.4 - 2.2 * Math.abs((((x / 3.4) % 1) * 2) - 1)));
    fill(g, 'vest3', sl[0]); fill(g, 'vest2', sl[1]);
    fill(g, 'shirt', P([[9.6, 4], [14.4, 4], [12, 11.4]]));
    over.push([9, 5, PIPE], [9, 6, PIPE], [10, 7, PIPE], [10, 8, PIPE], [11, 9, PIPE], [11, 10, PIPE], [15, 5, PIPE], [15, 6, PIPE], [14, 7, PIPE], [14, 8, PIPE], [13, 9, PIPE], [13, 10, PIPE]);
    stamp(g, over, CLOVER5, 7, 13, THREAD, SHADE);
    stamp(g, over, CLOVER5, 13, 13, THREAD, SHADE);
    over.push([12, 12, STITCH], [12, 13, STITCH], [12, 15, '#ff9ec4'], [12, 17, '#ff9ec4']);
    return bake(g, over, RAMPS);
  })(),
};
