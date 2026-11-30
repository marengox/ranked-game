// Floor style: straw. Bundles of straw laid in rows (three voxels wide, a shaded gap between rows), cut into lengths that
// are different in every row, each length bound with a darker cord. Carries its own ramps. Art: home-art-furniture-a.
import { floorStyle } from '../lib/furniture-a.js';

const TONES = [['a1', 'a2', 'a1'], ['b1', 'b2', 'b1'], ['c1', 'c2', 'c1']];
const CUT = [[0, 13, 23], [0, 9, 20], [0, 16, 26], [0, 11, 22]]; // cuts per row (x), cycled over the 8 rows

export default floorStyle('floor-straw',
  { a1: '#d8ac48', a2: '#e6c05c', b1: '#cea040', b2: '#dcb454', c1: '#c49838', c2: '#d4ac4c', gap: '#8a6624' },
  (x, z) => {
    const row = z >> 2, lz = z & 3, cuts = CUT[row % 4].map((c) => (c + row * 5) % 32);
    if (lz === 3 || cuts.includes(x)) return ['gap', 1];
    const piece = cuts.filter((c) => c <= x).length;   // which length of the row this is
    return [TONES[(row + piece) % 3][lz], 0];
  });
