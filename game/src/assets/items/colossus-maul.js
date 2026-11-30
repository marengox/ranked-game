// Colossus Maul (main hand, epic): the 24x24 inventory icon.
import { iconGrid, bake, fill } from './lib/kit.js';
import { PAL, axis, rect, ORT } from './lib/art-boss-a.js';

const RAMPS = { ice: PAL.iceBlue, iceD: PAL.iceDeep, frost: PAL.frost, rock: PAL.rock, cyan: PAL.eyeCyan };

// The maul upright in (t, s) space around axis a: t from the fist toward the head, s across. L is the haft length to the head's centre.
function maul(g, a, q = {}, part = 'all') {
  const { L = 19, hw = 5.8, ht = 5.2, shaft = 1.5 } = q;
  const haft = part !== 'head', head = part !== 'haft';
  // haft: frost over wood, with bands
  if (haft) {
  fill(g, 'ice', a.box(-6, L, -shaft, shaft));
  fill(g, 'frost', a.box(-5, L - 1, -shaft, -shaft + 1));
  fill(g, 'iceD', a.box(-0.5, 1.4, -shaft, shaft));
  fill(g, 'iceD', a.box(7, 8.6, -shaft, shaft));
  fill(g, 'iceD', a.box(13.5, 15, -shaft, shaft));
  // the pommel icicle
  fill(g, 'frost', a.poly([[-6, -shaft], [-6, shaft], [-9, 0]]));
  }
  if (!head) return;
  // head: a chunk with chipped corners
  const H = (x0, x1) => a.poly([[L - ht, x0 + 1.2], [L - ht + 1.2, x0], [L + ht - 1, x0], [L + ht, x0 + 1.5], [L + ht, x1 - 1.5], [L + ht - 1, x1], [L - ht + 1.2, x1], [L - ht, x1 - 1.2]]);
  fill(g, 'ice', H(-hw, hw));
  // rock ends
  fill(g, 'rock', a.local(ORT(rect(L - ht - 1, L + ht + 1, -hw - 1, -hw + 2.4), rect(L - ht - 1, L + ht + 1, hw - 2.4, hw + 1))));
  fill(g, 0, a.local((t, s) => Math.abs(t - L) < ht + 1.5 && Math.abs(s) > hw - 2 && !((t - L) ** 2 / (ht + 0.8) ** 2 + (s / (hw + 0.8)) ** 2 <= 1.5)));
  // snow cap on the top face
  fill(g, 'frost', a.local((t, s) => t > L + ht - 2.4 && Math.abs(s) < hw - 1.5 && t < L + ht + 0.6));
  // beard icicles under the head: two clean, separated points, one each side of the haft (a longer outer one, a short inner one)
  for (const [s, len, w] of [[-4.3, 4, 0.9], [4.3, 4, 0.9], [-2.5, 1.9, 0.6], [2.5, 1.9, 0.6]]) fill(g, 'frost', a.poly([[L - ht + 0.6, s - w], [L - ht + 0.6, s + w], [L - ht - len, s]]));
  // glowing crack
  fill(g, 'cyan', a.poly([[L + 1.5, -1.2], [L + 0.2, -0.2], [L - 0.8, -1.4], [L - 2.2, 0.3], [L - 1.4, 0.5], [L - 0.2, -0.6], [L + 0.7, 0.4], [L + 1.8, -0.4]]));
}

export default {
  id: 'colossus-maul',
  icon: (() => {
    const g = iconGrid();
    maul(g, axis([5.5, 18.5], [1, -1]), { L: 13, hw: 5, ht: 4, shaft: 1.2 });
    return bake(g, [], RAMPS);
  })(),
};
