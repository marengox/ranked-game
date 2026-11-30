// Crown of the Fallen King (head, epic): the 24x24 inventory icon.
import { iconGrid, bakeThin, fill, P, E, R } from './lib/kit.js';

const RAMPS = {
  oldgold: ['#ffe9a0', '#e0b43c', '#b0801c', '#704a0c', '#241404'],  // tarnished gold
  tarnish: ['#a08850', '#74602c', '#58461e', '#3a2c10', '#1a1204'],
  velvet: ['#c0607a', '#8a3048', '#6a2038', '#461430', '#16060e'],
  ruby: ['#ffd0d6', '#ff3050', '#c81234', '#860a22', '#2a0410'],
  rubyd: ['#a08088', '#6a2030', '#561828', '#3a0e1a', '#14040a'],
};

const MOLTEN = '#ffb43a', MOLTEN_H = '#fff0a0', MOLTEN_D = '#e0501a', CRACK = '#1a0c04';

export default {
  id: 'fallen-crown',
  icon: (() => {
    const g = iconGrid(), over = [];
    const drip = { ...RAMPS, drip: ['#fff0a0', '#ffb43a', '#ff8a1f', '#d0480e', '#3a0c04'] };
    fill(g, 'velvet', E(12, 12, 8, 3));
    // five points, the middle one tallest, the left one snapped
    for (const [x, tip, w, m] of [[5, 9, 3, 'oldgold2'], [19, 6, 3, 'oldgold2'], [8.8, 5.5, 3, 'oldgold'], [15.2, 4, 3, 'oldgold'], [12, 1.5, 3.2, 'oldgold2']]) fill(g, m, P([[x - w, 14], [x + w, 14], [x, tip]]));
    fill(g, 'oldgold', R(3, 13, 21, 19)); fill(g, 'oldgold3', R(3, 13, 21, 14.4));
    fill(g, 'ruby', P([[12, 14.2], [14.6, 16.4], [12, 19], [9.4, 16.4]]));
    fill(g, 'ruby2', P([[6.4, 15], [7.8, 16.4], [6.4, 17.8], [5, 16.4]])); fill(g, 'ruby2', P([[17.6, 15], [19, 16.4], [17.6, 17.8], [16.2, 16.4]]));
    fill(g, 'drip', R(8, 19, 9, 22)); fill(g, 'drip', R(16, 19, 17, 21));
    over.push([11, 16, CRACK], [12, 17, MOLTEN], [12, 18, CRACK], [20, 14, CRACK], [20, 15, MOLTEN], [19, 16, MOLTEN_D], [20, 17, CRACK], [8, 21, MOLTEN_H], [4, 15, '#704a0c'], [4, 17, '#704a0c']);
    return bakeThin(g, over, drip);
  })(),
};
