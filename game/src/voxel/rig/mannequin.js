// The mannequin body: the armor stand's figure. Same proportions as the real body (so every garment fits it the
// way it fits a player) but built of wood: no hair, no face, no ears, a plain head, and dark joint pegs where a
// wooden doll would be pinned (neck, shoulders, wrists, hips, ankles). Pure (no three.js).
//   mannequinGrids() -> { [bone]: Grid3 }   (a fresh copy each call)    MANNEQUIN_RAMPS -> { [name]: ramp }
// Drawn from the body's anatomy shapes (body/anatomy.js, body/space.js), so it follows the skeleton.
import { clone } from '../engine.js';
import { GRIDS } from '../body/skeleton.js';
import { boneFrame, inter, above, below } from '../body/space.js';
import { skull, neck, torso, pelvis, arm, fist, leg } from '../body/anatomy.js';

export const WOOD = 'stand:wood', JOINT = 'stand:joint', GRAIN = 'stand:grain';
// [highlight, base, mid, shadow, outline]: a pale pine for the limbs and a darker walnut for the pegs
export const MANNEQUIN_RAMPS = Object.freeze({
  [WOOD]: Object.freeze(['#f0d49c', '#d4ad72', '#b08852', '#86643a', '#3d2a14']),
  [GRAIN]: Object.freeze(['#e6c586', '#c49c62', '#a07a44', '#765630', '#3d2a14']),
  [JOINT]: Object.freeze(['#8a6440', '#6a4a2a', '#503620', '#3a2614', '#1f140a']),
});

function build(bone) {
  const f = boneFrame(bone), g = f.grid();
  const s = { armR: -1, armL: 1, handR: -1, handL: 1, legR: -1, legL: 1 }[bone];
  if (bone === 'head') {
    f.fill(g, JOINT, neck);                // the peg the head turns on
    f.fill(g, WOOD, skull);                // a plain rounded block of a head
    f.fill(g, GRAIN, inter(skull, above(43)));    // the crown: a different board, so the head reads as a turned piece
  } else if (bone === 'torso') {
    f.fill(g, WOOD, torso);
    f.fill(g, GRAIN, inter(torso, above(15), below(16))); // a seam at the waist
  } else if (bone === 'hips') {
    f.fill(g, WOOD, pelvis);
  } else if (bone === 'armR' || bone === 'armL') {
    f.fill(g, WOOD, arm(s));
    f.fill(g, JOINT, inter(arm(s), above(24.5)));               // the shoulder cap (a pin the arm hangs from)
    f.fill(g, JOINT, inter(arm(s), above(15), below(16.5)));    // the wrist peg
  } else if (bone === 'handR' || bone === 'handL') {
    f.fill(g, WOOD, fist(s));
  } else if (bone === 'legR' || bone === 'legL') {
    f.fill(g, WOOD, leg(s));
    f.fill(g, JOINT, inter(leg(s), above(10), below(11.5)));    // the hip peg, just under the pelvis
    f.fill(g, JOINT, inter(leg(s), above(3), below(4)));        // the ankle peg
  }
  return g;
}

let cache = null;
export function mannequinGrids() {
  cache ??= Object.fromEntries(Object.keys(GRIDS).map((b) => [b, build(b)]));
  return Object.fromEntries(Object.entries(cache).map(([b, g]) => [b, clone(g)]));
}
