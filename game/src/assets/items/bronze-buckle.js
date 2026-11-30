// Bronze Buckle (belt, uncommon): the 24x24 inventory icon.
import { iconGrid, bake, fill, R, P, OR } from './lib/kit.js';

const HI = '#ffe2b4', HOLE = '#26120a', PRONG = '#ffcf94', STITCH = '#8c6446';

// dark strap leather: deep brown so the bronze stands out
const STRAP = { strap: ['#8a6246', '#5c3e2e', '#47301f', '#321f15', '#120a06'] };

export default {
  id: 'bronze-buckle',
  icon: (() => {
    const g = iconGrid();
    // a belt laid out flat: a bronze frame buckle at the left end, the strap running through it to a pointed tip
    fill(g, 'bronze', R(1, 3, 11, 21));
    fill(g, 0, R(3.5, 5.5, 8.5, 18.5));
    fill(g, 'strap', OR(R(4, 8, 19, 16), P([[19, 8], [23, 12], [19, 16]])));
    fill(g, 'strap2', R(4, 8, 19, 9.5));
    const over = [];
    for (let x = 3; x < 9; x++) over.push([x, 12, PRONG]);
    over.push([2, 4, HI], [3, 4, HI], [4, 4, HI], [2, 5, HI], [2, 6, HI], [2, 7, HI]);
    for (const x of [13, 16, 19]) over.push([x, 12, HOLE]);
    for (let x = 12; x < 19; x += 2) over.push([x, 9, STITCH]);
    return bake(g, over, STRAP);
  })(),
};
