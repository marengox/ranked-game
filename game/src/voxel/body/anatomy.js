// The body parts as shapes in MODEL space (see space.js), shared by the base body, the identities and the rag items, so
// every layer that hugs the body is grow(shape, n). Numbers are described in body/README.md. s = -1 is the character's
// right side (-x), s = +1 his left.
import { sdBox, sdEll, sdCylY, union } from './space.js';

// Head: a rounded box (flat front 13 voxels wide, chamfered corners). x -9.5..9.5, y 26..44, z -8..9. The skull centre is
// (0, 35, 0.5); the chin is y = 26, the face's centre line x = 0.
export const SKULL = { cx: 0, cy: 35, cz: 0.5, rx: 9.5, ry: 9, rz: 8.5, r: 3.5 };
export const skull = sdBox(SKULL.cx, SKULL.cy, SKULL.cz, SKULL.rx, SKULL.ry, SKULL.rz, SKULL.r);
export const ear = (s) => sdEll(s * 9.9, 34, 0, 1.7, 2.5, 1.9);
export const ears = union(ear(-1), ear(1));
export const neck = sdCylY(0, 0.5, 2.7, 23, 28);

// Torso: y 13..25 (the waist, the joint, is y 15), x -6..6 at the waist widening to -7..7 at the chest, z -4..5 (the
// chest's front plane is z = 5, the back plane z = -4).
export const TORSO = { y0: 13, y1: 25, cz: 0.5, hz: 4.5, r: 2 };
export function torso(x, y, z) {
  const hx = 6 + Math.max(0, Math.min(1, (y - 15) / 5)); // 6 at the waist, 7 from y = 20 up
  return sdBox(0, 19, TORSO.cz, hx, 6, TORSO.hz, TORSO.r)(x, y, z);
}
// Pelvis (under the shorts): y 11..16, x -6.6..6.6, z -4..5.
export const pelvis = sdBox(0, 13.5, 0.5, 6.6, 2.5, 4.5, 1.5);

// Arms: 4 x 4 voxels, shoulder cap at y 26, the shoulder joint at y 25, the wrist joint at y 16.
export const arm = (s) => sdBox(s * 9, 20.5, 0, 2, 5.5, 2, 1.6);
// Fist: 4 x 4 x 4 below the wrist (y 12..16), the thumb is one voxel on the front.
export const fist = (s) => sdBox(s * 9, 14, 0, 2, 2, 2, 1.1);

// Legs: 6 wide (x 0..6 on the left), 6 deep (z -3..3), the hip joint at y 14; the foot is 3 high, z -3..6.
export const legOnly = (s) => sdBox(s * 3, 8.5, 0, 3, 6.5, 3, 1.4);
export const foot = (s) => sdBox(s * 3, 1.5, 1.5, 3, 1.5, 4.5, 1.2);
export const leg = (s) => union(legOnly(s), foot(s));

// Where the underclothes end: the undershirt's sleeves (y), the shorts' legs (y).
export const SLEEVE_END = 21;
export const SHORTS_END = 9;

// The face, on the head grid (see README): rows are model y, columns model x (0 = centre line).
export const FACE = { eyeRows: [33, 34, 35], eyeCols: [3, 4], browRow: 37, noseRow: 31, mouthRow: 28, hatLine: 37 };
