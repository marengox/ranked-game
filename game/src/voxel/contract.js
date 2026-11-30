// Shared numbers for voxel characters and bosses. Read docs/ranked-game-voxel.md first.
// World scale: a character voxel is VOXEL world units (the same as a sprite pixel, PX), so characters keep the
// size they have as sprites (~1.4 units tall). Boss voxels are BOSS_VOXEL (bosses read about 3 units tall).
export const VOXEL = 1 / 32;
export const BOSS_VOXEL = 1 / 16;

// Character skeleton: bone names (the numbers live in src/voxel/body/skeleton.js, owned by the body).
// Model space: origin at the centre of the feet on the ground, +y up, +z forward (the character faces +z),
// the character's right hand on -x.
export const BONES = Object.freeze(['root', 'hips', 'torso', 'head', 'armR', 'armL', 'handR', 'handL', 'legR', 'legL']);

// Where each equipment slot goes. "worn" slots paint into the body's bone grids (merged before meshing, so no
// z-fighting); "held"/"attached" slots are their own models hung on an anchor. Aura stays a scene effect.
export const SLOT_MOUNT = Object.freeze({
  head: 'worn', hair: 'worn', face: 'worn', torso: 'worn', belt: 'worn', legs: 'worn', feet: 'worn',
  mainHand: 'held', offHand: 'held', back: 'attached', aura: 'effect',
});

// Animation clips every character supports (the rig owns them). The scene maps play() effects onto these.
// idle, stance (the combat idle: play('stance') makes it what one-shots return to, play('idle') puts idle back) and walk loop (walk takes { speed }), attack, hit and cheer are one-shots, defeated and sit hold
// (sit takes { seat }); see src/voxel/rig/clips.js. walk and sit are for player homes (docs/ranked-game-home.md).
export const CLIPS = Object.freeze(['idle', 'attack', 'hit', 'cheer', 'defeated', 'walk', 'sit', 'stance']);
