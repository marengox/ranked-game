// Riddler's Mask (face, epic): the 24x24 inventory icon.
import { iconGrid, bake } from './lib/kit.js';
import { PAL, stamp, paint } from './lib/art-boss-a.js';

const RAMPS = { gold: PAL.gold, lapis: PAL.lapis, gem: PAL.eyeCyan, slit: ['#2e1d06', '#2e1d06', '#2e1d06', '#2e1d06', '#2e1d06'] };

export default {
  id: 'sphinx-mask',
  icon: (() => {
    // the mask seen from the front, drawn by hand: left half, mirrored
    const half = [
      '....GGGGGG', '..GGGGGGGG', 'GGLLLLLLLL', 'GGGGGGGGGC', '.GGGGGGGGC', '.GGGGGGGGG',
      'LLeeeeGGGG', '.GeeeeGGGG', '.GGeeeGGGG', '..GGGGGGGG', '..GLLGGGGG', '...GLLGGGG',
      '....GGGGGG', '.....GGGGG', '......GGGG', '........GG',
    ];
    const rows = half.map((r) => r + [...r].reverse().join('').replace('C', 'C'));
    const g = iconGrid(), over = [];
    stamp(g, rows, 2, 4, { G: 'gold', L: 'lapis', C: 'gem', e: 'slit' });
    // the wings: a second gold plate behind each temple
    paint(over, rows.map((r) => r.replace(/[^e]/g, '.').replace(/e/g, 'w')), 2, 4, { w: '#2e1d06' });
    over.push([5, 11, '#ffffff'], [6, 12, '#fff6b8'], [16, 11, '#fff6b8'], [10, 3, '#fff6b8'], [11, 3, '#fff6b8']);
    return bake(g, over, RAMPS);
  })(),
};
