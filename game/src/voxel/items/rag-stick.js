// Walking Stick (mainHand, common): a gnarled branch with a forked top, held in the right fist, its foot on the ground.
// Held model: its own grid, grip = the voxel point that sits in the fist (the stick's +y runs along the hand's axis).
// The fist is 14 above the ground, so grip y = 14.5 puts the foot on the floor. Built from a few clean blocks (a 2 x 2
// shaft, two knots, a twig and a two-pronged fork) so it costs few triangles and reads at game distance.
import { Grid3, fill, Box } from '../engine.js';
import { WOOD, WOOD_D, WOOD_L } from '../body/rags.js';

const W = 9, H = 38, D = 9, CX = 4, CZ = 4; // the shaft's cells are x 3..4, z 3..4 (a 2 x 2 column centred on x = 4, z = 4)
function build() {
  const g = Grid3(W, H, D), box = (...a) => Box(...a);
  fill(g, WOOD, box(3, 0, 3, 5, 30, 5));                        // the shaft, 2 x 2, with a little lean: it shifts one voxel at y 15 and 24
  fill(g, WOOD, box(4, 15, 3, 6, 30, 5)); fill(g, WOOD, box(3, 0, 3, 5, 15, 5));
  fill(g, WOOD, box(4, 24, 3, 6, 31, 5));
  fill(g, WOOD_D, box(2, 6, 2, 5, 9, 5));                       // a knot near the foot (3 x 3)
  fill(g, WOOD_D, box(3, 19, 2, 6, 22, 5));                     // and one higher up, on the shifted shaft
  fill(g, WOOD, box(5, 12, 3, 8, 13, 4));                       // a short twig out to the left, 3 long
  fill(g, WOOD_L, box(3, 0, 3, 4, 5, 5));                       // the foot's lit side
  fill(g, WOOD, box(4, 31, 3, 6, 34, 5));                       // the fork: the shaft splits into a long prong ...
  fill(g, WOOD, box(3, 33, 3, 5, 37, 5));
  fill(g, WOOD, box(6, 31, 3, 8, 35, 5));                       // ... and a short one leaning out
  return g;
}
export default { id: 'rag-stick', held: { model: build, grip: [CX + 0.5, 14.5, CZ + 0.5] } };
