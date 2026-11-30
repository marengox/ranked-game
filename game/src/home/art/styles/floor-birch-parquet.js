// Floor style: birch parquet. A basket weave of 8 x 8 blocks, each two boards wide, the boards turning 90 degrees from
// block to block, with a groove round every board. Carries its own ramps. Art: home-art-furniture-a.
import { floorStyle } from '../lib/furniture-a.js';

export default floorStyle('floor-birch-parquet',
  { la: '#ecce8c', lb: '#e2c280', da: '#d8b474', db: '#ceaa68', groove: '#a88850' },
  (x, z) => {
    const bx = x >> 3, bz = z >> 3, lx = x & 7, lz = z & 7, alongX = (bx + bz) % 2 === 0;
    const across = alongX ? lz : lx, along = alongX ? lx : lz;
    if (across === 3 || across === 7 || along === 0) return ['groove', 1]; // board edges (two boards per block)
    return [(alongX ? 'l' : 'd') + (across < 3 ? 'a' : 'b'), 0];
  });
