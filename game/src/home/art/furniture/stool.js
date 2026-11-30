// Stool: a birch-topped stool with a rust cushion on four oak legs. Art: home-art-furniture-a.
import { canvas, modelRamps, seatAnchor } from '../lib/furniture-a.js';

const SEAT = seatAnchor([1, 1], { top: 13 });

const build = () => {
  const p = canvas(1, 1, 16);
  for (const x of [10, 19]) for (const z of [10, 19]) p.box('oak', x, 0, z, x + 3, 8, z + 3); // legs
  p.box('walnut', 13, 3, 10, 19, 5, 13); p.box('walnut', 13, 3, 19, 19, 5, 22);                 // rails
  p.box('walnut', 10, 3, 13, 13, 5, 19); p.box('walnut', 19, 3, 13, 22, 5, 19);
  p.oct('birch', 16, 16, 10, 8, 11, 6);            // top
  p.oct('rust', 16, 16, 8, 11, 13, 5);             // cushion
  p.box('brass', 15, 13, 15, 17, 14, 17);          // a button
  return p.model(modelRamps('oak', 'walnut', 'birch', 'rust'));
};

export default { id: 'stool', build, seat: SEAT };
