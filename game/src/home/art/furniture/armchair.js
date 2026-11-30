// Armchair: a plum upholstered club chair with rolled arms, a lighter seat cushion and a mustard throw pillow. Art: home-art-furniture-a.
import { canvas, modelRamps, seatAnchor } from '../lib/furniture-a.js';

const SEAT = seatAnchor([1, 1], { z: 20, top: 13 });

const build = () => {
  const p = canvas(1, 1, 32);
  p.boxS('walnut', 3, 0, 4, 7, 4, 8);              // feet
  p.boxS('walnut', 3, 0, 25, 7, 4, 29);
  p.soft('plum', 2, 4, 3, 30, 9, 30);              // base
  p.softS('plum', 2, 9, 3, 9, 20, 30);             // arms
  p.soft('plum', 2, 9, 3, 30, 32, 11);             // back
  p.soft('rose', 9, 9, 11, 23, 13, 30);            // seat cushion
  p.soft('rose', 10, 13, 11, 22, 26, 15);          // back cushion
  p.soft('gold', 16, 13, 15, 24, 22, 18);          // throw pillow
  return p.model(modelRamps('plum', 'rose', 'walnut'));
};

export default { id: 'armchair', build, seat: SEAT };
