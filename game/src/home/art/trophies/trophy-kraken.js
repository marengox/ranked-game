// Kraken trophy (April, Meadow route): the pond monster, a teal dome with one huge amber eye, lily pads and flowers on its crown,
// two pink-studded tentacles curling up. Echoes src/voxel/bosses/kraken.js. Contract: docs/ranked-game-home.md "Home art modules".
import { defineTrophy, pick, tier, oct } from '../lib/trophies.js';

export default defineTrophy({
  id: 'trophy-kraken', theme: 'meadow', numeral: 'IV', height: 44,
  ramps: { ...pick('meadow', { body: 'kr', body2: 'kr2', dark: 'krd', white: 'eyew', iris: 'iris', pupil: 'pup', pad: 'leafy', bloom: 'bloom' }), gold: ['#fff2a8', '#ffd34d', '#e8a030', '#a86818', '#3a2008'] },
  paint: (c, { top }) => {
    const y = top;
    // a ring of foam, then a squat dome (octagonal tiers) with its one huge eye
    c.fill('white', tier(oct(10, 3), y, y + 1));
    const dome = (x, yy, z) => false;
    const tiers = [[9, 3, 1, 4], [9, 3, 4, 9], [8, 3, 9, 12], [6, 2, 12, 14]];
    const body = (x, yy, z) => tiers.some(([r, n, a, b]) => tier(oct(r, n), y + a, y + b)(x, yy, z));
    c.fill('body', body);
    c.fill('body2', tier(oct(6, 2), y + 12, y + 14));
    const lens = (y0, hws) => hws.forEach((hw, i) => c.fill(hw[1], (x, yy, z) => body(x, yy, z) && yy >= y + y0 + i && yy < y + y0 + i + 1 && Math.abs(x) <= hw[0] && z > 4));
    lens(3, [[2, 'white'], [4, 'white'], [5, 'white'], [5, 'white'], [5, 'white'], [5, 'white'], [4, 'white'], [2, 'white']]);
    lens(5, [[2, 'iris'], [3, 'iris'], [3, 'iris'], [3, 'iris'], [3, 'iris'], [2, 'iris']]);
    c.fill('pupil', (x, yy, z) => body(x, yy, z) && z > 4 && Math.abs(x) < 1.5 && yy >= y + 5 && yy < y + 11);
    c.fill('white', (x, yy, z) => body(x, yy, z) && z > 4 && x >= -3 && x < -1 && yy >= y + 9 && yy < y + 10);
    // lily pads and two flowers on the crown
    c.fill('pad', tier(oct(5, 2), y + 14, y + 15));
    c.box('pad', 3, y + 15, -3, 7, y + 16, 1);
    c.box('bloom', -3, y + 15, 0, -1, y + 17, 2).box('gold', -2, y + 17, 1, -1, y + 18, 2);
    c.box('bloom', 1, y + 15, 2, 3, y + 17, 4).box('gold', 1, y + 17, 3, 2, y + 18, 4);
    // two tentacles of stacked blocks that rise from the foam and curl over; pink suckers
    const st = (list) => list.forEach(([x0, y0, y1, z]) => c.box('body', x0, y + y0, z, x0 + 3, y + y1, z + 3));
    st([[-12, 1, 6, 1], [-12, 6, 10, 2], [-11, 10, 13, 2], [-9, 13, 15, 2], [-7, 15, 17, 2]]);
    st([[9, 1, 5, 0], [10, 5, 9, 0], [10, 9, 12, -1], [8, 12, 14, -2], [6, 14, 16, -2]]);
    for (const [x, yy, z] of [[-9, 4, 2], [-9, 8, 3], [-8, 12, 3], [9, 3, 1], [9, 7, 1], [10, 11, 0]]) c.box('bloom', x, y + yy, z, x + 1, y + yy + 1, z + 1);
  },
  light: { color: '#ffd34d', intensity: 0.3, distance: 80, at: [0, 24, 10] },
});
