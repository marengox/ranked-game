// Floor style: plum carpet. A deep plum pile with a lattice of lighter diamonds and a gold stud where the lines cross.
// Carries its own ramps. Art: home-art-furniture-a.
import { floorStyle } from '../lib/furniture-a.js';

export default floorStyle('floor-plum-carpet',
  { pile: '#74305a', line: '#8c4470', gold: '#e0ac38' },
  (x, z) => {
    const a = (x + z) & 15, b = (x - z + 32) & 15;
    if (a < 2 && b < 2) return ['gold', 0];         // the crossings of the diagonal lattice (2 x 2 studs)
    if (a === 0 || b === 0) return ['line', 0];
    return ['pile', 0];
  });
