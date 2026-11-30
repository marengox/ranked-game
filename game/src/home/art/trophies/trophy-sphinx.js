// Sphinx trophy (February, Frozen peak): the snow-lion sphinx lying on its dais, frost mane, crystal wings, a glowing rune on the
// brow. Echoes src/voxel/bosses/sphinx.js. Contract: docs/ranked-game-home.md "Home art modules".
import { defineTrophy, pick, tier, rect, Ext, AND, Box } from '../lib/trophies.js';

export default defineTrophy({
  id: 'trophy-sphinx', theme: 'glacier', numeral: 'II', height: 44,
  ramps: { ...pick('glacier', { lion: 'gLion', lion2: 'gLion2', mane: 'gMane', wing: 'gWing', dais: 'gDais', frost: 'gice', dark: 'gI2' }), rune: ['#ffffff', '#7ff6ff', '#3cc4e0', '#1c8aa8', '#0a1a40'] },
  paint: (c, { top }) => {
    c.fill('dais', tier(rect(11, 11, 3), top, top + 2));
    const y = top + 2;
    // the body lies along z: a haunch, a back that slopes, a tail curling out behind
    c.box('lion', -4, y, -9, 4, y + 6, 4);
    c.rows('lion', y + 6, [3, 3], -8, 2);
    c.box('lion2', -3, y, -11, -1, y + 2, -9).box('lion2', -1, y + 1, -12, 1, y + 3, -10);
    // forepaws stretched out in front
    c.box('lion2', -4, y, 4, -1, y + 2, 11).box('lion2', 1, y, 4, 4, y + 2, 11);
    c.box('dark', -4, y, 10, -1, y + 1, 11).box('dark', 1, y, 10, 4, y + 1, 11);
    // the mane (a blue ring), the head, the face
    c.box('mane', -7, y + 4, 1, 7, y + 13, 5);
    c.box('mane', -6, y + 13, 1, 6, y + 14, 5);
    c.rows('lion', y + 5, [4, 4, 4, 4, 4, 4], 4, 9);
    c.box('lion2', -2, y + 5, 9, 2, y + 8, 11);
    c.box('dark', -1, y + 7, 11, 1, y + 8, 12);
    c.box('rune', -3, y + 8, 9, -2, y + 9, 10).box('rune', 2, y + 8, 9, 3, y + 9, 10);
    c.box('rune', -1, y + 10, 9, 1, y + 11, 10);
    // ears
    c.box('lion', -4, y + 11, 5, -2, y + 12, 7).box('lion', 2, y + 11, 5, 4, y + 12, 7);
    // crystal wings fanned from the back
    for (const s of [-1, 1]) {
      const p = (x, h) => [x * s, y + h];
      c.fill('wing', Ext([p(3, 5), p(5, 15), p(7, 13), p(8, 19), p(10, 15), p(12, 20), p(12, 11), p(10, 8), p(6, 4)], -4, -2));
      c.fill('frost', Ext([p(8, 19), p(10, 15), p(12, 20), p(12, 17), p(10, 12)], -4, -2));
    }
  },
  light: { color: '#7ff6ff', intensity: 0.35, distance: 80, at: [0, 24, 10] },
});
