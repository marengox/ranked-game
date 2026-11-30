// Tidecaller Trident (main hand, epic): the 24x24 inventory icon.
import { iconGrid, bakeThin, fill } from './lib/kit.js';

const RAMPS = {
  pearl: ['#f4fffa', '#b4efdc', '#6cc0b4', '#38848c', '#0a2c34'],     // tines: pale sea steel
  shaft: ['#58b8a8', '#1f7c80', '#18606a', '#10424e', '#04181e'],      // shaft: deep teal
  tent: ['#c4f4de', '#62d0ae', '#40a898', '#2a7a80', '#082a30'],       // the Kraken's tentacle
  coral: ['#ffe4ec', '#f4a0b8', '#d8688c', '#9c3c60', '#3a1020'],      // pink coral
  coral2: ['#ffe2bc', '#ffa070', '#e0644a', '#a03a30', '#380c0c'],    // orange coral
  iris: ['#fff2a8', '#ffb838', '#e08a1c', '#a05010', '#2e1604'],       // the Kraken's eye
};

const SUCKER = '#f4a0b8', PEARL = '#ffffff', PUPIL = '#0c0c18';

export default {
  id: 'kraken-trident',
  icon: (() => {
    const g = iconGrid(), over = [];
    const R2 = (x0, y0, x1, y1) => (x, y) => x >= x0 && x < x1 && y >= y0 && y < y1;
    // an upright trident: three tines on a U-shaped base, coral on the collar, the tentacle round the shaft
    fill(g, 'shaft', R2(11, 15, 13, 23));
    fill(g, 'pearl', R2(11, 1, 13, 12)); fill(g, 'pearl', R2(4, 3, 6, 12)); fill(g, 'pearl', R2(18, 3, 20, 12));
    fill(g, 'pearl', R2(4, 10, 20, 13)); fill(g, 'pearl', R2(7, 12, 17, 14));
    fill(g, 'pearl', R2(3, 5, 4, 8)); fill(g, 'pearl', R2(20, 5, 21, 8)); // barbs
    for (const y of [17, 21]) fill(g, 'tent', R2(10, y, 14, y + 1.5));
    fill(g, 'coral', R2(8, 13, 12, 16)); fill(g, 'coral2', R2(12, 13, 16, 16)); fill(g, 'coral', R2(5, 12, 8, 14)); fill(g, 'coral2', R2(16, 12, 19, 14)); fill(g, 'coral', R2(10, 16, 14, 17));
    fill(g, 'iris', R2(11, 10, 13, 12)); over.push([12, 11, '#0c0c18'], [11, 10, '#fff2a8'], [9, 14, '#ffffff'], [17, 13, '#ffffff'], [11, 18, SUCKER]);
    return bakeThin(g, over, RAMPS);
  })(),
};
