// Winter's Heart (main hand, legendary, glacier season winner): the 24x24 inventory icon.
import { iconGrid, bake, fill, R, E } from './lib/kit.js';
import { heart } from './lib/art-legendary.js';

const RAMPS = {
  wst: ['#f2f9ff', '#b4cdea', '#8aa6d2', '#5a74a6', '#0e1840'],
  wst2: ['#f2f9ff', '#b4cdea', '#8aa6d2', '#5a74a6', '#0e1840'],
  wcuff: ['#ffffff', '#d4f0ff', '#8fd0f0', '#4a9acc', '#0c2a50'],
  wgrip: ['#6a86b8', '#41578a', '#32446e', '#233252', '#080e22'],
  fa: ['#ffffff', '#f0fdff', '#c0f2ff', '#82d4f4', '#0c2a50'],
  fb: ['#f0fdff', '#b4eeff', '#74d0f4', '#42a0dc', '#0c2a50'],
  fc: ['#b4eeff', '#74d0f4', '#42a0dc', '#2c72b8', '#0c2a50'],
  fd: ['#74d0f4', '#42a0dc', '#2c72b8', '#204c94', '#0c2a50'],
  core: ['#ffffff', '#ffffff', '#e8fcff', '#aeeeff', '#42a0dc'],
};

export default {
  id: 'winters-heart',
  icon: (() => {
    const g = iconGrid();
    for (let i = 0; i < 15; i++) { const x = 3 + i * 0.8, y = 22 - i; fill(g, 'wst', R(x - 1, y - 0.5, x + 1, y + 1)); }
    const H = heart(14.5, 8.5, 13);
    fill(g, 'fa', H.left); fill(g, 'fb', H.right); fill(g, 'fb2', H.lowL); fill(g, 'fc', H.lowR);
    fill(g, 'core', E(14, 8.7, 2, 2));
    return bake(g, [[10, 5, '#ffffff'], [11, 5, '#ffffff']], RAMPS);
  })(),
};
