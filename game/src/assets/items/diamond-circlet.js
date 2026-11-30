// Diamond Circlet (head, epic): the 24x24 inventory icon.
import { iconGrid, bake, fill, P, OR, band } from './lib/kit.js';

const WHITE = '#ffffff', ICE = '#d4f0ff', BLUE = '#6fb3ff', DEEP = '#2e62d9';

const BAND = { band: ['#ffffff', '#e4edf8', '#b4c6dc', '#8499b6', '#1c2838'] };

// A four-point sparkle centred on pixel (x, y): white cross with pale-blue tips.
function sparkle(over, x, y, arm) {
  over.push([x, y, WHITE]);
  for (let i = 1; i <= arm; i++) { const c = i === arm ? ICE : WHITE; over.push([x - i, y, c], [x + i, y, c], [x, y - i, c], [x, y + i, c]); }
}

export default {
  id: 'diamond-circlet',
  icon: (() => {
    const g = iconGrid(), over = [];
    // a circlet seen from the front: the band as a shallow arc, two small points and the big stone in the middle
    fill(g, 'band', P([[2, 14], [3.5, 17], [8, 19], [16, 19], [20.5, 17], [22, 14], [20, 14], [19, 15.5], [15, 17], [9, 17], [5, 15.5], [4, 14]]));
    fill(g, 'band2', OR(P([[3.5, 15], [5, 8.5], [8, 15.5]]), P([[20.5, 15], [19, 8.5], [16, 15.5]])));
    fill(g, 'diamond', P([[12, 2], [16.5, 9], [12, 18], [7.5, 9]]));
    over.push([11, 5, WHITE], [11, 6, WHITE], [10, 8, WHITE], [11, 8, ICE], [10, 9, ICE], [12, 11, BLUE], [13, 12, BLUE], [13, 10, BLUE], [12, 14, DEEP]);
    for (const x of [6, 9, 15, 18]) over.push([x, 18, '#b4c6dc']);
    sparkle(over, 19, 4, 2);
    return bake(g, over, BAND);
  })(),
};
