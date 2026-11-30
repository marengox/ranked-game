// Phoenix trophy (September, Volcanic cavern): the firebird facing out, fans of flame feathers on both wings, a flame crest, a
// bronze beak, three tail plumes. Echoes src/voxel/bosses/phoenix.js. Contract: docs/ranked-game-home.md "Home art modules".
import { defineTrophy, pick, tier, oct, rect, Ext, AND, Box } from '../lib/trophies.js';

export default defineTrophy({
  id: 'trophy-phoenix', theme: 'volcano', numeral: 'IX', height: 44,
  ramps: { ...pick('volcano', { fire: 'fireO', fire2: 'lava', core: 'fireI', bronze: 'bronze', ash: 'ash' }), eye: ['#ffffff', '#2a0602', '#2a0602', '#000000', '#000000'] },
  paint: (c, { top }) => {
    const y = top;
    // talons on a mound of ash
    c.fill('ash', tier(oct(8, 3), y, y + 2));
    c.box('bronze', -4, y + 2, 0, -2, y + 5, 3).box('bronze', 2, y + 2, 0, 4, y + 5, 3);
    c.box('bronze', -5, y + 2, 3, -1, y + 3, 5).box('bronze', 1, y + 2, 3, 5, y + 3, 5);
    // the body: a plump chunk (flat rings), a bright belly, a long tail of three plumes behind
    c.fill('fire', tier(rect(4, 3, 1), y + 5, y + 7));
    c.fill('fire', tier(rect(5, 4, 1), y + 7, y + 13));
    c.fill('fire', tier(rect(4, 3, 1), y + 13, y + 15));
    c.box('core', -3, y + 6, 4, 3, y + 13, 5);
    c.box('core', -2, y + 7, 5, 2, y + 12, 6);
    c.box('fire2', -1, y + 2, -8, 1, y + 12, -5).box('fire', -4, y + 3, -7, -2, y + 10, -4).box('fire', 2, y + 3, -7, 4, y + 10, -4);
    c.box('core', -1, y + 2, -8, 1, y + 6, -7);
    // head, beak, eyes, a crest of three flames
    c.rows('fire', y + 15, [3, 4, 4, 4, 3], -3, 5);
    c.box('bronze', -1, y + 16, 5, 1, y + 18, 8).box('bronze', -1, y + 15, 5, 1, y + 16, 7);
    c.box('eye', -3, y + 17, 5, -2, y + 19, 6).box('eye', 2, y + 17, 5, 3, y + 19, 6);
    c.box('fire2', -1, y + 20, 0, 1, y + 25, 2).box('core', -1, y + 21, 1, 1, y + 24, 2);
    c.box('fire2', -3, y + 20, 0, -2, y + 23, 2).box('fire2', 2, y + 20, 0, 3, y + 23, 2);
    // wings: a fan of five feathers on each side
    for (const s of [-1, 1]) {
      const p = (x, h) => [x * s, y + h];
      c.fill('fire', Ext([p(5, 6), p(6, 15), p(8, 13), p(9, 18), p(11, 14), p(13, 18), p(14, 12), p(16, 14), p(15, 8), p(11, 4), p(7, 3)], -1, 2));
      c.fill('fire2', Ext([p(5, 6), p(6, 14), p(8, 12), p(9, 16), p(10, 10), p(11, 12), p(11, 5), p(8, 4)], -1, 2));
      c.fill('core', Ext([p(5, 7), p(6, 12), p(8, 10), p(9, 7), p(7, 5)], 1, 2));
    }
  },
  light: { color: '#ff8a1f', intensity: 0.6, distance: 100, at: [0, 28, 8] },
});
