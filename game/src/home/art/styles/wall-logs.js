// Wall style: logs. A log cabin wall: 8 round logs of 12 voxels, each bulging out of the wall (a half-round profile that
// the lights catch), dark chinking in the seams, three warm tones, a long grain streak and a knot on some logs.
// The tile repeats along the wall, so every streak and knot lives inside its own cell. OWNER: home-art-furniture-b.
import { wallTile, hash, pick, lighten, darken } from '../lib/furniture-b.js';

const TONES = ['#a2703f', '#966638', '#aa7a46'], CHINK = '#4a3220';
const DEPTH = [1, 2, 3, 3, 4, 4, 4, 4, 3, 3, 2, 1];                       // rows of one log: the half-round bulge

export default {
  id: 'logs',
  tile: () => wallTile((x, y) => {
    const c = Math.floor(y / 12), ry = y % 12, h = hash(c, 9, 4);
    if (ry === 0 || ry === 11) return [CHINK, DEPTH[ry]];
    let col = pick(TONES, hash(c, 3, 1));
    col = ry >= 8 ? lighten(col, 0.04 + 0.015 * (ry - 8)) : ry <= 2 ? darken(col, 0.18 - 0.04 * ry) : col; // lit top, shaded belly
    const streak = 3 + Math.floor(h * 10);                                   // a grain line along the log
    if ((ry === 5 || ry === 7) && x >= streak + (ry === 7 ? 6 : 0) && x < streak + (ry === 7 ? 6 : 0) + 9 && x < 31) col = darken(col, 0.2);
    const kx = 6 + Math.floor(hash(c, 1, 8) * 18);                           // a knot on about one log in two
    if (h > 0.5 && ry >= 4 && ry <= 7 && x >= kx && x < kx + 4) col = (ry === 5 || ry === 6) && x > kx && x < kx + 3 ? darken(col, 0.45) : darken(col, 0.25);
    return [col, DEPTH[ry]];
  }),
};
