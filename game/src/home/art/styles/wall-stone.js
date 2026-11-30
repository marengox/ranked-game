// Wall style: stone. Coursed ashlar: 8 courses of 12 voxels, blocks 16 wide, every other course shifted half a block,
// five cool greys picked per block, raised block faces over recessed mortar. OWNER: home-art-furniture-b.
import { wallTile, hash, pick, lighten, darken } from '../lib/furniture-b.js';

const GREYS = ['#8f90a6', '#9b9cb2', '#a6a7ba', '#878aa0', '#9a98ac'], MORTAR = '#5e5e74';

export default {
  id: 'stone',
  tile: () => wallTile((x, y) => {
    const c = Math.floor(y / 12), ry = y % 12, off = (c % 2) * 8, bx = (x - off + 32) % 32, bi = Math.floor(bx / 16), rx = bx % 16;
    if (ry === 11 || rx === 15) return [MORTAR, 3];
    const r = hash(c, bi, c % 2 ? 7 : 3);
    let col = pick(GREYS, r);
    if (ry === 10) col = lighten(col, 0.16);        // lit top edge
    else if (ry === 0) col = darken(col, 0.14);     // shaded bottom edge
    if (rx === 0) col = lighten(col, 0.08);
    // a hairline crack on a few blocks
    if (r > 0.82 && ry >= 4 && ry <= 7 && rx === 5 + (ry - 4)) col = darken(col, 0.28);
    return [col, 4];
  }),
};
