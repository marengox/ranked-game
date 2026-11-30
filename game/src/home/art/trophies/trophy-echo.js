// Echo trophy (December, Haunted tower): the hooded lavender spirit in miniature, dark face with two green eyes, three green
// flames on the hood (they flicker). Echoes src/voxel/bosses/echo.js. Contract: docs/ranked-game-home.md "Home art modules".
import { defineTrophy, pick, oct, rect, tier, AND, Box } from '../lib/trophies.js';

export default defineTrophy({
  id: 'trophy-echo', theme: 'haunted', numeral: 'XII', height: 44,
  ramps: { ...pick('haunted', { robe: 'echoD', fold: 'robeW', rim: 'echoL', hole: 'voidH', flame: 'spec' }), flameHi: ['#ffffff', '#6effb4', '#6effb4', '#40c884', '#07281c'] },
  paint: (c, { top }) => {
    // a bell of cloth in octagonal tiers (flat rings merge into few quads), then the hood
    const T = [[9, 3, 0, 4], [8, 3, 4, 8], [7, 3, 8, 11], [7, 2, 11, 14], [7, 2, 14, 18], [6, 2, 18, 21], [4, 1, 21, 22]];
    for (const [r, n, a, b] of T) c.fill('robe', tier(oct(r, n), top + a, top + b));
    const body = (x, y, z) => y < top + 22;
    for (const x of [-5, -1, 3]) c.fill('fold', AND(tier(oct(8, 3), top + 4, top + 11), Box(x, top + 1, 6, x + 1, top + 11, 12)));
    // the dark face under the hood's rim, two green eyes and a pale rim
    const hood = tier(oct(7, 2), top + 14, top + 21);
    c.rows('rim', top + 14, [4, 5, 5, 5, 5, 4], 5, 12, hood);
    c.rows('hole', top + 15, [3, 4, 4, 4, 3], 5, 12, hood);
    c.fill('flameHi', AND(hood, Box(-3, top + 17, 5, -1, top + 19, 12)));
    c.fill('flameHi', AND(hood, Box(1, top + 17, 5, 3, top + 19, 12)));
    c.fill('fold', AND(hood, Box(-1, top + 15, 5, 1, top + 16, 12)));
  },
  parts: {
    flames: { w: 12, h: 10, d: 8, pivotY: 0, at: [0, 12 + 22, 0], paint: (c) => {
      for (const [x, h] of [[-3, 5], [0, 8], [3, 5]]) { c.box('flame', x - 1, 0, -1, x + 1, h - 2, 1); c.box('flameHi', x - 1, h - 3, -1, x + 1, h - 1, 1); }
    } },
  },
  animate: (p, { t, reduced, bob }) => {
    if (reduced) return;
    p.flames.position.y += bob(t, 0.8, 3.1);
    p.flames.scale.y = 1 + Math.sin(t * 5.3) * 0.08;
  },
  light: { color: '#6effb4', intensity: 0.5, distance: 90, at: [0, 36, 4] },
});
