// Skeleton instance: the bone hierarchy as three.js groups, plus where each bone's joint rests (voxels, model space).
// The numbers come from body/skeleton.js (vox-body owns them); this file only reads them.
//   createSkeleton(THREE) -> { root, bones: { [name]: Group }, rest: { [name]: [x, y, z] voxels relative to the parent } }
// Every bone is a Group whose origin is the joint, so a bone's mesh (built with origin = GRIDS[bone].origin) and
// its child bones rotate about the joint. The clips only ever set position / rotation offsets from rest.
import { BONES as BONE_NAMES } from '../contract.js';
import { BONES, GRIDS, ANCHORS } from '../body/skeleton.js';
import { VOXEL } from '../contract.js';

export { BONE_NAMES, BONES, GRIDS, ANCHORS };
export const GRID_BONES = Object.keys(GRIDS); // the bones that own a voxel grid (every bone but 'root')

// Joint position in model space (voxels): the sum of the rest offsets up the chain.
export function jointRest(name) {
  const out = [0, 0, 0];
  for (let b = BONES[name]; b; b = b.parent ? BONES[b.parent] : null) for (let i = 0; i < 3; i++) out[i] += b.at[i];
  return out;
}

export function createSkeleton(THREE) {
  const root = new THREE.Group(), bones = {}, rest = {};
  root.name = 'character';
  for (const name of BONE_NAMES) {
    const def = BONES[name], g = new THREE.Group();
    g.name = name;
    g.position.set(def.at[0] * VOXEL, def.at[1] * VOXEL, def.at[2] * VOXEL);
    bones[name] = g; rest[name] = def.at.slice();
  }
  for (const name of BONE_NAMES) (BONES[name].parent ? bones[BONES[name].parent] : root).add(bones[name]);
  return { root, bones, rest };
}

// Where an anchor hangs: the bone it belongs to, its offset from that bone's joint (voxels), and the axis the held
// item's +y should follow. Anchor offsets are relative to the joint (the pivot), not to the grid corner.
export function anchorOf(name) {
  const a = ANCHORS[name];
  if (!a) throw new Error('voxel rig: unknown anchor "' + name + '"');
  return { bone: a.bone, at: a.at.slice(), axis: (a.axis ?? [0, 1, 0]).slice() };
}
