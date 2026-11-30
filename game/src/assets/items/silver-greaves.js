// Silver Greaves (feet, uncommon): the 24x24 inventory icon.
import { iconGrid, bake, fill, R, P } from './lib/kit.js';

const STRAP = '#4a2e1c', BUCKLE = '#ffcf94', WHITE = '#ffffff';

// polished silver, a touch bluer and darker than the shared silver so the plates keep their form
const PLATE = { plate: ['#ffffff', '#d6deec', '#a6b2ca', '#6f7c9c', '#171c2c'], cuff: ['#eef3ff', '#b4bfd6', '#8693b0', '#5c6886', '#171c2c'] };

export default {
  id: 'silver-greaves',
  icon: (() => {
    const g = iconGrid();
    // a greave seen from the side: steel cuff, silver shin plate, sabaton with a pointed toe
    fill(g, 'plate', R(7, 5, 15, 16));
    fill(g, 'cuff', P([[5, 2], [17, 2], [16, 6], [6, 6]]));
    fill(g, 'plate2', P([[6, 15], [15, 15], [19, 16.5], [22, 19], [22, 21], [5, 21], [5, 17]]));
    const o = [[8, 7, WHITE], [8, 8, WHITE], [8, 9, WHITE], [6, 3, WHITE], [7, 3, WHITE], [8, 3, WHITE]];
    for (let x = 7; x < 15; x++) o.push([x, 11, STRAP]);
    o.push([13, 11, BUCKLE], [20, 18, WHITE], [19, 18, WHITE]);
    return bake(g, o, PLATE);
  })(),
};
