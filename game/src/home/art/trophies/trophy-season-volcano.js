// Volcanic cavern champion (Jul-Sep): a gold cauldron-chalice on an obsidian stem with lava veins, four obsidian horns round the
// rim, a ruby on the bowl, and a tall flame roaring from its molten surface (it flickers). Contract: docs/ranked-game-home.md "Home art modules".
import { defineTrophy, pick, tier, oct, rect, flame, Ext, AND, Box } from '../lib/trophies.js';

export default defineTrophy({
  id: 'trophy-season-volcano', theme: 'volcano', size: 'season', numeral: 'III', height: 72,
  ramps: { ...pick('volcano', { obs: 'obs', gold: 'brass', lava: 'lava', fire: 'fireO', core: 'fireI', gem: 'gem', ash: 'soot' }) },
  paint: (c, { top }) => {
    const y = top;
    // obsidian foot and stem with glowing lava bands, then a gold bowl
    c.fill('obs', tier(oct(10, 3), y, y + 3));
    c.fill('lava', tier(oct(10, 3), y + 3, y + 4));
    c.fill('obs', tier(rect(4, 4, 1), y + 4, y + 13));
    c.fill('lava', tier(rect(4, 4, 1), y + 7, y + 8));
    c.fill('gold', tier(oct(7, 3), y + 13, y + 15));
    c.fill('gold', tier(oct(8, 3), y + 15, y + 19));
    c.fill('gold', tier(oct(10, 3), y + 19, y + 24));
    c.fill('gold', tier(oct(11, 3), y + 24, y + 29));
    c.fill('gold', tier(oct(12, 3), y + 28, y + 31));
    c.clear(tier(oct(10, 3), y + 28, y + 33));
    c.fill('lava', tier(oct(10, 3), y + 27, y + 28));
    c.fill('core', tier(oct(7, 2), y + 27, y + 28));
    // the ruby on the front of the bowl, in a gold setting, lava drips running down from the rim
    c.box('gold', -4, y + 20, 10, 4, y + 26, 11);
    c.box('gem', -2, y + 21, 11, 2, y + 25, 12).box('gem', -1, y + 25, 11, 1, y + 26, 12).box('gem', -1, y + 20, 11, 1, y + 21, 12);
    c.box('core', -1, y + 23, 12, 0, y + 24, 13);
    for (const [x, h] of [[-9, 7], [-6, 4], [7, 5], [10, 8]]) c.box('lava', x, y + 29 - h, 11, x + 1, y + 29, 12);
    // four obsidian horns rising from the rim corners, lava at their tips
    for (const [x, z] of [[-9, -8], [8, -8], [-9, 8], [8, 8]]) {
      const o = x < 0 ? -1 : 1, ox = x < 0 ? x : x - 1;
      c.box('obs', x - 1, y + 31, z - 1, x + 2, y + 34, z + 2);
      c.box('obs', x - 1 + o, y + 34, z - 1, x + 2 + o, y + 37, z + 2);
      c.box('obs', x + o * 2, y + 37, z, x + 1 + o * 2, y + 40, z + 1);
      c.box('lava', x + o * 3, y + 40, z, x + 1 + o * 3, y + 42, z + 1);
    }
    // cooled rocks and embers on the plinth cap
    c.box('ash', -12, y, 4, -9, y + 3, 8).box('ash', 10, y, -6, 13, y + 2, -2);
  },
  parts: {
    flame: { w: 22, h: 30, d: 22, pivotY: 0, at: [0, 16 + 28, 0], paint: (c) => flame(c, { cones: [[0, 0, 28, 5], [-7, 1, 17, 3], [7, -1, 19, 3], [1, 7, 14, 2], [-1, -7, 15, 2]], outer: 'fire', mid: 'lava', core: 'core' }) },
  },
  animate: (p, { t, reduced, bob }) => { if (reduced) return; p.flame.position.y += bob(t, 1, 3); p.flame.scale.y = 1 + Math.sin(t * 5.1) * 0.08; p.flame.scale.x = 1 + Math.sin(t * 4.1 + 1) * 0.04; },
  light: { color: '#ff8a1f', intensity: 0.8, distance: 120, at: [0, 52, 6] },
});
