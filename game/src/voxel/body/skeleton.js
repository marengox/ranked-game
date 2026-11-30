// The skeleton numbers: bone joints, each bone's voxel grid, and the hang points for held / attached items.
// OWNER: vox-body. The shapes are a contract with the rig (BONES / GRIDS / ANCHORS); every number may change.
// All values are in character voxels (VOXEL world units), model space (src/voxel/contract.js): origin on the ground
// between the feet, +x = the character's left, +y up, +z forward. About 44 voxels tall: sole y = 0, chin y = 26,
// top of the skull y = 44 (hair 45-46, Ben's spikes to ~50). The anatomy notes are in body/README.md.
//
// BONES: rest position of each bone's joint relative to its parent's joint. Every joint sits on an integer voxel
//        corner, so all grids share one voxel lattice at rest (except the head, see GRIDS).
// GRIDS: each bone owns a voxel grid that the base body and worn items paint into. size = [w, h, d] in voxels,
//        origin = the grid-space point that sits on the joint (the pivot). A voxel centre (gx + .5, gy + .5, gz + .5)
//        is the model-space point  jointWorld(bone) + (g - origin).  Every grid has about 2 voxels of room around the
//        body part so worn items can be thicker than skin. Every limb grid is symmetric about its own axis, so the
//        left and right grids are the same shape (items paint in model space, see body/space.js, to avoid mirroring).
//        The head grid is odd wide on purpose: column 13 is the face's centre line.
// ANCHORS: hang points, JOINT-RELATIVE (voxels from the bone's joint, not grid coordinates), so they do not depend on
//        the grid origins:  gripR / gripL  the middle of the fist (a held item's grip point goes here, its +y along
//        axis);  back  between the shoulder blades on the back plane;  crown  the top of the bare skull (hair sits
//        1-2 voxels above it, tall hats go on it).
export const BONES = {
  root: { parent: null, at: [0, 0, 0] },
  hips: { parent: 'root', at: [0, 14, 0] },
  torso: { parent: 'hips', at: [0, 1, 0] },
  head: { parent: 'torso', at: [0, 11, 0] },
  armR: { parent: 'torso', at: [-9, 10, 0] },
  armL: { parent: 'torso', at: [9, 10, 0] },
  handR: { parent: 'armR', at: [0, -9, 0] },
  handL: { parent: 'armL', at: [0, -9, 0] },
  legR: { parent: 'hips', at: [-3, 0, 0] },
  legL: { parent: 'hips', at: [3, 0, 0] },
};
export const GRIDS = {
  head: { size: [27, 29, 24], origin: [13.5, 3, 12] },  // model x -13.5..13.5, y 23..52 (neck, skull, hair, spikes), z -12..12
  torso: { size: [18, 18, 16], origin: [9, 5, 8] },     // model x -9..9, y 10..28, z -8..8
  hips: { size: [18, 9, 14], origin: [9, 6, 7] },       // model x -9..9, y 8..17, z -7..7 (pelvis and the skirt of a tunic)
  armR: { size: [8, 14, 8], origin: [4, 11, 4] },       // joint (-9, 25, 0): model x -13..-5, y 14..28, z -4..4
  armL: { size: [8, 14, 8], origin: [4, 11, 4] },       // joint (9, 25, 0): model x 5..13
  handR: { size: [8, 8, 8], origin: [4, 6, 4] },        // joint (-9, 16, 0): model y 10..18
  handL: { size: [8, 8, 8], origin: [4, 6, 4] },
  legR: { size: [10, 17, 13], origin: [5, 14, 5] },     // joint (-3, 14, 0): model x -8..2, y 0..17, z -5..8 (foot points +z)
  legL: { size: [10, 17, 13], origin: [5, 14, 5] },     // joint (3, 14, 0): model x -2..8
};
export const ANCHORS = {
  gripR: { bone: 'handR', at: [0, -2, 0], axis: [0, 1, 0] }, // the fist's centre: a held item's grip point goes here, its +y along axis
  gripL: { bone: 'handL', at: [0, -2, 0], axis: [0, 1, 0] },
  back: { bone: 'torso', at: [0, 8, -4] },                   // between the shoulder blades, on the back plane
  crown: { bone: 'head', at: [0, 18, 0] },                   // top of the bare skull
};

// Joint of a bone in model space (sum of the 'at' offsets up the parent chain).
export function jointWorld(bone) {
  let x = 0, y = 0, z = 0;
  for (let b = bone; b; b = BONES[b].parent) { const [dx, dy, dz] = BONES[b].at; x += dx; y += dy; z += dz; }
  return [x, y, z];
}
