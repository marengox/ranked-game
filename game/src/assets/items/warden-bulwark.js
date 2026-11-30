// Warden's Bulwark (off hand, epic): the 24x24 inventory icon.
import { iconGrid, bakeThin, fill, P, E, shrink, line } from './lib/kit.js';

const RAMPS = {
  rim: ['#ffd69a', '#d89a4a', '#a8682a', '#6e4018', '#241006'],       // bronze, as on the boss's own shield
  plate: ['#eef2e0', '#b8c2aa', '#8e9a82', '#5e6a58', '#1c2418'],     // the Warden's grey-green stone armour
  vine: ['#b8f08a', '#58b84a', '#3f9440', '#2a6a30', '#0a2010'],
  leaf: ['#d4ff9e', '#62c25a', '#43a24a', '#2c7a38', '#10301a'],
  boss: ['#fff6b8', '#f2c94c', '#d09c2a', '#9a6a14', '#2e1d06'],     // gold
  wood: ['#d9aa6a', '#b07c44', '#8c5c30', '#6a4220', '#2e1a0c'],
  strap: ['#a8784c', '#7a5030', '#5e3c22', '#3e2614', '#1a0e06'],
};

export default {
  id: 'warden-bulwark',
  icon: (() => {
    const g = iconGrid(), over = [];
    const sh = P([[5, 2], [19, 2], [20, 3.5], [20, 14], [17, 19], [12, 23], [7, 19], [4, 14], [4, 3.5]]);
    fill(g, 'rim', sh);
    fill(g, 'plate', shrink(sh, 1)); fill(g, 'plate2', shrink(shrink(sh, 1), 2));
    for (const [a, b, c, d] of [[3, 2, 8, 7], [8, 7, 9, 10], [21, 3, 16, 7], [16, 7, 15, 10], [9, 13, 5, 16], [5, 16, 8, 19], [15, 13, 19, 16], [19, 16, 16, 19]]) { line(g, 'vine', a, b, c, d); line(g, 'vine2', a + 1, b, c + 1, d); }
    fill(g, 'rim', E(12, 10, 4.6, 4.6)); fill(g, 'boss', E(12, 10, 3.4, 3.4)); over.push([11, 8, '#fffbe0']);
    for (const [x, y] of [[6, 5], [18, 5], [7, 17], [17, 17]]) fill(g, 'leaf', (px, py) => (px === x + 0.5 || px === x + 1.5) && py === y + 0.5);
    for (const [x, y, c] of [[3, 3, '#ffc4dc'], [20, 14, '#ffffff']]) { for (const [dx, dy] of [[0, -1], [-1, 0], [1, 0], [0, 1]]) { g.m[(y + dy) * g.w + x + dx] = 'leaf'; over.push([x + dx, y + dy, c]); } g.m[y * g.w + x] = 'leaf'; over.push([x, y, '#ffd34d']); }
    return bakeThin(g, over, RAMPS);
  })(),
};
