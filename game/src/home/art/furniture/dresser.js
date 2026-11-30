// Dresser: a two-cell oak chest of drawers (three small drawers over two long ones) with brass pulls, a birch top and a
// vase. Sits at the back of its cell (z = 1) so it stands against a wall. Art: home-art-furniture-a.
import { canvas, modelRamps } from '../lib/furniture-a.js';

const build = () => {
  const p = canvas(2, 1, 38);
  p.boxS('walnut', 4, 0, 3, 8, 4, 7);              // feet
  p.boxS('walnut', 4, 0, 15, 8, 4, 19);
  p.box('walnut', 3, 4, 1, 61, 27, 21);            // carcass
  p.box('birch', 1, 27, 1, 63, 30, 23);            // top
  for (const [x0, x1] of [[4, 21], [22, 42], [43, 60]]) { // upper row
    p.box('oak', x0, 18, 21, x1, 26, 22);
    p.box('brass', (x0 + x1) / 2 - 2, 21, 22, (x0 + x1) / 2 + 2, 23, 23);
  }
  for (const [x0, x1] of [[4, 31], [33, 60]]) {    // lower row
    p.box('oak', x0, 5, 21, x1, 17, 22);
    p.box('brass', (x0 + x1) / 2 - 3, 10, 22, (x0 + x1) / 2 + 3, 12, 23);
  }
  p.box('linen', 6, 30, 7, 26, 31, 17);            // a doily
  p.soft('teal', 12, 31, 8, 20, 37, 16);           // the vase
  p.box('teal', 14, 37, 10, 18, 40, 14);
  p.box('rust', 12, 33, 8, 20, 35, 16);            // a rust band round it
  p.soft('teal', 13, 39, 9, 19, 40, 15);           // its lip
  return p.model(modelRamps('oak', 'walnut', 'birch', 'teal', 'rust', 'linen'));
};

export default { id: 'dresser', build };
