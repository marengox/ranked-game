// Wooden chair: a honey-oak kitchen chair with a baluster back and a plank seat. Art: home-art-furniture-a.
import { canvas, modelRamps, seatAnchor } from '../lib/furniture-a.js';

const SEAT = seatAnchor([1, 1], { z: 18, top: 13 });

const build = () => {
  const p = canvas(1, 1, 32);
  p.boxS('oak', 6, 0, 24, 9, 10, 27);              // front legs
  p.boxS('oak', 6, 0, 7, 9, 30, 10);               // back legs run up into the back posts
  p.boxS('walnut', 7, 4, 10, 8, 6, 24);            // side rails
  p.box('walnut', 9, 4, 24, 23, 6, 27);            // front rail
  p.box('walnut', 9, 4, 7, 23, 6, 10);             // back rail
  p.box('oak', 5, 10, 6, 27, 13, 28);              // seat
  p.box(0, 15, 12, 6, 17, 13, 28);                 // the gap between two planks
  p.box('oak', 6, 24, 7, 26, 30, 10);              // top rail
  p.boxS('walnut', 6, 30, 7, 9, 32, 10);           // post caps
  for (const x of [11, 15, 19]) p.box('oak', x, 13, 8, x + 2, 24, 9); // balusters
  return p.model(modelRamps('oak', 'walnut'));
};

export default { id: 'wooden-chair', build, seat: SEAT };
