// Frozen peak champion (Jan-Mar): a cluster of ice crystals rising from a snow drift, the tallest cross-faceted, a gold champion's band
// set with a cyan gem, and a gold star turning above it. Contract: docs/ranked-game-home.md "Home art modules".
import { defineTrophy, pick, tier, oct, rect, Ext, AND, Box } from '../lib/trophies.js';

export default defineTrophy({
  id: 'trophy-season-glacier', theme: 'glacier', size: 'season', numeral: 'I', height: 76,
  ramps: { ...pick('glacier', { ice: 'gI3', ice2: 'gice', ice3: 'gI1', deep: 'gI2', snow: 'gBeard', gold: 'brass' }), gem: ['#ffffff', '#7ff6ff', '#3cc4e0', '#1c8aa8', '#0a1a40'] },
  paint: (c, { top }) => {
    const y = top;
    // snow drift round the foot, packed up the crystals
    c.fill('snow', tier(oct(11, 4), y, y + 3));
    c.fill('snow', tier(oct(8, 3), y + 3, y + 6));
    // side crystals first (they stand behind and beside), each a leaning slab with a pointed tip, a light face and a blue root
    const shard = (pts, z0, z1, hi, lo, cut) => { c.fill(hi, Ext(pts, z0, z1)); c.fill(lo, (x, yy, z) => yy < cut && Ext(pts, z0, z1)(x, yy, z)); };
    shard([[-14, y + 3], [-12, y + 17], [-9, y + 26], [-6, y + 16], [-5, y + 3]], -5, 0, 'ice2', 'ice3', y + 7);
    shard([[5, y + 3], [7, y + 20], [11, y + 30], [14, y + 17], [14, y + 3]], -4, 1, 'ice2', 'ice3', y + 7);
    shard([[-9, y + 3], [-8, y + 12], [-5, y + 19], [-3, y + 11], [-2, y + 3]], 3, 8, 'ice', 'ice3', y + 7);
    shard([[3, y + 3], [4, y + 14], [7, y + 21], [9, y + 12], [10, y + 3]], 4, 9, 'ice', 'ice3', y + 7);
    // the tallest crystal: two crossed slabs make a four-faced prism with a sharp tip
    const tall = [[-6, y + 3], [-5, y + 26], [-2, y + 38], [0, y + 47], [2, y + 38], [5, y + 26], [6, y + 3]];
    c.fill('ice2', Ext(tall, -3, 3));
    c.fill('ice', Ext(tall.map(([x, h]) => [x * 0.9, h]), -5, 5, 'x'));
    c.fill('ice3', (x, yy, z) => yy < y + 8 && (Ext(tall, -3, 3)(x, yy, z) || Ext(tall, -5, 5, 'x')(x, yy, z)));
    c.fill('ice2', (x, yy, z) => x > 2 && yy > y + 20 && Ext(tall, -3, 3)(x, yy, z) && yy < y + 40);
    // the champion's gold band round the middle, and a gem on the front
    c.fill('gold', (x, yy, z) => yy >= y + 17 && yy < y + 21 && (Ext(tall, -3, 3)(x, yy, z) || Ext(tall, -5, 5, 'x')(x, yy, z)) );
    c.fill('gold', tier(rect(7, 5, 1), y + 17, y + 21));
    c.box('gem', -1, y + 18, 5, 1, y + 20, 6);
    c.box('gold', -2, y + 17, 5, 2, y + 18, 6).box('gold', -2, y + 20, 5, 2, y + 21, 6);
  },
  parts: {
    star: { w: 16, h: 16, d: 6, pivotY: 8, at: [0, 16 + 58, 0], paint: (c) => {
      c.box('gold', -2, -7, -1, 2, 7, 1); c.box('gold', -7, -2, -1, 7, 2, 1);
      c.box('gold', -4, -4, -1, 4, 4, 1);
      c.box('gem', -1, -1, 1, 1, 1, 2);
    } },
  },
  animate: (p, { t, reduced, bob, spin }) => { if (reduced) return; p.star.position.y += bob(t, 1.5, 1.5); p.star.rotation.y = spin(t, 0.9); },
  light: { color: '#7ff6ff', intensity: 0.6, distance: 110, at: [0, 44, 8] },
});
