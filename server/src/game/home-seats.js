// The server ships no meshes. These centred hip anchors (32 voxels per cell)
// are checked against every seating model, in all rotations, in home-seats.test.js.
import { seatsOf } from './shared/home-layout.js';

const cushion = (x, z) => ({ at: [x, 17, z], facing: 0 });
const anchors = new Map([
  ['wooden-chair', cushion(0, 2)],
  ['armchair', cushion(0, 4)],
  ['stool', cushion(0, 0)],
  ['sofa', [cushion(-11, 4), cushion(11, 4)]],
  ['bench', [cushion(-12, 0), cushion(12, 0)]],
]);

export function homeSeats(home) {
  const seats = new Map();
  for (const seat of seatsOf(home, ref => anchors.get(ref))) {
    if (seat.approach) seats.set(seat.key, seat);
  }
  return seats;
}
