// Dragon trophy (August, Volcanic cavern): the magma dragon coiled on its stack, S-neck and horned head in front, wings behind,
// three lit back spines. Echoes src/voxel/bosses/dragon.js. Contract: docs/ranked-game-home.md "Home art modules".
import { defineTrophy, pick, tier, oct, Ext, Cap, AND, Box } from '../lib/trophies.js';

export default defineTrophy({
  id: 'trophy-dragon', theme: 'volcano', numeral: 'VIII', height: 44,
  ramps: { ...pick('volcano', { scale: 'scale', belly: 'belly', wing: 'wingM', horn: 'bone', fire: 'fireI', lava: 'lava', rock: 'soot' }), eye: ['#ffffff', '#ffb02e', '#ff8a1f', '#a85a10', '#2a0602'] },
  paint: (c, { top }) => {
    const y = top;
    // the coil: three octagonal rings and a bulging body, a belly stripe in front
    c.fill('scale', tier(oct(9, 3), y, y + 3));
    c.fill('scale', tier(oct(8, 3), y + 3, y + 6));
    c.fill('scale', tier(oct(7, 2), y + 6, y + 10));
    c.fill('scale', tier(oct(6, 2), y + 10, y + 13));
    c.box('belly', -3, y + 1, 8, 3, y + 3, 9).box('belly', -3, y + 4, 7, 3, y + 6, 8).box('belly', -2, y + 7, 6, 2, y + 9, 7);
    // a tail tip curling out on the right (-x)
    c.box('scale', -11, y, 0, -8, y + 2, 3).box('scale', -13, y + 1, 1, -11, y + 3, 4).box('lava', -14, y + 3, 2, -12, y + 5, 3);
    // back spines, lit
    for (const [z, h] of [[-5, 3], [-2, 4], [1, 3]]) c.box('lava', -1, y + 13, z, 1, y + 13 + h, z + 2);
    // the S-neck climbing at the front, the head leaning out, horns, an eye, a puff of fire
    c.box('scale', -2, y + 8, 3, 2, y + 14, 7);
    c.box('scale', -2, y + 14, 4, 2, y + 19, 8);
    c.box('belly', -1, y + 9, 7, 1, y + 15, 8);
    c.rows('scale', y + 18, [3, 3, 3], 5, 11);
    c.box('scale', -2, y + 18, 11, 2, y + 20, 14).box('belly', -2, y + 17, 9, 2, y + 18, 13);
    c.box('eye', -3, y + 19, 8, -2, y + 20, 10).box('eye', 2, y + 19, 8, 3, y + 20, 10);
    c.box('horn', -3, y + 21, 5, -2, y + 24, 7).box('horn', 2, y + 21, 5, 3, y + 24, 7);
    c.box('horn', -3, y + 24, 4, -2, y + 26, 6).box('horn', 2, y + 24, 4, 3, y + 26, 6);
    c.box('fire', -1, y + 18, 14, 1, y + 19, 17).box('lava', -1, y + 19, 14, 1, y + 20, 16);
    // wings: two membranes of flame-red fanned behind, with a bony edge
    for (const s of [-1, 1]) {
      const p = (x, h) => [x * s, y + h];
      c.fill('wing', Ext([p(3, 9), p(6, 20), p(8, 17), p(11, 24), p(13, 19), p(15, 21), p(15, 12), p(12, 8), p(7, 7)], -5, -3));
      c.fill('scale', Ext([p(3, 9), p(6, 20), p(8, 19), p(5, 9)], -5, -3));
      c.fill('scale', Ext([p(9, 18), p(11, 24), p(12, 24), p(10, 17)], -5, -3));
    }
  },
  light: { color: '#ff7a1f', intensity: 0.5, distance: 100, at: [0, 32, 14] },
});
