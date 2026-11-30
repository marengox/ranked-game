// Candle stand (floor 1x1): a brass three-arm candelabra on a round foot; three candles with wax drips, each with its own
// flickering flame. OWNER: home-art-furniture-b. Parts: stand (static), flameC / flameL / flameR (flames, pivot at the wick).
import { sculpt, assemble, flame, flicker, glow, Cyl, Cap, Ell, PAL } from '../lib/furniture-b.js';

const B = PAL.brass, WAX = '#f4ead0', WAXS = '#dccfae';

function build() {
  const s = sculpt(0, 0, 0, 32, 40, 32);
  // foot: stepped round base, then a turned stem with two knops
  s.fill(B.dk, Cyl('y', 16, 16, 7, 0, 2)); s.fill(B.md, Cyl('y', 16, 16, 5, 2, 4)); s.fill(B.lt, Cyl('y', 16, 16, 3, 4, 5));
  s.box(15, 5, 15, 17, 30, 17, B.md);
  s.fill(B.lt, Cyl('y', 16, 16, 3, 9, 13)); s.fill(B.lt, Cyl('y', 16, 16, 2.6, 20, 23));
  s.fill(B.md, Cyl('y', 16, 16, 2.4, 26, 29));
  // arms: curve out and up from the stem
  for (const sg of [-1, 1]) {
    const ex = 16 + sg * 9;
    s.fill(B.md, Cap([16, 27, 16], [16 + sg * 6, 28, 16], 1.1)); s.fill(B.md, Cap([16 + sg * 6, 28, 16], [ex, 32, 16], 1.1));
    s.fill(B.lt, Cyl('y', ex, 16, 3, 31, 33)); s.fill(B.md, Cyl('y', ex, 16, 3.4, 30, 31));
  }
  s.fill(B.lt, Cyl('y', 16, 16, 3, 31, 33));
  // candles (the middle one is the tall one)
  const candle = (cx, h) => {
    s.fill(WAX, Cyl('y', cx, 16, 1.6, 33, 33 + h));
    s.paint((x, y, z, cur) => (cur === WAX ? WAXS : null), (x, y, z) => y >= 33 && y < 33 + h && x > cx + 0.6 && z < 17);                     // the shaded side
      };
  candle(16, 9); candle(7, 6); candle(25, 7);
  s.box(17, 36, 17, 18, 40, 18, WAXS); s.box(14, 33, 17, 15, 36, 18, WAXS); s.box(24, 33, 17, 25, 35, 18, WAXS); // drips down the front
  const fl = (cx, y0, h, w) => flame(sculpt(0, y0, 0, 32, y0 + h + 1, 32), cx, y0, 16, h, w);
  return assemble([16, 16], {
    stand: { s },
    flameC: { s: fl(16, 42, 9, 2.3), pivot: [16, 42, 16], parent: 'stand' },
    flameL: { s: fl(7, 39, 8, 2.1), pivot: [7, 39, 16], parent: 'stand' },
    flameR: { s: fl(25, 40, 8, 2.2), pivot: [25, 40, 16], parent: 'stand' },
  }, { animate });
}
// Idempotent: sets absolute values each call, so it is the same whether the world calls the model's or the module's.
function animate(p, { t, reduced }) {
  for (const [k, ph] of [['flameC', 0], ['flameL', 0.37], ['flameR', 0.71]]) { flicker(p[k], t, reduced, { ph }); glow(p[k], '#ffa860', 0.3); }
}

export default {
  id: 'candle-stand',
  build,
  animate,
  light: { color: '#ffb35e', intensity: 1.6, distance: 170, at: [0, 45, 0] }, // centred voxels; distance in voxels
};
