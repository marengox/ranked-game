// Wildbloom Vest (torso, rare): a leaf-green vest over the linen shirt with clover embroidery, a daisy pinned on the lapel,
// shoulder caps shaped like leaves and a hem cut in leaf points. The front opens in a V (pale piping, shirt inside); the back
// carries an embroidered clover medallion. Sleeveless: the bare arms show below the caps. Voxel version of assets/items/wildbloom-vest.js.
// Worn on the torso and hips (the same fitted shape, so the hem follows the waist) and on both arms (the leaf caps).
import { frame, WILD, tri } from './lib/vox-art-sets-warm.js';
import { grow, sdBox, union, sub } from '../body/space.js';
import { torso, pelvis, neck } from '../body/anatomy.js';

// the vest: the torso one voxel thicker, plus the pelvis for the skirt; leaf points at the hem, front and back (3 deep, 5 wide)
const fitted = union(grow(torso, 1), grow(pelvis, 1.2));
const hemY = (x, z) => (Math.abs(z - 0.5) > 3.6 ? 10.5 + 3 * tri(x / 5 + 0.5) : 12.5);
const noNeck = grow(neck, 1.1);
const vest = (x, y, z) => fitted(x, y, z) <= 0 && y >= hemY(x, z) && noNeck(x, y, z) > 0;
// the V of the opening, in front of the chest: from the collar down to y 19
const inV = (x, y, z) => z > 2 && y >= 19 && Math.abs(x) < (y - 19) * 0.62 + 0.4;
const nearV = (x, y, z) => z > 2 && y >= 18 && Math.abs(x) < (y - 19) * 0.62 + 1.7;
const front = (x, y, z) => vest(x, y, z) && !vest(x, y, z + 1); // the outermost layer facing front / back
const back = (x, y, z) => vest(x, y, z) && !vest(x, y, z - 1);

const CLOVER = ['.T.', 'TST', '.T.'];
function stamp(f, g, rows, cx, cy, z, mat, heart) {
  rows.forEach((row, j) => [...row].forEach((ch, i) => { if (ch !== '.') f.dot(g, ch === 'S' ? heart : mat, cx + i - 1, cy + 1 - j, z); }));
}

function bodyGrid(bone) {
  const f = frame(bone), g = f.grid();
  f.fillWhere(g, 'vest', vest);
  f.fillWhere(g, 'vest2', (x, y, z) => vest(x, y, z) && Math.abs(x) > 6.5 && Math.abs(z - 0.5) < 3);                      // the side panels
  f.fillWhere(g, 'shirt', (x, y, z) => inV(x, y, z) && grow(torso, 0.6)(x, y, z) <= 0);                                     // the linen in the V
  // the V is open: carve the vest out of it
  f.fillWhere(g, 0, (x, y, z) => inV(x, y, z) && grow(torso, 0.6)(x, y, z) > 0);
  f.fillWhere(g, 'sage', (x, y, z) => front(x, y, z) && !inV(x, y, z) && nearV(x, y, z));                                 // pale piping
  // closure below the V: a stitched line and two bud buttons
  f.fillWhere(g, 'sage', (x, y, z) => front(x, y, z) && y < 19 && y > 14 && Math.abs(x) < 0.6 && (Math.floor(y) % 2 === 1));
  for (const y of [17.5, 15.5]) f.dot(g, 'bloom', 0, y, 6.5), f.dot(g, 'bloom', -1, y, 6.5);
  // clover embroidery on the front panels and a daisy on the lapel (the character's left)
  stamp(f, g, CLOVER, -6, 22.5, 6.5, 'trim', 'vest2');
  stamp(f, g, CLOVER, -4, 17.5, 6.5, 'trim', 'vest2');
  stamp(f, g, CLOVER, 5, 17.5, 6.5, 'trim', 'vest2');
  stamp(f, g, ['DDD', 'DSD', 'DDD'], 5, 22.5, 6.5, 'daisy', 'sun');
  // the back: a cream ring with a four-leaf clover in it
  f.fillWhere(g, 'trim', (x, y, z) => back(x, y, z) && Math.hypot(x, y - 19.5) >= 4.2 && Math.hypot(x, y - 19.5) < 5.2);
  f.fillWhere(g, 'trim', (x, y, z) => back(x, y, z) && Math.abs(x) > 0.9 && Math.abs(x) < 3 && Math.abs(y - 19.5) > 0.9 && Math.abs(y - 19.5) < 3);
  f.fillWhere(g, 'sage', (x, y, z) => back(x, y, z) && Math.hypot(x, y - 19.5) < 4.2 && (Math.abs(x) < 0.9 || Math.abs(y - 19.5) < 0.9) && Math.hypot(x, y - 19.5) > 1);
  return g;
}

// a leaf lying on the shoulder: a rounded cap whose lower edge slants down towards the outside, with a pale vein
function capGrid(bone, s) {
  const f = frame(bone), g = f.grid(), box = sdBox(s * 9, 24.2, 0, 3.4, 3.4, 3.4, 1.7);
  const cap = (x, y, z) => box(x, y, z) <= 0 && y >= 23.4 - 0.8 * (s * x - 9);
  f.fillWhere(g, 'vest2', cap);
  f.fillWhere(g, 'vest', (x, y, z) => cap(x, y, z) && y >= 25);
  f.fillWhere(g, 'sage', (x, y, z) => cap(x, y, z) && Math.abs(z) < 0.6 && Math.abs(y - (26.2 - 0.62 * (s * x - 9) )) < 0.6);
  return g;
}

export default {
  id: 'wildbloom-vest',
  ramps: { ...WILD },
  worn: { torso: () => bodyGrid('torso'), hips: () => bodyGrid('hips'), armR: () => capGrid('armR', -1), armL: () => capGrid('armL', 1) },
};
