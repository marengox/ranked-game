// Long rug (3 x 1 cells): a plum runner with a rust border, three teal diamonds with gold hearts and linen fringe at both
// ends. 2 voxels thick, lying on the floor (y = 0). Art: home-art-furniture-a.
import { canvas, rugRamps } from '../lib/furniture-a.js';

const build = () => {
  const p = canvas(3, 1, 2);
  p.box('rrust', 3, 0, 3, 93, 2, 29);                                         // border
  p.box('rlinen', 5, 1, 5, 91, 2, 27);                                        // linen line inside it
  p.box('rplum', 6, 1, 6, 90, 2, 26);                                         // field
  for (const cx of [20, 48, 76]) {
    p.where('rteal', (x, y, z) => y >= 1 && Math.abs(x - cx) + Math.abs(z - 16) < 10);
    p.where('rlinen', (x, y, z) => y >= 1 && Math.abs(x - cx) + Math.abs(z - 16) < 7.5 && Math.abs(x - cx) + Math.abs(z - 16) >= 6);
    p.where('rgold', (x, y, z) => y >= 1 && Math.abs(x - cx) + Math.abs(z - 16) < 4);
  }
  for (const cx of [34, 62]) p.box('rgold', cx - 1, 1, 15, cx + 1, 2, 17);    // small gold marks between the diamonds
  for (let z = 4; z < 29; z += 2) { p.box('rlinen', 0, 0, z, 3, 1, z + 1); p.box('rlinen', 93, 0, z, 96, 1, z + 1); } // fringe
  return p.model(rugRamps());
};

export default { id: 'rug-long', build };
