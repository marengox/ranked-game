// Sofa: a two-seater in teal with two seat cushions, two back cushions and a rust throw pillow. Two seats: `seat` is the left cushion
// (the primary one), `seats` lists both (an extension of the contract; a world that reads only `seat` seats one). Art: home-art-furniture-a.
import { canvas, modelRamps, seatAnchor } from '../lib/furniture-a.js';

const SEATS = [21, 43].map((x) => seatAnchor([2, 1], { x, z: 20, top: 13 }));

const build = () => {
  const p = canvas(2, 1, 32);
  p.boxS('walnut', 3, 0, 4, 7, 4, 8);              // feet
  p.boxS('walnut', 3, 0, 25, 7, 4, 29);
  p.soft('teal', 2, 4, 3, 62, 9, 30);              // base
  p.softS('teal', 2, 9, 3, 10, 20, 30);            // arms
  p.soft('teal', 2, 9, 3, 62, 30, 11);             // back
  p.soft('aqua', 10, 9, 11, 32, 13, 30);           // seat cushions
  p.soft('aqua', 32, 9, 11, 54, 13, 30);
  p.soft('aqua', 11, 13, 11, 31, 27, 15);          // back cushions
  p.soft('aqua', 33, 13, 11, 53, 27, 15);
  p.soft('rust', 12, 14, 15, 21, 23, 18);          // throw pillow
  return p.model(modelRamps('teal', 'aqua', 'rust', 'walnut'));
};

export default { id: 'sofa', build, seat: SEATS[0], seats: SEATS };
