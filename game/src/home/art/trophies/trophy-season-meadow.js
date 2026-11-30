// Meadow route champion (Apr-Jun): a gold loving cup with two big loop handles, vine leaves climbing the bowl, a bouquet of pink,
// orange and violet flowers bursting from its mouth. Contract: docs/ranked-game-home.md "Home art modules".
import { defineTrophy, pick, tier, oct, rect, Box, AND, NOT } from '../lib/trophies.js';

export default defineTrophy({
  id: 'trophy-season-meadow', theme: 'meadow', size: 'season', numeral: 'II', height: 70,
  ramps: { ...pick('meadow', { gold: 'lamp', leaf: 'hedge', leaf2: 'sprout', pink: 'bloom', red: 'bloomR', violet: 'viris', white: 'eyew', stem: 'hedge2', soil: 'wood' }), core: ['#fff2a8', '#ffd34d', '#e8a030', '#a86818', '#3a2008'], gemP: ['#ffffff', '#ffc4dc', '#ff9ec4', '#d8689a', '#5a1f3a'] },
  paint: (c, { top }) => {
    const y = top;
    // foot, stem with a knob, the wide bowl, a thick gold rim
    c.fill('gold', tier(oct(10, 3), y, y + 2));
    c.fill('gold', tier(oct(7, 2), y + 2, y + 4));
    c.fill('gold', tier(rect(3, 3, 1), y + 4, y + 11));
    c.fill('gold', tier(oct(5, 2), y + 7, y + 10));
    c.fill('gold', tier(oct(6, 2), y + 11, y + 13));
    c.fill('gold', tier(oct(8, 3), y + 13, y + 17));
    c.fill('gold', tier(oct(10, 3), y + 17, y + 22));
    c.fill('gold', tier(oct(11, 3), y + 22, y + 27));
    c.fill('gold', tier(oct(12, 3), y + 26, y + 29));
    c.clear(tier(oct(10, 3), y + 27, y + 30));
    c.fill('soil', tier(oct(10, 3), y + 25, y + 27));
    c.fill('leaf2', tier(oct(10, 3), y + 27, y + 28));
    // a band of leaf-and-bloom relief on the bowl front: leaves left and right, a pink gem in the middle
    for (const [x, yy] of [[-6, 17], [-3, 19], [3, 19], [6, 17]]) c.box('leaf', x - 1, y + yy, 10, x + 2, y + yy + 2, 11);
    c.box('leaf', -8, y + 21, 10, -5, y + 22, 11).box('leaf', 5, y + 21, 10, 8, y + 22, 11);
    c.box('gemP', -2, y + 19, 11, 2, y + 23, 12);
    c.box('gemP', -1, y + 23, 11, 1, y + 24, 12).box('gemP', -1, y + 18, 11, 1, y + 19, 12);
    c.box('core', 0, y + 20, 12, 1, y + 22, 13);
    // two big loop handles
    for (const s of [-1, 1]) {
      const x0 = s > 0 ? 11 : -17;
      c.fill('gold', (x, yy, z) => Math.abs(z) < 2 && x >= x0 && x < x0 + 6 && yy >= y + 14 && yy < y + 27 && !(x >= x0 + (s > 0 ? 0 : 2) && x < x0 + (s > 0 ? 4 : 6) && yy >= y + 17 && yy < y + 24));
    }
    // the bouquet: stems and leaves, then a flower head every few voxels
    const flower = (x, yy, z, petal, r = 2) => { c.box(petal, x - r, y + yy, z - 1, x + r, y + yy + 2 * r - 1, z + 1); c.box(petal, x - r + 1, y + yy - 1, z - 1, x + r - 1, y + yy, z + 1); c.box('core', x - 1, y + yy + r - 1, z - 1, x + 1, y + yy + r, z + 2); };
    for (const [x, h, z] of [[-6, 38, 1], [-2, 42, -1], [2, 40, 2], [6, 37, 0], [0, 36, 4], [-4, 34, 5], [4, 34, 5]]) c.box('stem', x, y + 28, z, x + 1, y + h, z + 1);
    flower(-6, 38, 1, 'pink'); flower(-2, 42, -1, 'red', 3); flower(2, 40, 2, 'violet'); flower(6, 37, 0, 'white'); flower(0, 36, 4, 'pink'); flower(-4, 34, 5, 'red'); flower(4, 34, 5, 'violet');
    c.box('leaf', -9, y + 28, 0, -6, y + 30, 3).box('leaf', 7, y + 28, -2, 10, y + 30, 1).box('leaf', -1, y + 28, 6, 3, y + 30, 8);
  },
  light: { color: '#ffd34d', intensity: 0.45, distance: 100, at: [0, 50, 8] },
});
