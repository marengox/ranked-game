// Wall style: brick. Stretcher bond: 16 courses of 6 voxels (5 brick + 1 mortar), bricks 16 long (15 + joint), every
// other course shifted half a brick; five reds picked per brick, raised faces over pale recessed mortar.
// OWNER: home-art-furniture-b.
import { wallTile, hash, pick, lighten, darken } from '../lib/furniture-b.js';

const REDS = ['#b0503a', '#a24634', '#bc5a42', '#9a4030', '#c46a4a'], MORTAR = '#cdc0a6';

export default {
  id: 'brick',
  tile: () => wallTile((x, y) => {
    const c = Math.floor(y / 6), ry = y % 6, off = (c % 2) * 8, bx = (x - off + 32) % 32, bi = Math.floor(bx / 16), rx = bx % 16;
    if (ry === 5 || rx === 15) return [MORTAR, 3];
    let col = pick(REDS, hash(c, bi, 11));
    if (ry === 4) col = lighten(col, 0.14);
    else if (ry === 0) col = darken(col, 0.16);
    if (rx === 0) col = lighten(col, 0.06);
    return [col, 4];
  }),
};
