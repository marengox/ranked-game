// Wardrobe: a tall oak wardrobe with a cornice, two panelled doors with brass knobs, and walnut feet. Sits at the back of
// its cell (z = 1) so it stands against a wall. Art: home-art-furniture-a.
import { canvas, modelRamps } from '../lib/furniture-a.js';

const build = () => {
  const p = canvas(1, 1, 56);
  p.boxS('walnut', 3, 0, 2, 7, 3, 6);              // feet
  p.boxS('walnut', 3, 0, 16, 7, 3, 20);
  p.box('walnut', 3, 3, 1, 29, 5, 21);             // plinth
  p.box('oak', 2, 5, 1, 30, 52, 21);               // body
  p.box('oak', 1, 52, 1, 31, 56, 23);              // cornice
  p.box('walnut', 1, 52, 22, 31, 53, 23);          // its shadow line
  p.box('oak', 3, 53, 22, 29, 55, 23);
  p.boxS('walnut', 2, 9, 5, 3, 47, 18);            // a panel inset on each side
  for (const x0 of [4, 17]) {                      // doors: an oak frame round a walnut panel
    p.box('oak', x0, 7, 21, x0 + 11, 50, 22);
    p.box('walnut', x0 + 2, 9, 21, x0 + 9, 48, 22);
    p.box('oak', x0 + 2, 27, 21, x0 + 9, 29, 22);
  }
  p.box('walnut', 15, 7, 21, 17, 50, 22);          // the gap between the doors
  p.dotsS([[13, 28, 22, 'brass'], [13, 29, 22, 'brass'], [14, 28, 22, 'brass'], [14, 29, 22, 'brass']]);
  return p.model(modelRamps('oak', 'walnut'));
};

export default { id: 'wardrobe-cabinet', build };
