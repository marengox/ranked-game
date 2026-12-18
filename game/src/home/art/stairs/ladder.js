// Staircase kit: compact loft ladder [1,1] (id 'ladder'). OWNER: stairs-art ladder (task 4087).
// Pure data (no three.js): sculpt volumes centred on the footprint, entry +Z at rot 0, exit +Z (contract change from
// Gilgamesh, supersedes the brief's -Z: you climb towards -Z, then turn round at the hatch and step off towards +Z).
// Contract: .scratch/ranked-art/stairs/BRIEF.md and src/home/art/stairs/index.js.
//
// up:   two oak stiles leaning from z ~ +12 at the floor to z ~ -12 at y = 96 (about 76 deg), round oak rungs every
//       8 voxels with iron brackets, a stone foot sill, iron hooks over the top, a small hanging lantern (glow).
// down: a timber trapdoor frame round a dark hatch, the ladder receding into the dark, the stile tops and hooks standing
//       up on the -Z edge, the trapdoor leaf open against the -X rail, a short rail on -X / +X / -Z (open on +Z).
import { sculpt } from '../lib/furniture-b.js';
import { VOXEL } from '../../../voxel/contract.js';

const C = {
  darkWood: '#543326', wood: '#754833', oak: '#c6874e', oakLt: '#dfa468',
  stoneDark: '#5d5360', stoneMid: '#847882', stoneLt: '#a79ba2',
  brass: '#f2c14e', brassLt: '#ffe082',
  iron: '#3d4768', ironDk: '#2c3350', ironLt: '#5a6690',
  // the stairwell uses the engine's dark ramp keys: a '#hex' voxel's top face is lifted to about +105 per channel by
  // hexRamp(), so '#241c2e' would render mid grey from the high camera; 'dark' (top #3a3248) and 'void' stay dark
  well: 'dark', wellRim: 'void', deep: 'inkhair', fade: 'leather',
  hot: '#ffec8f', core: '#ffbb55',
};

const TOP = 96;           // one storey
const LEAN = 0.25;        // stile run per voxel of rise (24 over 96: about 76 deg from the floor)
const STILE_X = [9, 12];  // |x| of each stile (3 voxels thick); clear width between stiles 18
const STILE_D = 4;        // stile depth along z
const RUNGS = [8, 16, 24, 32, 40, 48, 56, 64, 72, 80, 88];
export const ladderZ = (y) => 12 - LEAN * y;   // stile centre line (continuous z) at height y

// player climb line: one point per rung, straight from the first rung to the hatch, then the step off towards +Z
function climbPath() {
  const pts = [];
  for (let y = 8; y <= TOP; y += 8) pts.push([0, y, +(12 - (24 * (y - 8)) / 88).toFixed(2)]);
  pts.push([0, TOP, 12]);
  return pts;
}

