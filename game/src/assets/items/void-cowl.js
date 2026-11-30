// Cowl of the Void (head, epic): the 24x24 inventory icon.
import { iconGrid, bake, fill, P, E } from './lib/kit.js';

const RAMPS = {
  cowl: ['#6a46b0', '#2a1a4c', '#1e1238', '#120a26', '#04020a'],   // the cloth
  rift: ['#1a1238', '#0a0818', '#0a0818', '#05030d', '#05030d'],   // the void inside
  nebula: ['#241650', '#150c34', '#150c34', '#0a0620', '#0a0620'],  // a faint nebula band
};

const LIT = '#b48cff', LIT_D = '#7a2cd0', LIT_DD = '#4a1490';

        // violet rim light on the opening
const STAR = { w: '#ffffff', c: '#9be8ff', p: '#ffc4dc', y: '#ffe27a', l: '#c8b0ff' };

export default {
  id: 'void-cowl',
  icon: (() => {
    const g = iconGrid(), over = [];
    // a pointed hood seen from the front, its opening full of stars
    fill(g, 'cowl', P([[3, 22], [4, 13], [8, 7], [13, 2], [14, 6], [17, 9], [20, 14], [21, 22], [18, 22.5], [12, 20], [6, 22.5]]));
    fill(g, 'cowl2', P([[2, 22], [22, 22], [20.5, 23.5], [12, 24], [3.5, 23.5]]));
    fill(g, 'rift', E(12, 14.5, 5.4, 6.4));
    over.push([6, 13, LIT_D], [6, 16, LIT_D], [8, 9, LIT], [9, 8, LIT], [15, 9, LIT_D], [17, 12, LIT_D], [17, 17, LIT_D], [8, 20, LIT_D], [10, 21, LIT_D], [14, 21, LIT_DD]);
    over.push([10, 11, STAR.w], [14, 12, STAR.c], [12, 15, STAR.p], [9, 16, STAR.y], [14, 17, STAR.w], [11, 18, STAR.l], [12, 12, STAR.l], [11, 12, STAR.l], [13, 12, STAR.l]);
    return bake(g, over, RAMPS);
  })(),
};
