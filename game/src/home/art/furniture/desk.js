// Desk: an oak writing desk with a three-drawer pedestal, a back panel, a leather blotter and a sheet of paper. Back at the
// back of the cell (z = 1) so it sits against a wall; the chair goes in front (+z). Art: home-art-furniture-a.
import { canvas, modelRamps } from '../lib/furniture-a.js';

const build = () => {
  const p = canvas(2, 1, 22);
  p.box('walnut', 4, 1, 3, 22, 18, 26);            // pedestal body
  for (const y of [13, 8, 3]) {                    // drawer fronts and brass pulls
    p.box('oak', 5, y, 26, 21, y + 4, 27);
    p.box('brass', 11, y + 1, 27, 15, y + 2, 28);
  }
  p.box('oak', 56, 0, 4, 60, 18, 8);               // right legs
  p.box('oak', 56, 0, 20, 60, 18, 24);
  p.box('walnut', 22, 5, 4, 56, 16, 6);            // back panel
  p.box('walnut', 56, 13, 8, 58, 17, 20);          // side rail
  p.box('oak', 2, 18, 1, 62, 21, 28);              // top
  p.box('leather', 30, 21, 10, 54, 22, 24);        // blotter
  p.box('cream', 36, 22, 13, 46, 23, 21);          // paper
  p.box('brass', 10, 21, 8, 13, 23, 11);           // a little brass inkwell
  return p.model(modelRamps('oak', 'walnut'));
};

export default { id: 'desk', build };
