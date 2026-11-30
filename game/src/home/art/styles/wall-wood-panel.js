// Wall style: wood panel. Raised-panel wainscot below a chair rail (two panels per cell, stiles and rails proud, the
// panels recessed), vertical tongue-and-groove boards above, a skirting at the foot and a crown at the top.
// Warm woods in the game's palette. OWNER: home-art-furniture-b.
import { wallTile, hash, pick, lighten, darken, PAL } from '../lib/furniture-b.js';

const W = PAL.wood, BOARDS = ['#a06c3e', '#a8744a', '#98643a', '#ac7a4c'];

export default {
  id: 'wood-panel',
  tile: () => wallTile((x, y) => {
    if (y < 6) return [y === 5 ? W.pl : y === 0 ? W.dk : W.lt, 4];                        // skirting
    if (y >= 38 && y < 42) return [y === 41 ? lighten(W.pl, 0.15) : y === 38 ? W.dk : W.pl, 4];  // chair rail
    if (y >= 92) return [y === 95 ? lighten(W.pl, 0.15) : y === 92 ? W.dk : W.pl, 4];     // crown
    if (y < 38) {                                                                          // wainscot: two panels
      const px = x % 16, inStile = px < 2 || px >= 14 || y < 8 || y >= 36;
      if (inStile) return [W.lt, 4];
      const inner = px === 2 || px === 13 || y === 8 || y === 35;                          // the bevel round the panel
      return [inner ? (px === 2 || y === 35 ? W.pl : W.md) : '#8c5c34', 2];
    }
    const b = Math.floor(x / 8), bx = x % 8;                                              // upper wall: vertical boards
    if (bx === 0) return ['#5e3a22', 3];
    let col = pick(BOARDS, hash(b, 5, 2));
    if (bx === 1) col = lighten(col, 0.1);
    if (bx === 7) col = darken(col, 0.1);
    return [col, 4];
  }),
};
