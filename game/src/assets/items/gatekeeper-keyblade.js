// Gatekeeper's Keyblade (main hand, epic): the 24x24 inventory icon.
import { iconGrid, bake, fill } from './lib/kit.js';
import { PAL, axis, ell, rect, ORT } from './lib/art-boss-a.js';

const RAMPS = { ironL: PAL.ironL, ironD: PAL.ironD, keyGold: PAL.keyGold, lantern: PAL.lantern };

// The key, drawn upright in (t, s) space around axis a: t along the blade from the fist, s across; sg mirrors the teeth.
function key(g, a, sg, len, q = {}) {
  const { w = 2, bit = 7, gw = 4.8, ring = 3.3, bw = 5.5 } = q;
  const T = (t) => (tt, s) => t(tt, s * sg);
  // pommel: the key's bow, a gold ring below the fist
  fill(g, 'keyGold', a.local(ell(-4 - ring, 0, ring, ring)));
  fill(g, 0, a.local(ell(-4 - ring, 0, ring - 1.8, ring - 1.8)));
  // grip in dark iron, a winged crossguard with the lantern gem
  fill(g, 'ironD', a.box(-4, 4, -1.5, 1.5));
  fill(g, 'keyGold', a.poly([[3, -gw], [5, -gw], [6, -gw + 1.6], [6.6, 0], [6, gw - 1.6], [5, gw], [3, gw]]));
  fill(g, 'lantern', a.box(3.5, 5.5, -1.1, 1.1));
  // blade: a key shaft with a ridge, ending in the bit with two notches
  fill(g, 'ironL', a.box(6, len - 3, -w, w));
  fill(g, 'keyGold', a.local(T(ORT(rect(len - bit, len + 2, -w, bw), rect(len + 2, len + 3.5, -1.5, 4.5)))));
  fill(g, 0, a.local(T(ORT(rect(len - bit + 2.5, len - bit + 4.5, w + 0.2, 7), rect(len - bit + 6.5, len - bit + 8.5, w + 0.2, 7)))));
}

export default {
  id: 'gatekeeper-keyblade',
  icon: (() => {
    const g = iconGrid();
    key(g, axis([7.6, 16.4], [1, -1]), 1, 15, { w: 1.3, bit: 5.5, gw: 3.4, ring: 2.6, bw: 4.4 });
    return bake(g, [], RAMPS);
  })(),
};
