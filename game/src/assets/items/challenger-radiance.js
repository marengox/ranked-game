// Challenger's Radiance (aura, legendary): the aura the scene draws and the 24x24 inventory icon.
import { iconGrid, bake, fill, R, P } from './lib/kit.js';
import { RANK } from './lib/art-ranks.js';

const FIRE = {
  red: ['#ff9a8a', RANK.challenger, '#d63a32', '#8e1c24', '#3a0810'],
  gold: ['#fff6b8', '#ffc83a', '#f29a22', '#c2601a', '#4a1c06'],
  core: ['#ffffff', '#fff6c8', '#ffe27a', '#ffc83a', '#7a3a0a'],
};

export default {
  id: 'challenger-radiance',
  aura: { kind: 'rising', particle: 'ember', colors: [RANK.challenger, '#ff7a2a', '#ffc83a', '#ffd24a', '#fff3b0'], density: 1, size: 1.2 },
  icon: (() => {
    const g = iconGrid(), over = [];
    // three red tongues (the middle one tallest) round a gold flame with a white-hot core, and two sparks rising off it
    fill(g, 'red', P([[12, 0.5], [14.6, 9], [17.4, 3.4], [18.8, 10.5], [21, 14], [20.6, 18.5], [17, 22.8], [7, 22.8], [3.4, 18.5], [3, 14], [5.2, 10.5], [6.6, 3.4], [9.4, 9]]));
    fill(g, 'gold', P([[12, 6], [14.2, 12], [16, 9.6], [17.2, 14], [16.6, 18.6], [14, 21.4], [10, 21.4], [7.4, 18.6], [6.8, 14], [8, 9.6], [9.8, 12]]));
    fill(g, 'core', P([[12, 12.4], [14, 16.6], [14, 19], [12, 21], [10, 19], [10, 16.6]]));
    fill(g, 'gold', R(1, 5, 3, 7)); fill(g, 'gold', R(21, 1, 23, 3));
    over.push([11, 15, '#ffffff'], [11, 16, '#ffffff']);
    return bake(g, over, FIRE);
  })(),
};