function buildUp() {
  const s = sculpt(-16, 0, -16, 16, TOP, 16);

  // stone foot sill under the stile feet (two-tone, light top edge)
  s.box(-14, 0, 8, 14, 3, 16, C.stoneMid);
  s.box(-14, 0, 8, 14, 1, 16, C.stoneDark);
  s.box(-13, 2, 9, 13, 3, 15, C.stoneLt);

  // the two stiles: sheared 3 x 4 oak beams, light on the climbing face, dark at the back
  for (const sx of [-1, 1]) {
    const [a, b] = sx > 0 ? [STILE_X[0], STILE_X[1]] : [-STILE_X[1], -STILE_X[0]];
    s.fill(C.oak, (x, y, z) => x >= a && x < b && y >= 3 && y < 93 && Math.abs(z - ladderZ(y)) <= STILE_D / 2);
    s.paint(C.oakLt, (x, y, z) => x >= a && x < b && y >= 3 && z - ladderZ(y) > STILE_D / 2 - 1);
    s.paint(C.wood, (x, y, z) => x >= a && x < b && y >= 3 && z - ladderZ(y) < -STILE_D / 2 + 1);
    // iron shoes on the sill and iron bands at the head
    s.fill(C.ironDk, (x, y, z) => x >= a - 0.5 && x < b + 0.5 && y >= 3 && y < 6 && Math.abs(z - ladderZ(y)) <= STILE_D / 2 + 0.5);
    s.fill(C.iron, (x, y, z) => x >= a - 0.5 && x < b + 0.5 && y >= 84 && y < 86 && Math.abs(z - ladderZ(y)) <= STILE_D / 2 + 0.5);
    // the stile head: rounded oak cap, then an iron hook over the top and down the -Z side
    const zt = Math.floor(ladderZ(92));
    s.box(a, 93, zt - 1, b, 94, zt + 2, C.oakLt);
    s.box(a, 91, zt - 4, b, 94, zt - 2, C.iron);          // strap along the head
    s.box(a, 94, zt - 4, b, 96, zt + 1, C.iron);           // over the top
    s.box(a, 94, zt - 4, b, 95, zt + 1, C.ironLt);
    s.box(a, 88, -16, b, 96, zt - 3, C.ironDk);            // hook tip, down the far side
    s.box(a, 95, -16, b, 96, zt - 3, C.ironLt);
  }

  // round rungs (plus-shaped section, light top) with iron brackets and through-bolts
  for (const Y of RUNGS) {
    const cz = Math.floor(ladderZ(Y + 0.5)), cy = Y;
    s.box(-9, cy - 1, cz, 9, cy + 2, cz + 1, C.oak);
    s.box(-9, cy, cz - 1, 9, cy + 1, cz + 2, C.wood);
    s.box(-9, cy + 1, cz, 9, cy + 2, cz + 1, C.oakLt);
    s.box(-9, cy, cz, 9, cy + 1, cz + 1, C.oak);
    for (const bx of [-9, 8]) s.box(bx, cy - 1, cz - 1, bx + 1, cy + 2, cz + 2, C.iron);
    for (const bx of [-13, 12]) s.dot(bx, cy, cz, C.ironLt);
  }

  // small iron lantern hanging off the +X stile (peg, cap, glass frame); the flame is in glow
  const lz = Math.floor(ladderZ(62));
  s.box(12, 64, lz, 14, 65, lz + 1, C.iron);              // peg out of the stile
  s.box(14, 62, lz, 15, 65, lz + 1, C.ironDk);            // hanger
  s.box(13, 60, lz - 1, 16, 62, lz + 2, C.iron);          // cap
  s.box(14, 62, lz, 15, 63, lz + 1, C.ironLt);
  s.box(13, 54, lz - 1, 16, 55, lz + 2, C.ironDk);        // base
  for (const [px, pz] of [[13, lz - 1], [15, lz - 1], [13, lz + 1], [15, lz + 1]]) s.box(px, 55, pz, px + 1, 60, pz + 1, C.ironDk);

  // glass panes between the corner posts (a plus-shaped glowing core, hot centre)
  const glow = sculpt(13, 55, lz - 1, 16, 60, lz + 2);
  glow.box(14, 55, lz - 1, 15, 60, lz + 2, C.core);
  glow.box(13, 55, lz, 16, 60, lz + 1, C.core);
  glow.box(14, 56, lz, 15, 59, lz + 1, C.hot);
  return { body: s, glow };
}

