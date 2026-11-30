// Gravelight Coat (torso, rare): a long moth-grey frock coat. Front: standing collar, a button placket and a moth stitched over the heart, a
// parted skirt. Back: a dark yoke, a stitched lantern between the shoulder blades and a vented skirt that falls longer than the front.
// Cuffs and hem are banded in dark wool and stitched with lantern-yellow thread. Worn on the torso, the hips (the skirt) and both arms.
import { boneFrame, sdBox } from '../body/space.js';
import { GRAVE_RAMPS, paintBy, stamp, MOTH, MOTH_MAP } from './lib/vox-art-sets-cold.js';

// the coat: x -8..8 (flaring a little towards the hem), z -5..6, y 8..26.5, with a neck hole; the hem is longer behind than in front
const coat = (x, y, z) => {
  const flare = y < 14 ? 0.6 * Math.min(1, (14 - y) / 4) : 0;
  return Math.max(sdBox(0, 17.5, 0.5, 8 + flare, 9.5, 5.5, 1.8)(x, y, z), (z > 0 ? 9 : 8) - y, 3.1 - Math.hypot(x, z - 0.5));
};
// the front of the skirt is parted, the back has a narrower vent
const vent = (x, y, z) => (z > 0 ? Math.abs(x) < 1 && y < 13 : Math.abs(x) < 0.6 && y < 15.5);
// the sleeve runs to the wrist (the joint is y 16) and ends in a slightly wider cuff
const sleeve = (s) => {
  const b = sdBox(s * 9, 22.5, 0, 3, 6.5, 3, 1.3), cuffBox = sdBox(s * 9, 18.5, 0, 3.4, 2.6, 3.4, 1);
  return (x, y, z) => Math.max(Math.min(b(x, y, z), cuffBox(x, y, z)), 16.4 - y);
};

// the colour by place: a hem of dark wool with a thread line, a standing collar, a yoke behind, a placket in front
const cloth = (x, y, z) => {
  if (y < 11) return y >= 10 ? 'thread' : 'mothD';
  if (y >= 24.4) return 'mothD';
  if (z < 0 && y > 22 && y < 24.4) return 'mothD';
  if (z > 0 && Math.abs(x) < 1 && y > 12 && y < 17) return 'mothD';
  return 'moth';
};
const inCoat = (x, y, z) => coat(x, y, z) <= 0 && !vent(x, y, z);

function torsoGrid() {
  const f = boneFrame('torso'), g = f.grid();
  paintBy(f, g, inCoat, cloth);
  for (const y of [13.5, 15.5]) for (const x of [-0.5, 0.5]) f.dot(g, 'thread', x, y, 6.5); // two buttons, two voxels wide
  stamp(f, g, MOTH, MOTH_MAP, -3.5, 23, 6, false);                                               // the moth over the heart
  // the lantern stitched on the back: a yellow pane in a dark frame, hung from a thread
  paintBy(f, g, (x, y, z) => z < -5 && z >= -6 && Math.abs(x) < 2.6 && y > 14.5 && y < 21, 'mothD');
  paintBy(f, g, (x, y, z) => z < -5 && z >= -6 && Math.abs(x) < 1.6 && y > 15.5 && y < 19.5, 'thread');
  paintBy(f, g, (x, y, z) => z < -5 && z >= -6 && Math.abs(x) < 0.6 && y >= 19.5 && y < 22, 'thread');
  return g;
}
function hipsGrid() {
  const f = boneFrame('hips'), g = f.grid();
  paintBy(f, g, inCoat, cloth);
  return g;
}
const sleeveGrid = (bone, s) => () => {
  const f = boneFrame(bone), g = f.grid(), sl = sleeve(s);
  paintBy(f, g, (x, y, z) => sl(x, y, z) <= 0, (x, y) => (y < 17.4 ? 'thread' : y < 20 ? 'mothD' : 'moth'));
  return g;
};

export default {
  id: 'gravelight-coat',
  ramps: GRAVE_RAMPS,
  worn: { torso: torsoGrid, hips: hipsGrid, armR: sleeveGrid('armR', -1), armL: sleeveGrid('armL', 1) },
};
