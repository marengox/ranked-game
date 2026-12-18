// Chess table (floor 1x1, two seats): a square walnut top with an inlaid maple/walnut 8x8 board (3-voxel squares) in a
// brass fillet, on a turned oak pedestal with four splayed feet. Set for a game a few moves in (ivory to the front, +z).
// OWNER: hall art (tables). Parts: table (static furniture, the board is inlaid in it), pieces (the 32 men, loose: the
// runtime hides them while a live game draws the real state). anchors: plain data in centred voxels (+z = the front).
import { sculpt, assemble } from '../../home/art/lib/furniture-b.js';

const C = 16;   // footprint centre (piece voxels)
const TOP = 23; // the board surface
const SQ = 3, B0 = C - 4 * SQ; // square size, the board's first square (x and z)

const shade = (h, k) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(h.slice(i, i + 2), 16) * k).toString(16).padStart(2, '0')).join('');
const flat = (h) => [h, shade(h, 0.86), shade(h, 0.74), shade(h, 0.56), shade(h, 0.2)];
const COL = {
  light: '#f0c88e', dark: '#5a2e31', fillet: '#c77621', top: '#7a3e35', edge: '#582e31', plum: '#442637',
  oak: '#a35434', cider: '#c2743b', biscuit: '#e69a51',
  ivory: '#fff1c7', ivoryDk: '#e6c99a', ebony: '#3d4768', ebonyDk: '#2a3150', gold: '#ffb739',
};
const M = Object.fromEntries(Object.keys(COL).map((k) => [k, 'chess:' + k]));
const ramps = Object.fromEntries(Object.entries(COL).map(([k, h]) => ['chess:' + k, flat(h)]));

const SEATS = [{ at: [0, 17, 27], facing: Math.PI }, { at: [0, 17, -27], facing: 0 }];
export const anchors = Object.freeze({ top: TOP, play: { center: [0, TOP, 0], size: [8 * SQ, 8 * SQ] }, seats: SEATS });

// the men: [file 0..7 (x), rank 0..7 (z: 0 = back, the ebony side), kind, side]; a few moves into an open game
const BACK = ['R', 'N', 'B', 'Q', 'K', 'B', 'N', 'R'];
const MEN = [];
for (let f = 0; f < 8; f++) { MEN.push([f, 0, BACK[f], 'e'], [f, 7, BACK[f], 'i'], [f, 1, 'P', 'e'], [f, 6, 'P', 'i']); }
const move = (f, r, f2, r2) => { const m = MEN.find((x) => x[0] === f && x[1] === r); m[0] = f2; m[1] = r2; };
move(4, 6, 4, 4); move(4, 1, 4, 3); move(6, 7, 5, 5); move(1, 0, 2, 2); move(5, 7, 2, 4); // e4 e5 Nf3 Nc6 Bc4

function build() {
  const s = sculpt(0, 0, 0, 32, 26, 32);
  // four splayed feet, a stepped collar, the turned column (knops and a waist), the top's bearer
  s.box(C - 2, 0, 3, C + 2, 2, 29, M.plum); s.box(3, 0, C - 2, 29, 2, C + 2, M.plum);
  s.box(C - 2, 2, 6, C + 2, 3, 26, M.oak); s.box(6, 2, C - 2, 26, 3, C + 2, M.oak);
  for (const [y0, y1, r, m] of [[2, 5, 4, M.oak], [5, 7, 3, M.cider], [7, 9, 2, M.cider], [9, 11, 3, M.oak], [11, 15, 2, M.cider], [15, 17, 3, M.oak], [17, 18, 2, M.cider]]) {
    s.box(C - r, y0, C - r, C + r, y1, C + r, m);
    if (r >= 3) for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) s.box(dx < 0 ? C - r : C + r - 1, y0, dz < 0 ? C - r : C + r - 1, dx < 0 ? C - r + 1 : C + r, y1, dz < 0 ? C - r + 1 : C + r, 0); // turned: corners off
  }
  s.box(C - 6, 18, C - 6, C + 6, 20, C + 6, M.plum);
  // the top: an edge band, a brass fillet, the board
  s.box(1, 20, 1, 31, TOP, 31, M.edge);
  s.box(2, TOP - 1, 2, 30, TOP, 30, M.top);
  s.box(B0 - 1, TOP - 1, B0 - 1, B0 + 8 * SQ + 1, TOP, B0 + 8 * SQ + 1, M.fillet);
  for (let f = 0; f < 8; f++) for (let r = 0; r < 8; r++) s.box(B0 + f * SQ, TOP - 1, B0 + r * SQ, B0 + f * SQ + SQ, TOP, B0 + r * SQ + SQ, (f + r) % 2 ? M.dark : M.light);

  // the men: 2x2 columns, the kind told by height and the head (a crenel, a muzzle, a tip, a gold crown, a cross). A
  // 2-voxel man sits in a 3-voxel square, so the part is shifted half a voxel to stand in the middle of its square.
  const p = sculpt(0, TOP, 0, 32, TOP + 8, 32);
  for (const [f, r, kind, side] of MEN) {
    const x = B0 + f * SQ, z = B0 + r * SQ, m = side === 'i' ? M.ivory : M.ebony, dk = side === 'i' ? M.ivoryDk : M.ebonyDk, y = TOP;
    const h = { P: 2, R: 4, N: 3, B: 4, Q: 5, K: 5 }[kind];
    p.box(x, y, z, x + 2, y + 1, z + 2, dk); p.box(x, y + 1, z, x + 2, y + h, z + 2, m);
    if (kind === 'R') { p.box(x, y + 3, z, x + 1, y + 4, z + 1, 0); p.box(x + 1, y + 3, z + 1, x + 2, y + 4, z + 2, 0); }
    if (kind === 'N') { const zz = side === 'i' ? z - 1 : z + 2; p.box(x, y + 2, zz, x + 2, y + 3, zz + 1, m); p.box(x, y + 3, z, x + 2, y + 4, z + 2, m); p.box(side === 'i' ? x : x + 1, y + 3, side === 'i' ? z + 1 : z, side === 'i' ? x + 1 : x + 2, y + 4, side === 'i' ? z + 2 : z + 1, 0); }
    if (kind === 'B') p.box(x, y + 4, z, x + 1, y + 5, z + 1, m);
    if (kind === 'Q') p.box(x, y + 5, z, x + 2, y + 6, z + 2, M.gold);
    if (kind === 'K') { p.box(x, y + 5, z, x + 1, y + 7, z + 1, m); }
    if (kind === 'P') p.box(x, y + 2, z, x + 1, y + 3, z + 1, m);
  }
  const model = assemble([C, C], { table: { s }, pieces: { s: p, parent: 'table', pivot: [C, TOP, C] } }, { ramps });
  model.parts.pieces.at = [0.5, TOP, 0.5];
  return model;
}
export default { id: 'chess-table', build, anchors };
