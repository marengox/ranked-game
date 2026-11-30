// Wildbloom Trousers (legs, rare): meadow-green work trousers with rolled sage cuffs, grass stains growing up from the hems and
// clover patches. The front carries a clover knee patch (right) and a daisy (left); the back a patch pocket with a flower.
// Voxel version of assets/items/wildbloom-trousers.js. Worn on both legs (tube, cuff, patches) and the hips (the waist).
import { frame, WILD } from './lib/vox-art-sets-warm.js';
import { grow } from '../body/space.js';
import { legOnly, pelvis } from '../body/anatomy.js';

const HEM = 5.5; // the cuff's lower edge (the sandals' ankle band sits just below)

function legGrid(bone, s) {
  const f = frame(bone), g = f.grid(), lg = legOnly(s), tube = grow(lg, 1), cuff = grow(lg, 1.5);
  const xi = (x) => s * x; // distance from the middle line, 0.5 .. 7: the legs never cross it
  const trouser = (x, y, z) => xi(x) > 0 && y >= HEM && tube(x, y, z) <= 0;
  const cuffed = (x, y, z) => xi(x) > 0 && y >= HEM && y < HEM + 2 && cuff(x, y, z) <= 0;
  f.fillWhere(g, 'cord', trouser);
  f.fillWhere(g, 'sage', cuffed);                                                       // the rolled cuff, a flared band
    // grass stains: tufts of blades climbing from the cuff on the front, the outside and the back (2-4 high)
  const surface = (x, y, z) => trouser(x, y, z) && !(trouser(x, y, z + 1) && trouser(x, y, z - 1) && trouser(x + s, y, z) && trouser(x - s, y, z));
  const blade = (x, y, z) => {
    const u = xi(x), h = y - (HEM + 2);
    if (z > 1) return (u === 1.5 && h < 3) || (u === 2.5 && h < 2) || (u === 4.5 && h < 3) || (u === 6.5 && h < 4);
    if (z < -1) return (u === 1.5 && h < 2) || (u === 3.5 && h < 4) || (u === 5.5 && h < 2);
    return false;
  };
  f.fillWhere(g, 'grass', (x, y, z) => y >= HEM + 2 && surface(x, y, z) && blade(x, y, z));
  // front: a clover patch on the right knee, a daisy on the left thigh
  const patch = (cx, y0, z, mat, ring) => { for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) f.dot(g, ring && (i === 0 || i === 4) && (j === 0 || j === 4) ? ring : mat, s * (cx - 2 + i + 0.5), y0 + j + 0.5, z); };
  if (s < 0) {
    patch(3.5, 8, 4.5, 'leaf', 'sage');
    for (const [i, j] of [[0, 1], [-1, 0], [0, 0], [1, 0], [0, -1]]) f.dot(g, i === 0 && j === 0 ? 'vest2' : 'trim', s * (3.5 + i), 10.5 + j, 4.5);
  } else {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) f.dot(g, i === 0 && j === 0 ? 'sun' : 'daisy', 3.5 + i, 10.5 + j, 4.5);
  }
  // back: a patch pocket with a pink flower on the right leg, a plain seat patch on the left
  if (s < 0) {
    patch(3.5, 8, -4.5, 'leaf', 'sage');
    for (const [i, j] of [[0, 1], [-1, 0], [1, 0], [0, -1]]) f.dot(g, 'bloom', -(3.5 + i), 10.5 + j, -4.5);
    f.dot(g, 'sun', -3.5, 10.5, -4.5);
  } else {
    patch(3.5, 8, -4.5, 'sage', 'leaf');
  }
  return g;
}

function hipsGrid() {
  const f = frame('hips'), g = f.grid(), p = grow(pelvis, 0.9);
  f.fillWhere(g, 'cord', (x, y, z) => y >= 12.5 && p(x, y, z) <= 0);
  return g;
}

export default {
  id: 'wildbloom-trousers',
  ramps: { ...WILD },
  worn: { legR: () => legGrid('legR', -1), legL: () => legGrid('legL', 1), hips: hipsGrid },
};
