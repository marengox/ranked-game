// Wall style: plaster. A warm two-tone plastered wall (deeper below, lighter above) with a white-wood skirting board, a
// dado rail and a crown moulding. One cell wide, one storey (96 voxels) tall. OWNER: home-art-furniture-b.
import { wallTile } from '../lib/furniture-b.js';

const LOW = '#ead8b4', UP = '#f3e8cf', TRIM = '#f4ead4', LINE = '#c9b48c', SKIRT = '#efe4cc';

export default {
  id: 'plaster',
  tile: () => wallTile((x, y) => {
    if (y < 6) return [y === 0 ? '#d8c8a8' : SKIRT, 4];            // skirting board
    if (y === 6) return [LINE, 4];                                  // its shadowed top edge
    if (y >= 39 && y < 42) return [y === 39 ? LINE : y === 41 ? '#fbf3e2' : TRIM, 4]; // dado rail
    if (y >= 92) return [y === 92 ? LINE : y === 95 ? '#fbf3e2' : TRIM, 4];   // crown moulding
    return [y < 39 ? LOW : UP, 3];
  }),
};
