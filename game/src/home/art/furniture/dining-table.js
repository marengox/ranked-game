// Dining table: a plank-top oak table for four (two cells wide) with a linen runner. Art: home-art-furniture-a.
import { canvas, modelRamps } from '../lib/furniture-a.js';

const build = () => {
  const p = canvas(2, 1, 22);
  p.boxS('oak', 4, 0, 5, 8, 18, 9);                // legs
  p.boxS('oak', 4, 0, 23, 8, 18, 27);
  p.box('walnut', 8, 13, 6, 56, 18, 8);            // aprons
  p.box('walnut', 8, 13, 24, 56, 18, 26);
  p.boxS('walnut', 5, 13, 9, 7, 18, 23);
  p.box('oak', 2, 18, 3, 62, 21, 29);              // top
  p.box(0, 2, 20, 12, 62, 21, 13);                 // plank seams
  p.box(0, 2, 20, 19, 62, 21, 20);
  p.box('linen', 12, 21, 11, 52, 22, 21);          // runner
  p.box('rust', 12, 21, 11, 15, 22, 21);
  p.box('rust', 49, 21, 11, 52, 22, 21);
  return p.model(modelRamps('oak', 'walnut', 'linen', 'rust'));
};

export default { id: 'dining-table', build };
