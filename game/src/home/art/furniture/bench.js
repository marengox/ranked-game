// Bench: a two-plank oak bench on two trestle ends with a walnut stretcher. Two seats: `seat` is the left half, `seats` lists both
// (extension of the contract, see sofa). Art: home-art-furniture-a.
import { canvas, modelRamps, seatAnchor } from '../lib/furniture-a.js';

const SEATS = [20, 44].map((x) => seatAnchor([2, 1], { x, top: 13 }));

const build = () => {
  const p = canvas(2, 1, 16);
  p.boxS('oak', 6, 0, 8, 12, 10, 24);              // trestle ends
  p.boxS(0, 6, 0, 11, 12, 4, 21);                  // foot cut-out
  p.box('walnut', 11, 3, 13, 53, 6, 19);           // stretcher
  p.box('oak', 4, 10, 8, 60, 13, 16);              // two planks
  p.box('oak', 4, 10, 16, 60, 13, 24);
  p.box(0, 4, 12, 16, 60, 13, 17);                 // the seam between them
  return p.model(modelRamps('oak', 'walnut'));
};

export default { id: 'bench', build, seat: SEATS[0], seats: SEATS };
