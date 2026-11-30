// Demo item (torso slot): a blue tunic on the torso, a short skirt on the hips, sleeves on both arms.
import { sides } from '../kit.js';

const stripes = (kit) => (x, y) => (y < 2 ? 'brass' : 'tunic'); // a trim at the hem of whatever bone this is on

export default {
  id: 'demo-tunic', slot: 'torso',
  worn: {
    torso: (kit) => {
      const g = kit.shell(() => true, 1, stripes(kit));
      const b = kit.bbox(g), front = kit.frontZ(Math.floor(kit.origin[0]), b.y1 - 4, g);
      kit.paint(g, [[Math.floor(kit.origin[0]) - 1, b.y1 - 4, front, 'brass'], [Math.floor(kit.origin[0]), b.y1 - 4, front, 'brass']]); // a clasp at the collar
      return g;
    },
    hips: (kit) => kit.shell(() => true, 1, 'tunic'),
    // draw the right sleeve; mirrored() makes the left one. The sleeve covers the upper arm only.
    ...sides('arm', (kit) => kit.shell((x, y) => y > kit.size[1] - 6, 1, 'tunic')),
  },
};
