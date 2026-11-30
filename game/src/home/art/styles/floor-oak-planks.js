// Floor style: oak planks. Four rows of 8-voxel planks along x, butt joints staggered row by row, a groove between planks
// and a few grain marks. Carries its own ramps (see floorStyle in lib/furniture-a.js). Art: home-art-furniture-a.
import { floorStyle } from '../lib/furniture-a.js';

const SHADES = ['a', 'b', 'c', 'd', 'e', 'f'];
const JOINT = [20, 8, 26, 14];   // x of the second butt joint of each row (the first is at the cell edge)

export default floorStyle('floor-oak-planks',
  { a: '#9c6e48', b: '#92663f', c: '#a47650', d: '#8a5f3a', e: '#98694a', f: '#946842', grain: '#80542f', groove: '#4a2e1a' },
  (x, z) => {
    const row = z >> 3, zz = z & 7, j = JOINT[row];
    if (zz === 7 || x === 0 || x === j) return ['groove', 1];
    const seg = x < j ? 0 : 1;
    // grain: a short darker run along the plank, in a different place on every plank
    const g0 = (row * 7 + seg * 11) % 9 + (seg ? j : 0) + 3;
    if (zz === 3 && x >= g0 && x < g0 + 7) return ['grain', 0];
    if (zz === 5 && x >= g0 + 6 && x < g0 + 10) return ['grain', 0];
    return [SHADES[(row * 2 + seg + (row >> 1)) % SHADES.length], 0];
  });
