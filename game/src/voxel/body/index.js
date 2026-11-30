// The voxel base body: the interface with the rig (vox-rig) and the toolbox for item artists.
//   baseGrids()            -> { [bone]: Grid3 }   skin + plain underclothes, every grid exactly GRIDS[bone].size
//   identityGrids(player)  -> { hair: { [bone]: Grid3 }, hairTop: { [bone]: Grid3 }, face: { [bone]: Grid3 } }
//                             (only the head carries identity today; bones without voxels are simply absent)
// Anatomy (where each body part is, with numbers) is in README.md; the shapes are in anatomy.js, the drawing helpers
// (model-space shapes, boneFrame) in space.js. Item modules import those directly.
export { baseGrids } from './base.js';
export { identityGrids, PLAYER_IDS, HAT_LINE } from './identity.js';
export { BONES, GRIDS, ANCHORS, jointWorld } from './skeleton.js';
export * as anatomy from './anatomy.js';
export * from './space.js';
