// Round rug (2 x 2 cells): concentric bands of gold, linen, teal, plum and rust with a ring of eight linen dots and a low
// fringe-like skirt. 2 voxels thick, lying on the floor (y = 0). Art: home-art-furniture-a.
import { canvas, rugRamps } from '../lib/furniture-a.js';

// [outer radius, material] from the centre out
const BANDS = [[4, 'rgold'], [7, 'rlinen'], [13, 'rteal'], [15, 'rlinen'], [22, 'rplum'], [24, 'rgold'], [27, 'rrust'], [28, 'rlinen']];

const build = () => {
  const p = canvas(2, 2, 2);
  const r = (x, z) => Math.hypot(x - 32, z - 32);
  p.where('rrust', (x, y, z) => r(x, z) < 30 && y < 1);                      // the skirt, one voxel lower
  p.where('rlinen', (x, y, z) => r(x, z) < 29.5 && y >= 1 && r(x, z) >= 28);
  for (let i = BANDS.length - 1; i >= 0; i--) {
    const [out, m] = BANDS[i], inner = i ? BANDS[i - 1][0] : 0;
    p.where(m, (x, y, z) => y >= 1 && r(x, z) >= inner && r(x, z) < Math.min(out, 28));
  }
  for (let k = 0; k < 8; k++) {                                              // eight dots on the plum ring
    const a = (k / 8) * Math.PI * 2, x = Math.round(32 + Math.cos(a) * 18.5) - 1, z = Math.round(32 + Math.sin(a) * 18.5) - 1;
    p.box('rlinen', x, 1, z, x + 2, 2, z + 2);
  }
  return p.model(rugRamps());
};

export default { id: 'rug-round', build };
