// Haunted tower champion (Oct-Dec): a grand silver-violet chalice with bat-wing handles, a skull on the bowl, gold rim and foot,
// and a spectral green flame rising from it (it flickers; two sparks orbit). The tallest, most ornate piece of the set.
// Contract: docs/ranked-game-home.md "Home art modules". Season trophies use the big plinth (top at y = 16).
import { defineTrophy, pick, tier, oct, rect, flame, Ext, AND, NOT, Box } from '../lib/trophies.js';

export default defineTrophy({
  id: 'trophy-season-haunted', theme: 'haunted', size: 'season', numeral: 'IV', height: 70,
  ramps: { ...pick('haunted', { metal: 'ghost', gold: 'gold', bat: 'batD', bat2: 'batL', bone: 'bone', hole: 'voidH', spec: 'spec', ink: 'robeW' }), flameHi: ['#ffffff', '#6effb4', '#6effb4', '#40c884', '#07281c'], ember: ['#ffffff', '#c8fff0', '#82f6b6', '#40c884', '#07281c'] },
  paint: (c, { top }) => {
    const y = top;
    // foot, stem with a gold knob, a bowl of widening octagonal tiers, a gold rim
    c.fill('gold', tier(oct(9, 3), y, y + 2));
    c.fill('metal', tier(oct(7, 2), y + 2, y + 4));
    c.fill('metal', tier(rect(3, 3, 1), y + 4, y + 14));
    c.fill('gold', tier(oct(5, 2), y + 8, y + 11));
    c.fill('metal', tier(oct(6, 2), y + 14, y + 16));
    c.fill('metal', tier(oct(8, 3), y + 16, y + 20));
    c.fill('metal', tier(oct(9, 3), y + 20, y + 25));
    c.fill('metal', tier(oct(10, 3), y + 25, y + 30));
    c.fill('gold', tier(oct(10, 3), y + 29, y + 32));
    c.fill('gold', tier(oct(8, 2), y + 16, y + 17));
    c.clear(tier(oct(8, 3), y + 28, y + 33));          // the hollow of the bowl
    c.fill('spec', tier(oct(8, 3), y + 27, y + 28));    // the green glow inside
    // a dark medallion on the front of the bowl with a skull on it, framed by gold studs
    c.rows('ink', y + 19, [5, 6, 6, 6, 6, 6, 6, 5, 4], 10, 11);
    c.rows('bone', y + 20, [3, 4, 4, 4, 4, 3, 3], 11, 12);
    c.box('hole', -3, y + 22, 11, -1, y + 24, 12).box('hole', 1, y + 22, 11, 3, y + 24, 12).box('hole', 0, y + 21, 11, 1, y + 22, 12);
    c.box('spec', -2, y + 22, 12, -1, y + 23, 13).box('spec', 1, y + 22, 12, 2, y + 23, 13);
    for (const x of [-2, 0, 2]) c.box('hole', x, y + 20, 11, x + 1, y + 21, 12);
    c.box('gold', -7, y + 22, 10, -6, y + 24, 11).box('gold', 6, y + 22, 10, 7, y + 24, 11);
    // bat-wing handles: a scalloped wing on each side, with a bone rib
    for (const s of [-1, 1]) {
      const p = (x, h) => [x * s, y + h];
      c.fill('bat', Ext([p(8, 31), p(11, 38), p(13, 35), p(15, 40), p(17, 33), p(19, 34), p(16, 24), p(13, 22), p(14, 19), p(10, 21), p(9, 25)], -2, 1));
      c.fill('bat2', Ext([p(9, 28), p(12, 34), p(13, 29), p(15, 31), p(14, 25), p(11, 24)], -2, -1));
      c.fill('metal', Ext([p(8, 31), p(11, 38), p(12, 38), p(10, 30)], -2, 1));
    }
    // moss of rim spikes: four tiny gold points on the corners of the rim
    for (const [x, z] of [[-8, -6], [8, -6], [-8, 6], [8, 6]]) c.box('gold', x - 1, y + 32, z - 1, x + 1, y + 34, z + 1);
  },
  parts: {
    flame: { w: 20, h: 26, d: 20, pivotY: 0, at: [0, 16 + 28, 0], paint: (c) => flame(c, { cones: [[0, 0, 24, 4], [-6, 1, 14, 2], [6, -1, 16, 2], [0, 6, 11, 2], [1, -6, 12, 2]], outer: 'spec', mid: 'flameHi', core: 'ember' }) },
    spark1: { w: 4, h: 4, d: 4, pivotY: 2, at: [11, 16 + 40, 0], paint: (c) => c.box('ember', -1, -1, -1, 1, 1, 1) },
    spark2: { w: 4, h: 4, d: 4, pivotY: 2, at: [-11, 16 + 44, 0], paint: (c) => c.box('ember', -1, -1, -1, 1, 1, 1) },
  },
  animate: (p, { t, reduced, bob }) => {
    if (reduced) return;
    p.flame.position.y += bob(t, 1, 2.6);
    p.flame.scale.y = 1 + Math.sin(t * 4.7) * 0.07;
    p.spark1.position.y += bob(t, 3, 1.3); p.spark2.position.y += bob(t, 3, 1.1, 2);
  },
  light: { color: '#6effb4', intensity: 0.7, distance: 110, at: [0, 52, 6] },
});
