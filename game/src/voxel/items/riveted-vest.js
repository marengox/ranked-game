// Riveted Iron Vest (torso, uncommon): the humblest rank piece. A dark leather vest with a straight hem and a plain collar, two
// iron-grey plates riveted on the chest (a broad upper one and a narrower lower one) and one small pale diamond stud in the Iron rank
// colour in the middle of the upper plate. Back: one broad plate split by a leather spine strap, four rivets. The 3D version of
// src/assets/items/riveted-vest.js (palette, design). Worn on the torso and the hips (the same fitted shape, so the hem follows the waist).
// The plates stand one voxel proud of the leather, so a belt (the Bronze buckle's strap and frame) sits on top of them.
import { grow, union, boneFrame } from '../body/space.js';
import { torso, pelvis, neck } from '../body/anatomy.js';
import { IRON } from './lib/vox-art-ranks.js';

const RIVET = '#e4e7ee';

// the vest: the torso one voxel thicker and the pelvis for the skirt, a straight hem at y 11.5, a hole for the neck
const fitted = union(grow(torso, 1), grow(pelvis, 1.2));
const noNeck = grow(neck, 1.1);
const vest = (x, y, z) => fitted(x, y, z) <= 0 && y >= 11.5 && noNeck(x, y, z) > 0;

// plates, as boxes in model space: [x half-width, y0, y1]. Front plates sit on the leather at z 6..7, the back plate at z -6..-5.
const UP = { hx: 5, y0: 20, y1: 24 }, LO = { hx: 4, y0: 17, y1: 20 };
const BACK = { hx: 5, y0: 18, y1: 24 };
const inPlate = (p, x, y) => Math.abs(x) < p.hx && y >= p.y0 && y < p.y1;
const frontPlate = (x, y, z) => z >= 6 && z < 7 && (inPlate(UP, x, y) || inPlate(LO, x, y));
const backPlate = (x, y, z) => z >= -6 && z < -5 && inPlate(BACK, x, y) && Math.abs(x) >= 1;

function bodyGrid(bone) {
  const f = boneFrame(bone), g = f.grid();
  f.fillWhere(g, 'leather', vest);
  f.fillWhere(g, 'leatherLo', (x, y, z) => vest(x, y, z) && y < 12.5);                                  // the hem row, a shade darker
  f.fillWhere(g, 'leatherLo', (x, y, z) => vest(x, y, z) && y >= 24.5 && grow(neck, 2.4)(x, y, z) <= 0); // the collar roll
  if (bone !== 'torso') return g;
  // front: the two plates (the lower one a shade darker), the shaded edge row under each, a leather seam between
  f.fillWhere(g, 'plate', (x, y, z) => frontPlate(x, y, z) && inPlate(UP, x, y));
  f.fillWhere(g, 'plateLo', (x, y, z) => frontPlate(x, y, z) && inPlate(LO, x, y));
  f.fillWhere(g, 'plateLo', (x, y, z) => frontPlate(x, y, z) && inPlate(UP, x, y) && y < UP.y0 + 1);
  // rivets: one voxel proud, in the corners of each plate
  for (const [x, y] of [[-4, 23], [3, 23], [-4, 20], [3, 20], [-3, 19], [2, 19], [-3, 17], [2, 17]]) f.dot(g, 'rivet', x + 0.5, y + 0.5, 7.5);
  // the rank accent: a small diamond stud on the upper plate
  f.dot(g, 'iron', -0.5, 22.5, 7.5); f.dot(g, 'iron', 0.5, 22.5, 7.5);
  f.dot(g, 'iron', -0.5, 21.5, 7.5); f.dot(g, 'iron', 0.5, 21.5, 7.5);
  f.dot(g, 'ironHi', -0.5, 22.5, 7.5);
  // back: one broad plate split by the leather spine strap, rivets in the corners
  f.fillWhere(g, 'plate', backPlate);
  f.fillWhere(g, 'plateLo', (x, y, z) => backPlate(x, y, z) && y < BACK.y0 + 1);
  for (const [x, y] of [[-5, 23], [4, 23], [-5, 18], [4, 18]]) f.dot(g, 'rivet', x + 0.5, y + 0.5, -6.5);
  return g;
}

export default {
  id: 'riveted-vest',
  ramps: {
    leather: ['#7a5438', '#523624', '#3c2618', '#291a0f', '#0e0804'],      // dark leather: the plates stand out, the bronze buckle still reads on top
    leatherLo: ['#5e3e28', '#3c2618', '#2c1a10', '#1e1109', '#0a0502'],
    plate: ['#a4aab8', '#7a8090', '#5e6474', '#454a58', '#14161e'],         // plain iron-grey plate, cooler and darker than the Iron accent
    plateLo: ['#8a90a0', '#646a7a', '#4c515f', '#363a46', '#101218'],
    rivet: ['#ffffff', '#e4e7ee', '#b4b9c6', '#8a90a0', '#14161e'],
    iron: ['#f4f0ea', '#bfb9b1', IRON[1], IRON[2], IRON[4]],              // the Iron rank colour, lifted a step so the little stud reads on the grey plate
    ironHi: ['#ffffff', '#f6f2ec', '#e0dad2', '#a8a39c', '#1c1a18'],
  },
  worn: { torso: () => bodyGrid('torso'), hips: () => bodyGrid('hips') },
};
