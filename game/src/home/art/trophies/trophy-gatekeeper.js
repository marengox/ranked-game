// Gatekeeper trophy (November, Haunted tower): the iron knight in miniature, a portcullis on his chest, spiked pauldrons, a
// burning visor, and the gold key he guards. Echoes src/voxel/bosses/gatekeeper.js. Contract: docs/ranked-game-home.md "Home art modules".
import { defineTrophy, pick, tier, rect, AND, Box } from '../lib/trophies.js';

export default defineTrophy({
  id: 'trophy-gatekeeper', theme: 'haunted', numeral: 'XI', height: 44,
  ramps: { ...pick('haunted', { iron: 'ironG', steel: 'ironB', dark: 'ironD', hole: 'voidH', amber: 'lantern', gold: 'brass' }) , glowY: ['#ffffff', '#ffd04a', '#f0a020', '#b06008', '#301604'], brassP: ['#fff2a8', '#e8b844', '#c48c24', '#8a5a10', '#2e1d06'] },
  paint: (c, { top }) => {
    // legs, a barrel chest with a portcullis, a belt
    c.box('dark', -5, top, -3, -1, top + 4, 4).box('dark', 1, top, -3, 5, top + 4, 4);
    c.fill('steel', tier(rect(7, 5, 1), top + 4, top + 13));
    c.box('dark', -7, top + 5, -5, 7, top + 6, 5);
    c.box('dark', -4, top + 7, 5, 4, top + 12, 6);
    for (const x of [-3, -1, 1]) c.box('iron', x, top + 7, 5, x + 1, top + 12, 6);
    c.box('iron', -4, top + 9, 5, 4, top + 10, 6);
    c.box('amber', -1, top + 6, 5, 1, top + 7, 6);
    // pauldrons with spikes
    for (const s of [-1, 1]) {
      const x0 = s > 0 ? 7 : -11;
      c.box('iron', x0, top + 10, -4, x0 + 4, top + 14, 4);
      c.box('steel', x0 + 1, top + 14, -1, x0 + 3, top + 17, 1);
    }
    // helm: a flat visor with burning eyes
    c.rows('steel', top + 13, [4, 5, 5, 5, 5, 4, 3], -4, 5);
    c.box('hole', -4, top + 16, 5, 4, top + 18, 6);
    c.box('amber', -3, top + 16, 5, -1, top + 17, 6).box('amber', 1, top + 16, 5, 3, top + 17, 6);
    c.box('dark', -1, top + 13, 5, 1, top + 16, 6);
    c.box('iron', -1, top + 19, -2, 1, top + 21, 3);
    // the key: a gold ring and a bit, leaning on the plinth cap
    c.box('brassP', 9, top, 6, 10, top + 8, 7);
    c.box('brassP', 8, top + 8, 6, 11, top + 11, 7).box('hole', 9, top + 9, 6, 10, top + 10, 7);
    c.box('brassP', 10, top + 1, 6, 12, top + 2, 7).box('brassP', 10, top + 3, 6, 11, top + 4, 7);
  },
  light: { color: '#ffb02e', intensity: 0.35, distance: 80, at: [0, 30, 6] },
});
