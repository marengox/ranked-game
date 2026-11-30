// Lich trophy (October, Haunted tower): the crowned skeleton in a purple robe, a green phylactery orb in one hand (it bobs)
// and a raised bone hand. Echoes src/voxel/bosses/lich.js. Contract: docs/ranked-game-home.md "Home art modules".
import { defineTrophy, pick, oct, rect, tier, AND, Box } from '../lib/trophies.js';

export default defineTrophy({
  id: 'trophy-lich', theme: 'haunted', numeral: 'X', height: 44,
  ramps: { ...pick('haunted', { robe: 'robeL', dark: 'robeW', bone: 'bone', hole: 'voidH', gold: 'crownB', orb: 'spec' }), gem: ['#ffffff', '#ff7e9c', '#e84c72', '#a82648', '#38061a'] },
  paint: (c, { top }) => {
    // robe: three octagonal tiers, broad shoulders, a dark sash
    c.fill('robe', tier(oct(8, 3), top, top + 4));
    c.fill('robe', tier(oct(7, 3), top + 4, top + 9));
    c.fill('dark', tier(oct(7, 3), top + 8, top + 9));
    c.fill('robe', tier(rect(8, 5, 2), top + 9, top + 14));
    c.box('dark', -2, top + 12, 5, 2, top + 14, 6);
    // raised bone hand on the right (-x): a sleeve, a palm and three fingers
    c.box('robe', -10, top + 9, -2, -7, top + 17, 2);
    c.box('bone', -10, top + 17, -2, -7, top + 20, 2);
    for (const z of [-2, 0, 1]) c.box('bone', -10, top + 20, z, -9, top + 23, z + 1);
    c.box('bone', -8, top + 20, 0, -7, top + 22, 1);
    // the orb hand on the left (+x): a sleeve forward, a fist under the orb
    c.box('robe', 7, top + 9, -2, 10, top + 13, 5);
    c.box('bone', 7, top + 12, 5, 10, top + 15, 8);
    // the skull
    c.rows('bone', top + 14, [3, 4, 4, 4, 4, 4, 3], -4, 5);
    c.rows('hole', top + 17, [3, 3], 5, 6);
    c.box('hole', -3, top + 18, 4, -1, top + 20, 6).box('hole', 1, top + 18, 4, 3, top + 20, 6);
    c.box('orb', -3, top + 18, 5, -2, top + 19, 6).box('orb', 2, top + 18, 5, 3, top + 19, 6);
    c.box('hole', 0, top + 16, 5, 1, top + 17, 6);
    for (const x of [-3, -1, 1]) c.box('hole', x, top + 14, 5, x + 1, top + 15, 6);
    // the crown: a gold band with three points and a ruby
    c.rows('gold', top + 20, [4, 4], -4, 5);
    for (const x of [-3, 0, 3]) c.box('gold', x - (x ? 0 : 1), top + 22, -1, x + (x ? 1 : 1), top + 25, 1);
    c.box('gem', -1, top + 20, 5, 1, top + 22, 6);
  },
  parts: {
    orb: { w: 8, h: 8, d: 8, pivotY: 4, at: [8.5, 12 + 19, 5], paint: (c) => {
      c.ell('orb', 0, 0, 0, 3.5, 3.5, 3.5); c.box('hole', -1, -1, 3, 1, 1, 4); c.box('bone', -1, 1, 2, 1, 2, 3);
    } },
  },
  animate: (p, { t, reduced, bob }) => { if (!reduced) p.orb.position.y += bob(t, 1, 1.9); },
  light: { color: '#82f6b6', intensity: 0.45, distance: 90, at: [9, 32, 8] },
});
