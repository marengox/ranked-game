// Frayed Rope (belt, common): a twisted rope round the waist, tied in a knot on the front with two frayed ends. It is
// a 2-voxel band at y 14-15 round the waist, over the tunic.
// Worn on the torso (its grid reaches down to y 10 for the loose ends).
import { boneFrame, grow } from '../body/space.js';
import { torso } from '../body/anatomy.js';
import { ROPE, ROPE_D, ROPE_L } from '../body/rags.js';

// The belt is the torso grown by 3 (a solid slab 2 voxels tall: its inside is hidden), so it hugs a bare body and stands
// 1-2 voxels proud of a tunic or any other torso piece (those are at most 2 thick).
const ring = grow(torso, 3);
function torsoGrid() {
  const f = boneFrame('torso'), g = f.grid();
  f.fillWhere(g, ROPE, (x, y, z) => y >= 14 && y < 16 && ring(x, y, z) <= 0);
  // the twist: the lower row is a darker strand (two flat bands read as a twisted rope, and cost little)
  f.fillWhere(g, ROPE_D, (x, y, z) => y >= 14 && y < 15 && ring(x, y, z) <= 0);
  // the knot (front, a little left of centre): 3 x 3, up to z 8, rows 13-15, and three frayed ends hanging to y 10
  for (let x = 1; x < 4; x++) for (let y = 13; y < 16; y++) for (const z of [7, 8]) f.dot(g, z === 7 ? ROPE_D : ROPE, x + 0.5, y + 0.5, z + 0.5);
  f.dot(g, ROPE_L, 2.5, 14.5, 8.5);
  for (const [x, y, c] of [[1.5, 12.5, ROPE], [1.5, 11.5, ROPE_D], [1.5, 10.5, ROPE_L], [3.5, 12.5, ROPE_D], [3.5, 11.5, ROPE], [2.5, 12.5, ROPE_L]]) f.dot(g, c, x, y, 7.5);
  return g;
}
export default { id: 'rag-rope-belt', worn: { torso: torsoGrid } };