function buildDown() {
  const H = 28, s = sculpt(-16, 0, -16, 16, H, 16);
  const O = 12; // hatch opening |x|, |z| < 12

  // timber trapdoor frame (curb) round the hatch: 4 wide, 5 high, light top, darker inner lip
  const ring = (c, y0, y1, outer, inner) => {
    s.box(-outer, y0, -outer, outer, y1, -inner, c);
    s.box(-outer, y0, inner, outer, y1, outer, c);
    s.box(-outer, y0, -inner, -inner, y1, inner, c);
    s.box(inner, y0, -inner, outer, y1, inner, c);
  };
  ring(C.wood, 0, 4, 16, O);
  ring(C.darkWood, 0, 4, O + 1, O);
  ring(C.oak, 4, 5, 16, O);
  ring(C.oakLt, 4, 5, 15, O + 1);

  // dark well inside the frame with a slightly lighter rim (y 0..2, top face at y = 3)
  s.box(-O, 0, -O, O, 3, O, C.wellRim);
  s.box(-O + 1, 0, -O + 1, O - 1, 3, O - 1, C.well);

  // the ladder going down, drawn as darkening stiles and rungs one voxel over the well (y = 3); the rung 48 below
  // the floor lands on the centre (0, 3, 0)
  const shade = (d) => (d < 14 ? C.fade : d < 30 ? C.deep : C.wellRim);
  for (let d = 4; d <= 60; d++) {
    const z = Math.floor(-12 + LEAN * d);
    for (const [x0, x1] of [[-12, -9], [9, 12]]) s.box(x0, 3, z, x1, 4, z + 1, shade(d));
  }
  for (const d of [8, 16, 24, 32, 40, 48, 56]) {
    const z = Math.floor(-12 + LEAN * d);
    s.box(-9, 3, z, 9, 4, z + 1, shade(d));
  }

  // the stile tops rising out of the hatch on the -Z edge as grab handles, iron hooks over the curb
  for (const [a, b] of [[-12, -9], [9, 12]]) {
    s.box(a, 0, -14, b, 18, -10, C.oak);
    s.box(a, 0, -11, b, 18, -10, C.oakLt);
    s.box(a, 0, -14, b, 18, -13, C.wood);
    s.box(a, 18, -13, b, 19, -11, C.oakLt);              // rounded head
    s.box(a, 14, -14, b, 15, -10, C.iron);               // iron band
    s.box(a, 3, -16, b, 7, -14, C.iron);                 // hook over the curb
    s.box(a, 6, -16, b, 7, -14, C.ironLt);
    s.box(a, 1, -16, b, 6, -15, C.ironDk);               // hook tip down the outside
  }

  // short safety rail on -X, +X and -Z, behind the ladder head (open on +Z, where you step off and on)
  const RH = 22;
  const posts = [[-16, -16], [13, -16], [-16, 13], [13, 13]];
  for (const [px, pz] of posts) {
    s.box(px, 0, pz, px + 3, RH + 2, pz + 3, C.darkWood);
    s.box(px, RH + 1, pz, px + 3, RH + 3, pz + 3, C.brass);
    s.box(px + 1, RH + 3, pz + 1, px + 2, RH + 4, pz + 2, C.brassLt);
  }
  s.box(-14, RH - 1, -16, 14, RH + 1, -13, C.oakLt);     // -Z, above the stile heads
  s.box(13, RH - 1, -14, 16, RH + 1, 14, C.oakLt);       // +X
  s.box(-16, RH - 1, -14, -13, RH + 1, 14, C.oakLt);     // -X
  for (let i = -9; i <= 7; i += 8) {
    s.box(i, 5, -15, i + 2, RH - 1, -14, C.wood);        // -Z spindles (clear of the hooks at |x| 9..12)
    s.box(14, 5, i, 15, RH - 1, i + 2, C.wood);          // +X spindles
  }

  // the trapdoor leaf, hinged on the -X edge and swung up against the -X rail: planks, iron straps, a ring pull
  const L0 = -14, L1 = -12, Z0 = -11, Z1 = 12, Y0 = 4, Y1 = 27;
  s.box(L0, Y0, Z0, L1, Y1, Z1, C.oak);
  for (let z = Z0 + 5; z < Z1; z += 6) s.box(L1 - 1, Y0, z, L1, Y1, z + 1, C.wood); // plank seams
  s.box(L0, Y1 - 1, Z0, L1, Y1, Z1, C.oakLt);           // light top edge
  for (const y of [8, 21]) {
    s.box(L1 - 1, y, Z0, L1, y + 2, Z1 - 4, C.iron);      // strap hinges along the leaf
    s.box(L1 - 1, y, Z0, L1, y + 2, Z0 + 2, C.ironDk);
  }
  s.box(L1 - 1, 5, Z0 - 1, L1, 7, Z0 + 1, C.ironDk);     // hinge knuckle at the frame
  s.box(L1, 13, 1, L1 + 1, 17, 2, C.ironLt);             // ring pull
  s.box(L1, 13, 0, L1 + 1, 14, 3, C.ironLt);
  s.box(L1, 16, 0, L1 + 1, 17, 3, C.ironLt);
  return { body: s };
}

export function build({ up = true } = {}) {
  const v = up ? buildUp() : buildDown();
  return { ...v, footprint: [1, 1], scale: VOXEL, entry: '+z', exit: '+z', path: climbPath() };
}

export default { id: 'ladder', build };
