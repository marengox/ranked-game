// Round table: a walnut pedestal table with an oak top and a linen cloth with a rust centre. Art: home-art-furniture-a.
import { canvas, modelRamps } from '../lib/furniture-a.js';

const build = () => {
  const p = canvas(1, 1, 22);
  p.oct('walnut', 16, 16, 9, 0, 2, 5);               // base, stepped
  p.oct('walnut', 16, 16, 6, 2, 4, 3);
  p.box('walnut', 13, 4, 13, 19, 15, 19);          // column
  p.oct('walnut', 16, 16, 11, 15, 17, 6);          // apron
  p.oct('oak', 16, 16, 14, 17, 20, 9);            // top
  p.oct('linen', 16, 16, 11, 20, 21, 7);           // cloth
  p.oct('rust', 16, 16, 6, 20, 21, 4);             // a rust centre
  p.box('brass', 14, 20, 14, 18, 21, 18);
  return p.model(modelRamps('oak', 'walnut', 'linen', 'rust'));
};

export default { id: 'round-table', build };
