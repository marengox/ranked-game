// Wall sconce (wall 1x1): a brass backplate, a curled arm and a cup with a candle and a flickering flame; it lights
// the wall around it. OWNER: home-art-furniture-b. Parts: sconce (static), flame.
import { sculpt, assemble, flame, flicker, glow, Cyl, Cap, Ell, Box, OR, PAL } from '../lib/furniture-b.js';

const B = PAL.brass, WAX = '#f4ead0', WAXS = '#dccfae';

function build() {
  const s = sculpt(0, 0, 0, 32, 32, 20);
  // backplate: a shield-ish oval, with a rim
  s.fill(B.dk, (x, y, z) => z < 2 && ((x - 16) / 6.4) ** 2 + ((y - 13) / 9.5) ** 2 <= 1);
  s.fill(B.md, (x, y, z) => z >= 1 && z < 3 && ((x - 16) / 5) ** 2 + ((y - 13) / 8) ** 2 <= 1);
  s.fill(B.lt, (x, y, z) => z >= 2 && z < 4 && ((x - 16) / 2.6) ** 2 + ((y - 14) / 3.4) ** 2 <= 1);
  // the arm: a scroll out from the plate, then flat under the cup
  s.fill(B.md, Cap([16, 8, 3], [16, 6.5, 8], 1.3)); s.fill(B.md, Cap([16, 6.5, 8], [16, 8, 13], 1.3));
  s.fill(B.lt, Cap([16, 12, 3], [16, 9.5, 7], 1.1)); s.fill(B.md, Cap([16, 9.5, 7], [16, 8.5, 11], 1.1));
  s.fill(B.lt, Cyl('y', 16, 14, 3.6, 8, 10)); s.fill(B.md, Cyl('y', 16, 14, 4.2, 7, 8));      // cup
  s.fill(WAX, Cyl('y', 16, 14, 1.7, 10, 20));
  s.paint((x, y, z, cur) => (cur === WAX ? WAXS : null), (x, y, z) => y >= 10 && y < 20 && x > 16.8);
  s.box(14, 15, 15, 15, 19, 16, WAXS);
  const fl = flame(sculpt(0, 19, 0, 32, 31, 32), 16, 19.5, 14, 9.5, 2.4);
  return assemble([16, 0], { sconce: { s }, flame: { s: fl, parent: 'sconce', pivot: [16, 19.5, 14] } }, { animate });
}
function animate(p, { t, reduced }) { flicker(p.flame, t, reduced, { ph: 0.1 }); glow(p.flame, '#ffa860', 0.3); }

export default {
  id: 'wall-sconce',
  build,
  animate,
  light: { color: '#ffb35e', intensity: 1.5, distance: 160, at: [0, 24, 14] },
};
