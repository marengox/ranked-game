// Colossus trophy (January, Frozen peak): the ice giant's head and shoulders, frost beard, glowing cyan eyes under a blue brow,
// a crown of ice spikes. Echoes src/voxel/bosses/colossus.js. Contract: docs/ranked-game-home.md "Home art modules".
import { defineTrophy, pick, tier, rect, AND, Box } from '../lib/trophies.js';

export default defineTrophy({
  id: 'trophy-colossus', theme: 'glacier', numeral: 'I', height: 44,
  ramps: { ...pick('glacier', { rock: 'gRock', ice: 'gI3', blue: 'gI1', blue2: 'gI2', beard: 'gBeard', frost: 'gice' }), eye: ['#ffffff', '#7ff6ff', '#3cc4e0', '#1c8aa8', '#0a1a40'] },
  paint: (c, { top }) => {
    // a stone body with a blue breastplate, snow on the broad shoulders, two fists on the plinth
    c.fill('rock', tier(rect(9, 5, 2), top, top + 10));
    c.box('blue', -6, top + 2, 5, 6, top + 8, 6);
    c.box('blue2', -4, top + 3, 5, 4, top + 4, 6);
    for (const s of [-1, 1]) {
      const x0 = s > 0 ? 8 : -12;
      c.box('rock', x0, top, -4, x0 + 4, top + 7, 4);
      c.box('ice', x0, top + 7, -4, x0 + 4, top + 12, 4);
      c.box('ice', x0 + 1, top + 12, -3, x0 + 3, top + 14, 3);
      c.box('blue', x0, top + 4, 4, x0 + 4, top + 6, 5);
    }
    c.box('ice', -8, top + 10, -4, 8, top + 12, 4);
    // the head: stone, a blue brow band with two glowing eyes
    c.rows('rock', top + 12, [4, 5, 5, 5, 5, 5, 4], -4, 5);
    c.box('blue', -5, top + 16, 4, 5, top + 18, 5);
    c.box('eye', -4, top + 16, 5, -2, top + 17, 6).box('eye', 2, top + 16, 5, 4, top + 17, 6);
    c.box('blue2', -1, top + 14, 5, 1, top + 16, 6);
    // the frost beard in tapering rows, then a crown of ice spikes
    c.rows('beard', top + 7, [1, 2, 3, 3, 4], 5, 8);
    c.rows('beard', top + 12, [4, 4, 4, 4], 4, 6);
    for (const [x, h] of [[-4, 3], [-2, 5], [0, 7], [2, 5], [4, 3]]) c.box('ice', x - 1, top + 19, -1, x + 1, top + 19 + h, 2);
    c.box('frost', -1, top + 24, -1, 1, top + 26, 2);
  },
  light: { color: '#7ff6ff', intensity: 0.35, distance: 80, at: [0, 30, 6] },
});
