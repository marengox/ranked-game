// Side table: a small birch-topped table with a lower shelf and a drawer. Art: home-art-furniture-a.
import { canvas, modelRamps } from '../lib/furniture-a.js';

const build = () => {
  const p = canvas(1, 1, 18);
  p.boxS('walnut', 7, 0, 7, 10, 15, 10);           // legs
  p.boxS('walnut', 7, 0, 22, 10, 15, 25);
  p.box('oak', 10, 4, 22, 22, 6, 25);              // lower shelf's front rail
  p.box('oak', 8, 4, 8, 24, 6, 24);                // lower shelf
  p.box('walnut', 8, 10, 8, 24, 15, 24);           // apron
  p.box('oak', 10, 10, 24, 22, 14, 25);            // drawer front
  p.box('brass', 14, 11, 25, 18, 12, 26);          // pull
  p.box('birch', 5, 15, 5, 27, 18, 27);            // top
  return p.model(modelRamps('oak', 'walnut', 'birch'));
};

export default { id: 'side-table', build };
