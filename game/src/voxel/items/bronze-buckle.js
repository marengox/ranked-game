// Bronze Buckle (belt, uncommon): a clean dark-leather belt with a heavy bronze frame buckle (the Bronze rank colour), a tail strap
// with a bronze tip and two bronze rivets in front; behind, a bronze spine plate and two keeper loops. The 3D version of
// src/assets/items/bronze-buckle.js (palette, design). Worn on the torso only (the slab round the waist, like the rope belt).
import { boneFrame, grow } from '../body/space.js';
import { torso } from '../body/anatomy.js';
import { frontZ, backZ } from '../rig/kit.js';
import { set } from '../engine.js';
import { BRONZE } from './lib/vox-art-ranks.js';

const HOLE = '#26120a', PRONG = '#ffcf94';

// The strap is the torso grown by 2.6 (a slab 3 rows tall, y 13..15), cut at z < 7 in front so the buckle can stand one voxel proud.
const ring = grow(torso, 2.6);

// one voxel proud of the strap at model column (x, y): in front (dir 1) or behind (dir -1)
const proud = (f, g, mat, x, y, dir) => {
  const [fx, fy] = f.toGrid(Math.floor(x) + 0.5, Math.floor(y) + 0.5, 0), gx = Math.floor(fx), gy = Math.floor(fy);
  const z = dir > 0 ? frontZ(g, gx, gy) : backZ(g, gx, gy);
  if (z >= 0) set(g, gx, gy, z + dir, mat);
};

function torsoGrid() {
  const f = boneFrame('torso'), g = f.grid();
  const belt = (x, y, z) => y >= 13 && y < 16 && z < 7 && ring(x, y, z) <= 0;
  f.fillWhere(g, 'strap', belt);
  f.fillWhere(g, 'strapLo', (x, y, z) => belt(x, y, z) && y < 14);   // the lower row a shade darker: the strap has an edge
  // front: the buckle, a heavy frame 10 wide x 5 tall, one voxel proud, with a dark opening and the prong across it
  f.fillWhere(g, 'bronze', (x, y, z) => z >= 7 && z < 8 && y >= 12 && y < 17 && x >= -5 && x < 5);
  f.fillWhere(g, 'bronzeLo', (x, y, z) => z >= 7 && z < 8 && y >= 12 && y < 13 && x >= -5 && x < 5);
  f.fillWhere(g, 0, (x, y, z) => z >= 7 && y >= 13 && y < 16 && x >= -3 && x < 3);              // the opening...
  f.fillWhere(g, HOLE, (x, y, z) => z >= 6 && z < 7 && y >= 13 && y < 16 && x >= -3 && x < 3);  // ...down to the dark leather
  f.fillWhere(g, PRONG, (x, y, z) => z >= 7 && z < 8 && y >= 14 && y < 15 && x >= -3 && x < 1);
  // the tail strap hangs from the right of the buckle in a lighter leather, with a bronze tip
  f.fillWhere(g, 'tail', (x, y, z) => z >= 6 && z < 7 && y >= 10 && y < 13 && x >= 5 && x < 7);
  f.fillWhere(g, 'bronzeLo', (x, y, z) => z >= 6 && z < 7 && y >= 10 && y < 11 && x >= 5 && x < 7);
  // a rivet on each side
  for (const x of [-7, 7]) proud(f, g, 'bronze', x, 14, 1);
  // back: a spine plate and two keeper loops, one voxel proud of the strap
  for (let x = -2; x < 2; x++) for (let y = 13; y < 16; y++) proud(f, g, y === 13 ? 'bronzeLo' : 'bronze', x, y, -1);
  for (const x of [-6, 5]) for (let y = 13; y < 16; y++) proud(f, g, 'bronzeLo', x, y, -1);
  return g;
}

export default {
  id: 'bronze-buckle',
  ramps: {
    strap: ['#8a6246', '#5c3e2e', '#47301f', '#321f15', '#120a06'],     // dark strap leather: the bronze stands out
    strapLo: ['#6e4a36', '#47301f', '#321f15', '#24150d', '#0e0804'],
    tail: ['#b88a64', '#8a6246', '#6a4630', '#47301f', '#1c1008'],
    bronze: BRONZE,
    bronzeLo: ['#e8a868', '#a8642e', '#7a4420', '#52290f', '#1c0e04'],
  },
  worn: { torso: torsoGrid },
};
