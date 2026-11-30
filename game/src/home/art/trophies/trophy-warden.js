// Warden trophy (June, Meadow route): the hedge-and-stone knight, three flowers in the helm's crest, a round shield and the lantern
// staff (the lantern glows). Echoes src/voxel/bosses/warden.js. Contract: docs/ranked-game-home.md "Home art modules".
import { defineTrophy, pick, tier, rect, oct, AND, Box } from '../lib/trophies.js';

export default defineTrophy({
  id: 'trophy-warden', theme: 'meadow', numeral: 'VI', height: 48,
  ramps: { ...pick('meadow', { stone: 'rock2', stone2: 'rock', hedge: 'hedge', hedge2: 'hedge2', hole: 'hollow', lamp: 'lamp', lampd: 'lampd', timber: 'wood', pink: 'bloom', purple: 'viris', orange: 'bloomR', white: 'eyew' }), gold: ['#fff2a8', '#ffd34d', '#e8a030', '#a86818', '#3a2008'] },
  paint: (c, { top }) => {
    const y = top;
    // stubby stone legs, a stone body with a leafy tabard, hedge shoulders
    c.box('stone2', -5, y, -3, -1, y + 4, 4).box('stone2', 1, y, -3, 5, y + 4, 4);
    c.fill('stone', tier(rect(6, 4, 1), y + 4, y + 12));
    c.fill('hedge', tier(rect(4, 5, 1), y + 5, y + 12));
    c.box('hedge2', -4, y + 7, 5, 4, y + 8, 6).box('hedge2', -3, y + 10, 5, 3, y + 11, 6);
    c.box('stone2', -6, y + 8, -4, 6, y + 9, 4);
    for (const s of [-1, 1]) {
      const x0 = s > 0 ? 6 : -10;
      c.box('hedge', x0, y + 10, -4, x0 + 4, y + 15, 4);
      c.box('hedge2', x0 + 1, y + 15, -3, x0 + 3, y + 16, 3);
    }
    // the helm: a visor slit, a crest of three flowers on green stems
    c.rows('stone', y + 13, [4, 4, 4, 4, 4, 4], -4, 5);
    c.box('hole', -3, y + 16, 5, 3, y + 17, 6);
    c.box('white', -2, y + 16, 5, -1, y + 17, 6).box('white', 1, y + 16, 5, 2, y + 17, 6);
    c.box('stone2', -1, y + 13, 5, 1, y + 16, 6);
    c.box('hedge', -3, y + 19, -1, -2, y + 21, 0).box('hedge', 0, y + 19, -1, 1, y + 22, 0).box('hedge', 3, y + 19, -1, 4, y + 21, 0);
    c.box('orange', -4, y + 21, -2, -1, y + 23, 1).box('gold', -3, y + 22, -1, -2, y + 23, 0);
    c.box('pink', -1, y + 22, -2, 2, y + 24, 1).box('gold', 0, y + 23, -1, 1, y + 24, 0);
    c.box('purple', 2, y + 21, -2, 5, y + 23, 1).box('gold', 3, y + 22, -1, 4, y + 23, 0);
    // the round shield on the left arm (front, viewer's right)
    c.fill('timber', (x, yy, z) => z >= 5 && z < 7 && ((x - 9) / 5) ** 2 + ((yy - y - 8) / 5) ** 2 <= 1);
    c.fill('hedge', (x, yy, z) => z >= 6 && z < 7 && ((x - 9) / 5) ** 2 + ((yy - y - 8) / 5) ** 2 <= 1 && ((x - 9) / 3.4) ** 2 + ((yy - y - 8) / 3.4) ** 2 > 1);
    c.box('gold', 8, y + 7, 7, 11, y + 10, 8);
    // the lantern staff on the right (-x), the lantern on top
    c.box('timber', -11, y, 1, -9, y + 28, 3);
    c.box('lampd', -12, y + 28, 0, -8, y + 29, 4);
    c.box('lamp', -11, y + 29, 1, -9, y + 33, 3);
    c.box('lampd', -12, y + 33, 0, -8, y + 34, 4);
  },
  light: { color: '#ffd460', intensity: 0.5, distance: 90, at: [-10, 43, 2] },
});
