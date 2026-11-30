// The armor stand (id 'armor-stand', a 1x1 floor piece): a wooden base plate with brass studs, a pole behind the figure with brass
// bands and a brass finial, and a bracket that clasps the figure's upper back. The figure itself is a mannequin character from the
// rig (createCharacter({ mannequin: true })) wearing the stand's outfit; the world mounts it at figureAt.
// Contract: docs/ranked-game-home.md "Home art modules" ("Armor stand").
//   figureAt: [x, y, z]   voxel coordinates in the stand's model space (x, z centred on the cell, y up from the floor): where the
//                          mannequin's root (the middle of its feet, on the ground) goes. It faces +z at rot 0, like every piece.
//                          Its scale is the characters' own (one voxel = VOXEL), so the model is drawn at the default density.
//   figureHeight: 44      the mannequin is 44 voxels tall; the pole reaches a little above hats and hair (62 voxels).
// Extensions to the contract: figureAt and figureHeight (both documented here and in the done summary).
import { pick, canvas, oct, tier, Box, VOXEL } from './lib/trophies.js';

export default {
  id: 'armor-stand',
  voxel: VOXEL,
  figureAt: [0, 3, 0],
  figureHeight: 44,
  build: () => {
    const c = canvas(32, 64, 32);
    // base plate: two octagonal tiers (dark under, warm wood above), brass studs on the corners
    c.fill('dark', tier(oct(13, 3), 0, 2));
    c.fill('wood', tier(oct(11, 3), 2, 3));
    for (const [x, z] of [[-9, -9], [8, -9], [-9, 8], [8, 8]]) c.box('brass', x, 2, z, x + 2, 3, z + 2);
    c.box('brass', -2, 2, 9, 2, 3, 10); // a little brass plate on the front edge
    // the pole, behind the figure's back (and behind a cape), with brass bands and a finial
    c.box('dark', -2, 3, -14, 2, 4, -10).box('wood', -2, 4, -14, 2, 56, -10);
    c.box('brass', -3, 8, -15, 3, 10, -9).box('brass', -3, 44, -15, 3, 46, -9);
    c.box('brass', -3, 56, -15, 3, 58, -9).box('brass', -2, 58, -14, 2, 61, -10).box('brass', -1, 61, -13, 1, 62, -11);
    // two sturdy feet braces from the plate up the pole
    c.box('wood', -4, 3, -14, -2, 7, -10).box('wood', 2, 3, -14, 4, 7, -10);
    // the bracket: a bar from the pole to the figure's upper back (the torso's back plane is z = -4, its shoulders reach y = 28)
    c.box('wood', -1, 24, -13, 1, 27, -4);
    c.box('brass', -2, 23, -5, 2, 28, -4);
    return { ramps: pick('meadow', { wood: 'wood', dark: 'lampd' }), parts: { main: { grid: c.g, pivot: c.pivot, at: [0, 0, 0] } } };
  },
};
