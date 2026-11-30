// Rimeguard Hauberk (torso, rare): an ice-blue mail shirt with mail sleeves ending in fur cuffs, a blunt-toothed mail skirt, a white fur mantle over the
// shoulders and a steel breastplate engraved with a snowflake. Back: the mantle, two leather straps and a round steel plate with a frost rivet.
// Worn on the torso, the hips (the skirt) and both arms.
import { boneFrame, sdBox } from '../body/space.js';
import { RIME_RAMPS, paintBy, stamp, teeth } from './lib/vox-art-sets-cold.js';

// the mail shirt and skirt: x -7.9..7.9, z -5..6, y 8..26, with a neck hole and a hem of blocky teeth in front and behind
const mail = (x, y, z) => Math.max(
  sdBox(0, 17, 0.5, 7.9, 9, 5.5, 1.8)(x, y, z),
  8 + (Math.abs(z - 0.5) > 4 ? teeth(x, 3) : 1) - y,
  3.2 - Math.hypot(x, z - 0.5),
);
// the fur mantle: over the shoulders, shorter in front (the breastplate shows) than behind
const mantle = (x, y, z) => Math.max(sdBox(0, 25, 0.5, 9, 3, 6.3, 2.4)(x, y, z), (z > 1 ? 23.4 : 21 + teeth(x, 3)) - y);
const sleeve = (s) => { const b = sdBox(s * 9, 20.8, 0, 3, 4.8, 3, 1.2); return (x, y, z) => b(x, y, z); };
const pauldron = (s) => sdBox(s * 9, 24.3, 0, 3.9, 3.5, 3.9, 1.7);
const cuff = (s) => sdBox(s * 9, 17.9, 0, 3.7, 1.9, 3.7, 1.2);

const links = (x, y) => (Math.floor(y / 2) % 2 ? 'mail' : 'mailD');
const SNOW = ['X.XX.X', '.XXXX.', '..XX..', '..XX..', '.XXXX.', 'X.XX.X'];

function torsoGrid() {
  const f = boneFrame('torso'), g = f.grid();
  paintBy(f, g, (x, y, z) => mail(x, y, z) <= 0, (x, y) => (y < 10.8 ? 'steel' : links(x, y)));      // mail with a steel hem band
  // the breastplate: plate 1 proud of the mail, with the snowflake in frost
  paintBy(f, g, (x, y, z) => z >= 6 && z < 7 && Math.abs(x) < 4 && y >= 15 && y < 23 && !(Math.abs(x) > 3 && (y < 16 || y >= 22)), 'plate');
  stamp(f, g, SNOW, { X: 'gem' }, -3, 22, 6, false);
  // the back: two leather straps down to a round steel plate with a rivet
  paintBy(f, g, (x, y, z) => z >= -6 && z < -5 && Math.abs(Math.abs(x) - 4) < 1 && y >= 14 && y < 22, 'strap');
  paintBy(f, g, (x, y, z) => z >= -6 && z < -5 && Math.hypot(x, y - 18.5) < 4, 'steel');
  paintBy(f, g, (x, y, z) => z >= -6 && z < -5 && Math.hypot(x, y - 18.5) < 1.5, 'plate');
  paintBy(f, g, (x, y, z) => z >= -6 && z < -5 && Math.abs(x) < 1 && Math.abs(y - 18.5) < 1, 'gem');
  // the mantle on top
  paintBy(f, g, (x, y, z) => mantle(x, y, z) <= 0, (x, y) => (y < 22.4 ? 'fur' : 'fur'));
  return g;
}
function hipsGrid() {
  const f = boneFrame('hips'), g = f.grid();
  paintBy(f, g, (x, y, z) => mail(x, y, z) <= 0, (x, y) => (y < 10.8 ? 'steel' : links(x, y)));
  return g;
}
const armGrid = (bone, s) => () => {
  const f = boneFrame(bone), g = f.grid(), sl = sleeve(s), pa = pauldron(s), cu = cuff(s);
  paintBy(f, g, (x, y, z) => sl(x, y, z) <= 0, 'mailD');
  paintBy(f, g, (x, y, z) => cu(x, y, z) <= 0 && y < 19.6, 'fur');
  paintBy(f, g, (x, y, z) => pa(x, y, z) <= 0, 'fur');
  return g;
};

export default {
  id: 'rimeguard-hauberk',
  ramps: RIME_RAMPS,
  worn: { torso: torsoGrid, hips: hipsGrid, armR: armGrid('armR', -1), armL: armGrid('armL', 1) },
};
