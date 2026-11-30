// Crown trophy (July, Volcanic cavern): the molten gold crown with three ruby gems hovering (it turns slowly) over the faceless
// figure of flame on a bed of cooled rocks. Echoes src/voxel/bosses/crown.js. Contract: docs/ranked-game-home.md "Home art modules".
import { defineTrophy, pick, tier, oct, Ext, AND, Box } from '../lib/trophies.js';

export default defineTrophy({
  id: 'trophy-crown', theme: 'volcano', numeral: 'VII', height: 48,
  ramps: { ...pick('volcano', { fire: 'fireO', fire2: 'lava', flame: 'fireO', core: 'fireI', rock: 'soot', gold: 'brass', gem: 'gem' }) },
  paint: (c, { top }) => {
    const y = top;
    // cooled rocks round the foot
    c.box('rock', -9, y, 2, -5, y + 3, 6).box('rock', 6, y, -6, 10, y + 4, -2).box('rock', 5, y, 5, 8, y + 2, 8).box('rock', -8, y, -7, -4, y + 2, -3);
    // the flame figure: a cone of flame in tiers, a faceless head, two arms raised to the crown
    c.fill('fire', tier(oct(7, 3), y, y + 3));
    c.fill('fire', tier(oct(6, 2), y + 3, y + 7));
    c.fill('fire', tier(oct(5, 2), y + 7, y + 11));
    c.fill('core', tier(oct(3, 1), y + 3, y + 9));
    c.fill('fire', tier(oct(4, 2), y + 11, y + 15));
    c.fill('core', tier(oct(3, 1), y + 11, y + 14));
    for (const s of [-1, 1]) {
      const x0 = s > 0 ? 5 : -8;
      c.box('fire', x0, y + 8, -1, x0 + 3, y + 12, 2);
      c.box('fire', x0 + (s > 0 ? 1 : 0), y + 12, -1, x0 + 2 + (s > 0 ? 1 : 0), y + 16, 2);
      c.box('core', x0 + (s > 0 ? 1 : 0), y + 15, -1, x0 + 2 + (s > 0 ? 1 : 0), y + 17, 2);
    }
  },
  parts: {
    crown: { w: 20, h: 14, d: 20, pivotY: 0, at: [0, 12 + 19, 0], paint: (c) => {
      const ring = (x, y, z) => Math.abs(x) <= 6 && Math.abs(z) <= 6 && Math.abs(x) + Math.abs(z) <= 10;
      const hole = (x, y, z) => Math.abs(x) <= 4 && Math.abs(z) <= 4 && Math.abs(x) + Math.abs(z) <= 7;
      c.fill('gold', (x, y, z) => y >= 0 && y < 5 && ring(x, y, z) && !hole(x, y, z));
      // five points and a band of gems
      for (const [x, z, h] of [[-5, 0, 4], [5, 0, 4], [0, -5, 4], [0, 5, 4], [-4, -4, 2], [4, -4, 2], [-4, 4, 2], [4, 4, 2]]) c.box('gold', x - 1, 5, z - 1, x + 1, 5 + h, z + 1);
      c.box('gem', -4, 1, 6, -2, 4, 7).box('gem', -1, 1, 6, 1, 4, 7).box('gem', 2, 1, 6, 4, 4, 7);
      c.box('core', -3, 3, 6, -2, 4, 7).box('core', 0, 3, 6, 1, 4, 7).box('core', 3, 3, 6, 4, 4, 7);
    } },
  },
  animate: (p, { t, reduced, bob }) => { if (!reduced) { p.crown.position.y += bob(t, 1.2, 1.7); p.crown.rotation.y = Math.sin(t * 0.6) * 0.5; } },
  light: { color: '#ff8a1f', intensity: 0.6, distance: 100, at: [0, 24, 6] },
});
