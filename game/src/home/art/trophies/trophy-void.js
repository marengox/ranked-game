// Void trophy (May, Meadow route): a tear in the meadow, a floating lavender rim with spikes, a black recess with stars and one
// big eye. It hovers over a shadow on the plinth and bobs. Echoes src/voxel/bosses/void.js. Contract: docs/ranked-game-home.md "Home art modules".
import { defineTrophy, pick, tier, oct, Ell, AND, Box } from '../lib/trophies.js';

export default defineTrophy({
  id: 'trophy-void', theme: 'meadow', numeral: 'V', height: 52,
  ramps: { ...pick('meadow', { rim: 'rim', rift: 'rift', white: 'eyew', iris: 'iris', pupil: 'pup', violet: 'viris', grass: 'sprout' }), star: ['#ffffff', '#fff3b0', '#ffe27a', '#c8a4f6', '#5a4a9a'] },
  paint: (c, { top }) => {
    c.fill('rift', tier(oct(8, 3), top, top + 1)); // the shadow on the plinth
    c.box('grass', -6, top, 6, -4, top + 1, 8).box('grass', 5, top, -7, 7, top + 1, -5); // a few grass tufts creeping in
  },
  parts: {
    rift: { w: 32, h: 36, d: 12, pivotY: 18, at: [0, 12 + 19, 0], paint: (c) => {
      const outer = (x, y, z) => (x / 9.5) ** 2 + (y / 12) ** 2 <= 1 && Math.abs(z) < 3;
      const inner = (x, y, z) => (x / 6.8) ** 2 + (y / 9.3) ** 2 <= 1;
      c.fill('rim', outer);
      c.fill(0, (x, y, z) => outer(x, y, z) && inner(x, y, z));
      c.fill('rift', (x, y, z) => outer(x, y, z) && inner(x, y, z) && z < 0);
      // the lavender rim is lit on top and darker below
      c.fill('violet', (x, y, z) => outer(x, y, z) && !inner(x, y, z) && y < -2 && x * y > 0);
      for (const [x, y, z] of [[-5, 5, -1], [4, 7, -1], [-3, -6, -1], [5, -3, -1], [2, 3, -1], [-6, -1, -1]]) c.box('star', x, y, z, x + 1, y + 1, z + 1);
      // the eye: a white lens, an amber iris, a pupil
      c.fill('white', (x, y, z) => (x / 5.5) ** 2 + (y / 3.8) ** 2 <= 1 && z >= -1 && z < 1 && inner(x, y, z));
      c.fill('iris', (x, y, z) => (x / 2.6) ** 2 + (y / 3.0) ** 2 <= 1 && z >= 0 && z < 1);
      c.box('pupil', -1, -1, 0, 1, 2, 1);
      c.box('white', -1, 1, 0, 0, 2, 1);
      // crystal spikes round the rim
      c.box('rim', -1, 13, -1, 1, 16, 1).box('rim', -1, -16, -1, 1, -13, 1);
      c.box('rim', 10, -1, -1, 13, 1, 1).box('rim', -13, -1, -1, -10, 1, 1);
      c.box('violet', -8, 9, -1, -6, 12, 1).box('violet', 6, -12, -1, 8, -9, 1);
    } },
  },
  animate: (p, { t, reduced, bob }) => { if (!reduced) { p.rift.position.y += bob(t, 1.5, 1.4); p.rift.rotation.y = Math.sin(t * 0.7) * 0.18; } },
  light: { color: '#c8a4f6', intensity: 0.4, distance: 90, at: [0, 34, 6] },
});
