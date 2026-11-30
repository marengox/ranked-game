// Hydra trophy (March, Frozen peak): three teal necks rising from a frozen lake, a head each, glowing eyes. Echoes
// src/voxel/bosses/hydra.js. Contract: docs/ranked-game-home.md "Home art modules".
import { defineTrophy, pick, tier, oct, Cap, AND, Box } from '../lib/trophies.js';

const neck = (c, mat, a, b, d, r = 2) => { c.fill(mat, Cap(a, b, r)); c.fill(mat, Cap(b, d, r)); };
export default defineTrophy({
  id: 'trophy-hydra', theme: 'glacier', numeral: 'III', height: 44,
  ramps: { ...pick('glacier', { scale: 'gScale', scale2: 'gScale2', belly: 'gBelly', lake: 'gLake', lake2: 'gLake2', hole: 'gHole', ice: 'gice', snow: 'gSnowB' }), eye: ['#ffffff', '#7ff6ff', '#3cc4e0', '#1c8aa8', '#0a1a40'] },
  paint: (c, { top }) => {
    // a frozen lake with a dark hole the necks come out of
    c.fill('lake', tier(oct(11, 3), top, top + 2));
    c.fill('lake2', tier(oct(11, 3), top + 1, top + 2));
    c.fill('hole', tier(oct(6, 2), top + 1, top + 2));
    for (const [x, z, h] of [[-9, 2, 4], [9, -1, 5], [3, -9, 3]]) c.box('ice', x - 1, top + 2, z - 1, x + 1, top + 2 + h, z + 1);
    const y = top + 1;
    // three necks, each a chain of two capsules that curve outward; a head leaning forward on each
    const N = [
      { a: [-3, y, 0], b: [-6, y + 9, 1], d: [-7, y + 15, 3], hx: -7, hy: y + 15, hz: 3 },
      { a: [0, y, -1], b: [0, y + 11, 0], d: [0, y + 18, 2], hx: 0, hy: y + 18, hz: 2 },
      { a: [3, y, 0], b: [6, y + 8, 1], d: [7, y + 13, 3], hx: 7, hy: y + 13, hz: 3 },
    ];
    for (const n of N) {
      neck(c, 'scale', n.a, n.b, n.d, 2.1);
      c.box('scale', n.hx - 3, n.hy - 1, n.hz - 2, n.hx + 3, n.hy + 3, n.hz + 4);   // skull
      c.box('scale2', n.hx - 2, n.hy - 1, n.hz + 4, n.hx + 2, n.hy + 1, n.hz + 7);  // snout
      c.box('belly', n.hx - 2, n.hy - 2, n.hz + 1, n.hx + 2, n.hy - 1, n.hz + 6);   // jaw
      c.box('eye', n.hx - 3, n.hy + 1, n.hz + 2, n.hx - 2, n.hy + 2, n.hz + 4).box('eye', n.hx + 2, n.hy + 1, n.hz + 2, n.hx + 3, n.hy + 2, n.hz + 4);
      c.box('ice', n.hx - 1, n.hy + 3, n.hz - 1, n.hx + 1, n.hy + 5, n.hz + 1);
    }
  },
  light: { color: '#5ccfc0', intensity: 0.3, distance: 80, at: [0, 30, 6] },
});
