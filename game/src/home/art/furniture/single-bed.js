// Single bed (1 x 2 cells): an oak frame with a tall headboard at the back (z = 0) and a low footboard at the front, a
// linen mattress, a blue quilt with gold piping, a folded sheet and a pillow. Art: home-art-furniture-a.
import { canvas, modelRamps } from '../lib/furniture-a.js';

const build = () => {
  const p = canvas(1, 2, 32);
  p.boxS('oak', 2, 0, 1, 6, 30, 5);                // headboard posts
  p.boxS('oak', 2, 0, 58, 6, 18, 62);              // footboard posts
  p.boxS('brass', 3, 30, 2, 5, 32, 4);             // finials
  p.boxS('brass', 3, 18, 59, 5, 20, 61);
  p.box('oak', 6, 10, 1, 26, 26, 5);               // headboard
  p.box('oak', 10, 26, 1, 22, 29, 5);              // its raised middle
  p.box('walnut', 8, 13, 5, 24, 23, 6);            // inlaid panel
  p.box('oak', 6, 9, 58, 26, 16, 62);              // footboard
  p.box('walnut', 8, 11, 62, 24, 14, 63);          // its inlay
  p.box('oak', 2, 6, 5, 30, 9, 58);                // side rails and slats
  p.soft('linen', 4, 9, 5, 28, 13, 58);            // mattress
  p.soft('linen', 3, 11, 20, 29, 15, 24);          // folded sheet
  p.soft('tunic', 3, 11, 24, 29, 14, 59);          // quilt
  p.where('gold', (x, y, z) => y > 13 && y < 14 && z > 25 && z < 58 && ((x > 5 && x < 6) || (x > 26 && x < 27) || (z > 54 && z < 55 && x > 5 && x < 27) || (z > 26 && z < 27 && x > 5 && x < 27)));
  p.where('gold', (x, y, z) => y > 13 && y < 14 && x > 14 && x < 18 && z > 36 && z < 44); // a stitched motif
  p.soft('linen', 6, 13, 7, 26, 18, 17);           // pillow
  p.soft('cream', 8, 18, 9, 24, 19, 15);
  return p.model(modelRamps('oak', 'walnut', 'linen'));
};

export default { id: 'single-bed', build };
