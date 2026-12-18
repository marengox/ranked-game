// Checkers table (floor 1x1, two seats): a rustic oak plank top on two trestle ends with a pegged stretcher, a painted
// red/cream draughts board laid on it. A game in progress: slate and chalk draughts on the red squares, two crowned
// (stacked) kings and the taken men stacked on the planks beside the board. OWNER: hall art (tables).
// Parts: table (static furniture with the board), pieces (the draughts on the board) and taken (the captured stacks):
// loose game pieces the runtime hides while a live game draws the real state. anchors: plain data in centred voxels (+z = the front).
import { sculpt, assemble } from '../../home/art/lib/furniture-b.js';

const C = 16;   // footprint centre (piece voxels)
const TOP = 23; // the board surface (the plank top is one voxel lower)
const SQ = 3, B0 = C - 4 * SQ;

const shade = (h, k) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(h.slice(i, i + 2), 16) * k).toString(16).padStart(2, '0')).join('');
const flat = (h) => [h, shade(h, 0.86), shade(h, 0.74), shade(h, 0.56), shade(h, 0.2)];
const COL = {
  plankA: '#b0603a', plankB: '#a35434', plankC: '#bb6c40', seam: '#582e31', frame: '#7a3e2e', plum: '#442637', peg: '#e69a51',
  red: '#c64434', cream: '#f4d3a4', rim: '#862d33',
  chalk: '#fff1c7', chalkDk: '#e0c89c', slate: '#3d4768', slateDk: '#2a3150', gold: '#ffb739',
};
const M = Object.fromEntries(Object.keys(COL).map((k) => [k, 'checkers:' + k]));
const ramps = Object.fromEntries(Object.entries(COL).map(([k, h]) => ['checkers:' + k, flat(h)]));

const SEATS = [{ at: [0, 17, 27], facing: Math.PI }, { at: [0, 17, -27], facing: 0 }];
export const anchors = Object.freeze({ top: TOP, play: { center: [0, TOP, 0], size: [8 * SQ, 8 * SQ] }, seats: SEATS });

// [file, rank, side ('c' chalk = the front / +z player, 's' slate), height (2 = a crowned king)] on red squares
const MEN = [
  [1, 0, 's', 1], [3, 0, 's', 1], [7, 0, 's', 1], [0, 1, 's', 1], [2, 1, 's', 1], [6, 1, 's', 1], [3, 2, 's', 1], [5, 2, 's', 1], [4, 3, 's', 1],
  [1, 4, 'c', 1], [6, 3, 'c', 2], [0, 5, 'c', 1], [2, 5, 'c', 1], [4, 5, 'c', 1], [7, 6, 'c', 1], [1, 6, 'c', 1], [3, 6, 'c', 1], [5, 6, 'c', 1],
  [0, 7, 'c', 1], [2, 7, 'c', 1], [6, 7, 'c', 1], [7, 4, 's', 2],
];

function build() {
  const s = sculpt(0, 0, 0, 32, 26, 32);
  // trestle ends: a foot, a post, a cap rail under the top; a stretcher through both posts with pegs
  for (const x0 of [4, 25]) {
    s.box(x0 - 1, 0, 3, x0 + 4, 3, 29, M.frame); s.box(x0 - 1, 0, 6, x0 + 4, 1, 26, 0);    // foot, cut away in the middle
    s.box(x0, 3, 12, x0 + 3, 19, 20, M.plankB);
    s.box(x0, 18, 4, x0 + 3, 21, 28, M.frame);
  }
  s.box(7, 8, 14, 25, 12, 18, M.plum);
  for (const x of [2, 29]) s.box(x, 8, 15, x + 1, 13, 17, M.peg);                              // wedges through the posts
  // the plank top: five planks along x with dark seams between
  const planks = [[1, 7, M.plankA], [7, 13, M.plankB], [13, 19, M.plankC], [19, 25, M.plankA], [25, 31, M.plankB]];
  for (const [z0, z1, m] of planks) s.box(1, 21, z0, 31, TOP - 1, z1, m);
  for (const z of [7, 13, 19, 25]) s.box(1, TOP - 2, z, 31, TOP - 1, z + 1, M.seam);
  // the painted board, one voxel proud of the planks
  s.box(B0 - 1, TOP - 1, B0 - 1, B0 + 8 * SQ + 1, TOP, B0 + 8 * SQ + 1, M.rim);
  for (let f = 0; f < 8; f++) for (let r = 0; r < 8; r++) s.box(B0 + f * SQ, TOP - 1, B0 + r * SQ, B0 + f * SQ + SQ, TOP, B0 + r * SQ + SQ, (f + r) % 2 ? M.red : M.cream);

  // the draughts: 2x2 men two voxels thick (a darker lower ring); kings are two men stacked with a gold boss; taken men
  // stacked on the plank margin. A 2-voxel man sits in a 3-voxel square, so the part is shifted half a voxel to centre it.
  const p = sculpt(0, TOP - 1, 0, 32, TOP + 6, 32);
  const man = (x, y, z, side) => {
    const [lo, hi] = side === 'c' ? [M.chalkDk, M.chalk] : [M.slateDk, M.slate];
    p.box(x, y, z, x + 2, y + 1, z + 2, lo); p.box(x, y + 1, z, x + 2, y + 2, z + 2, hi);
  };
  for (const [f, r, side, h] of MEN) {
    const x = B0 + f * SQ, z = B0 + r * SQ;
    for (let i = 0; i < h; i++) man(x, TOP + 2 * i, z, side);
    if (h === 2) p.box(x, TOP + 4, z, x + 1, TOP + 5, z + 1, M.gold);
  }
  // the taken men: their own part (whole voxels, on the 2-voxel plank margins either side of the board)
  const t = sculpt(0, TOP - 1, 0, 32, TOP + 6, 32);
  const stackOf = (x, z, n, side) => { for (let i = 0; i < n; i++) { const y = TOP - 1 + 2 * i, [lo, hi] = side === 'c' ? [M.chalkDk, M.chalk] : [M.slateDk, M.slate]; t.box(x, y, z, x + 2, y + 1, z + 2, lo); t.box(x, y + 1, z, x + 2, y + 2, z + 2, hi); } };
  stackOf(1, 24, 3, 's'); stackOf(1, 20, 1, 's'); stackOf(29, 5, 2, 'c');
  const model = assemble([C, C], { table: { s }, pieces: { s: p, parent: 'table', pivot: [C, TOP, C] }, taken: { s: t, parent: 'table', pivot: [C, TOP, C] } }, { ramps });
  model.parts.pieces.at = [0.5, TOP, 0.5];
  return model;
}

export default { id: 'checkers-table', build, anchors };
