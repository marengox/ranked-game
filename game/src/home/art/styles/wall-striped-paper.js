// Wall style: striped wallpaper. Sage stripes edged with gold pin lines on cream, a white-wood skirting, a gold line and
// a frieze of small sage diamonds under the picture rail. One cell wide, one storey tall. OWNER: home-art-furniture-b.
import { wallTile, PAL, lighten } from '../lib/furniture-b.js';

const CREAM = '#efe6cf', SAGE = '#86b09a', PIN = '#cfa94c', TRIM = '#f4ead4', LINE = '#c9b48c';

export default {
  id: 'striped-paper',
  tile: () => wallTile((x, y) => {
    if (y < 6) return [y === 0 ? '#d8c8a8' : '#efe4cc', 4];                 // skirting
    if (y === 6) return [LINE, 4];
    if (y >= 94) return [y === 95 ? '#fbf3e2' : TRIM, 4];                    // picture rail
    if (y === 93) return [LINE, 4];
    if (y >= 85) {                                                           // frieze: diamonds every 8 voxels
      if (y === 85 || y === 91) return [PIN, 3];
      const dx = Math.abs((x % 8) - 3.5), dy = Math.abs(y - 88);
      return [dx + dy <= 2.5 ? SAGE : CREAM, 3];
    }
    const px = x % 16;                                                       // stripes
    const col = px === 0 || px === 7 ? PIN : px < 7 ? SAGE : CREAM;
    return [col, 3];
  }),
};
