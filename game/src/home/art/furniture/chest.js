// Chest: an iron-banded oak chest with a stepped, pitched lid and a brass lock. Art: home-art-furniture-a.
import { canvas, modelRamps } from '../lib/furniture-a.js';

// the lid as three flat steps: [y0, y1, z0, z1]
const LID = [[12, 15, 7, 25], [15, 17, 8, 24], [17, 19, 10, 22]];

const build = () => {
  const p = canvas(1, 1, 22);
  p.boxS('walnut', 3, 0, 8, 7, 2, 12);             // feet
  p.boxS('walnut', 3, 0, 20, 7, 2, 24);
  p.box('oak', 3, 2, 7, 29, 12, 25);               // body
  for (const [y0, y1, z0, z1] of LID) p.box('oak', 3, y0, z0, 29, y1, z1);
  for (const x of [6, 23]) {                       // iron bands over body and lid
    p.box('iron', x, 2, 6, x + 3, 12, 26);
    LID.forEach(([y0, y1, z0, z1], i) => p.box('iron', x, y0, z0 - 1, x + 3, i === LID.length - 1 ? y1 + 1 : y1, z1 + 1));
  }
  p.box('iron', 3, 11, 7, 29, 12, 25);             // the rim
  p.box('brass', 14, 7, 25, 18, 14, 26);           // lock plate
  p.box('iron', 15, 8, 25, 17, 11, 26);            // keyhole
  p.boxS('brass', 3, 3, 24, 5, 5, 26);             // corner studs
  return p.model(modelRamps('oak', 'walnut'));
};

export default { id: 'chest', build };
