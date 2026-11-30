// Coffee table: a low oak table with a birch inset on top and a walnut shelf underneath. Art: home-art-furniture-a.
import { canvas, modelRamps } from '../lib/furniture-a.js';

const build = () => {
  const p = canvas(2, 1, 13);
  p.boxS('walnut', 6, 0, 7, 10, 10, 11);           // legs
  p.boxS('walnut', 6, 0, 21, 10, 10, 25);
  p.box('walnut', 8, 3, 8, 56, 5, 24);             // lower shelf
  p.box('oak', 4, 10, 5, 60, 13, 27);              // top
  p.box('birch', 8, 12, 9, 56, 13, 23);            // inset
  return p.model(modelRamps('oak', 'walnut', 'birch'));
};

export default { id: 'coffee-table', build };
