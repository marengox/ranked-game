// Rimeguard Helm (head, rare): a steel dome with a white fur brow band and fur ear flaps, an open face, a mail neck curtain at the back and
// two frost-crystal horns. Hides all hair. The front carries an ice gem on the fur band; the back has a riveted ridge and the mail curtain.
import { boneFrame, grow, sdBox } from '../body/space.js';
import { skull } from '../body/anatomy.js';
import { RIME_RAMPS, paintBy, fillBy, prism, teeth } from './lib/vox-art-sets-cold.js';

const outer = grow(skull, 2), fluff = grow(skull, 2.6);
// the dome rises above the skull in a rounded crown (a big-radius block, so its steps are few and wide)
const crown = sdBox(0, 40, 0.5, 11.8, 9, 10.8, 5);
const dome = (x, y, z) => Math.min(outer(x, y, z), crown(x, y, z));
const BAND0 = 37.6, BAND1 = 41.6;               // the fur band round the brow (the brows sit just under it, y 37)
const opening = sdBox(0, 31.5, 10.5, 7, 6.2, 6, 2.5); // the open face: from under the chin to the band, cut through the front

// a frost crystal: a leaning blade rising from the top corner of the dome, with a short shard beside it. Drawn in the grid of an
// attached model on the crown (x 16 = the centre line, y 0 = the top of the skull, z 3 = the middle), so it can stand well above the head.
// Stacked blocks that taper and lean outward (clean planes, like Ben's spikes): [x from, x to (outward), y from, y to, z from, z to]
const LEVELS = [[5, 10, 2, 5, 0.5, 5.5], [6, 11, 5, 8, 1, 5], [8, 12, 8, 11, 1.5, 4.5], [10, 13, 11, 15, 2, 4]];
const horn = (s) => (x, y, z) => LEVELS.some(([x0, x1, y0, y1, z0, z1]) => y >= y0 && y < y1 && z >= z0 && z < z1 && Math.abs(x - 16) >= x0 && Math.abs(x - 16) < x1 && (x - 16) * s > 0);
function hornsModel(kit) {
  const g = kit.grid(32, 15, 6);
  for (const s of [-1, 1]) {
    const h = horn(s);
    fillBy(g, (x, y, z) => h(x, y, z), (x, y) => {
      if (y > 13) return 'plate';                                  // the bright tip
      return Math.abs(x - 16) > 8.5 + (y - 2) * 0.2 ? 'gem' : 'frost'; // a facet on the outer edge, lit on the inner side
    });
  }
  return g;
}

function headGrid() {
  const f = boneFrame('head'), g = f.grid();
  // the mail curtain at the back and the sides of the nape, a hem of pointed teeth; links read as alternate bands
  paintBy(f, g, (x, y, z) => outer(x, y, z) <= 0 && z < -2.5 && y < BAND0 && y >= 28.5 + teeth(x, 3), (x, y) => (Math.floor(y / 2) % 2 ? 'mail' : 'mailD'));
  // a steel rim where the curtain meets the fur band
  paintBy(f, g, (x, y, z) => outer(x, y, z) <= 0 && z < -2.5 && y >= BAND0 - 1.4 && y < BAND0, 'steel');
  // the steel dome
  paintBy(f, g, (x, y, z) => dome(x, y, z) <= 0 && y >= BAND1 - 0.2, (x, y) => (y > 48 ? 'plate' : 'steel'));
  // a ridge from front to back, riveted
  paintBy(f, g, (x, y, z) => sdBox(0, 48.6, 0.5, 1, 1.4, 9.4, 0.5)(x, y, z) <= 0, (x, y, z) => ((z + 24) % 6 < 1 ? 'frost' : 'plate'));
  // the fur: the brow band, and a flap over each ear that ends in blunt tufts
  paintBy(f, g, (x, y, z) => fluff(x, y, z) <= 0 && y >= BAND0 && y < BAND1 && opening(x, y, z) > 0, 'fur');
  paintBy(f, g, (x, y, z) => fluff(x, y, z) <= 0 && Math.abs(x) > 8 && z > -4.5 && z < 4.5 && y < BAND0 + 0.5 && y >= 31 + teeth(z, 3), 'fur');
  // the ice gem on the fur band, centre front
  paintBy(f, g, (x, y, z) => Math.abs(x) < 1.1 && y >= 38.6 && y < 41 && z >= 11 && z < 12, 'gem');
  return g;
}

export default {
  id: 'rimeguard-helm',
  hides: { hair: 'all' },
  ramps: RIME_RAMPS,
  worn: { head: headGrid },
  attached: { anchor: 'crown', model: hornsModel, at: [16, 2, 3] },
};
