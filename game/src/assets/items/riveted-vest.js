// Riveted Iron Vest (torso, uncommon): the 24x24 inventory icon. The humblest rank piece: a dark leather vest with two plain
// iron-grey plates riveted to the chest and one small pale accent in the Iron rank colour.
import { iconGrid, bake, fill, R, P, OR } from './lib/kit.js';
import { TIER } from '../icons/index.js';

const IRON = TIER[1], RIVET = '#e4e7ee', SEAM = '#1e120a';

const MAT = {
  vest: ['#7a5438', '#523624', '#3c2618', '#291a0f', '#0e0804'],
  vestLo: ['#5e3e28', '#3c2618', '#2c1a10', '#1e1109', '#0a0502'],
  slate: ['#a4aab8', '#7a8090', '#5e6474', '#454a58', '#14161e'],
  slateLo: ['#8a90a0', '#646a7a', '#4c515f', '#363a46', '#101218'],
  accent: ['#e0dad2', IRON, '#7a756e', '#5a554f', '#1c1a18'],
};

export default {
  id: 'riveted-vest',
  icon: (() => {
    const g = iconGrid();
    // the leather vest: a body with two shoulder straps and short armholes, a round neck hole, a straight hem
    fill(g, 'vest', OR(P([[6, 5], [10, 5], [10, 8], [6, 8]]), P([[14, 5], [18, 5], [18, 8], [14, 8]]), P([[5, 7], [19, 7], [18, 21], [6, 21]])));
    fill(g, 0, P([[10, 4], [14, 4], [12, 8.5]]));
    fill(g, 'vestLo', R(6, 19, 18, 21));
    fill(g, 0, OR(P([[5, 7], [5, 13], [4, 7]]), P([[19, 7], [19, 13], [20, 7]])));
    // the plates: an upper chest plate and a narrower lower one, one pixel of leather between them
    fill(g, 'slate', R(7.5, 9, 16.5, 14));
    fill(g, 'slateLo', R(8.5, 15, 15.5, 19));
    const ov = [];
    for (const [x, y] of [[8, 9], [15, 9], [8, 13], [15, 13], [9, 15], [14, 15], [9, 18], [14, 18]]) ov.push([x, y, RIVET]);
    // the rank accent: a small pale diamond studded in the middle of the upper plate
    ov.push([12, 10, '#cfc9c1'], [11, 11, '#cfc9c1'], [12, 11, '#f0ece6'], [13, 11, '#cfc9c1'], [12, 12, IRON]);
    // a lace seam down the lower plate
    ov.push([11, 16, SEAM], [11, 17, SEAM]);
    return bake(g, ov, MAT);
  })(),
};
