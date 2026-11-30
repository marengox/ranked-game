// Floor style: checker marble. Cream and slate squares of 16 voxels (a 2 x 2 chess pattern per cell), a pale vein run
// through each square and a small brass stud where four squares meet. Carries its own ramps. Art: home-art-furniture-a.
import { floorStyle } from '../lib/furniture-a.js';

export default floorStyle('floor-checker-marble',
  { cream: '#eadfc4', slate: '#4c4462', vc: '#c6baa0', vs: '#665e7c', stud: '#dcac3a' },
  (x, z) => {
    const cx = x >> 4, cz = z >> 4, lx = x & 15, lz = z & 15, cream = (cx + cz) % 2 === 0;
    if ((x === 0 || x === 31) && (z === 0 || z === 31)) return ['stud', 0];        // studs at the cell corners ...
    if ((x === 15 || x === 16) && (z === 15 || z === 16)) return ['stud', 0];      // ... and in the middle
    const vein = (lx + lz + cx * 5 + cz * 3) % 16 === 0 && lx > 3 && lx < 13;
    return [cream ? (vein ? 'vc' : 'cream') : (vein ? 'vs' : 'slate'), 0];
  });
