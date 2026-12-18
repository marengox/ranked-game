// Dice table (floor 2x2, six seats): a round oak tavern table on four turned legs, with a raised walnut rolling tray in
// the middle lined with red felt. A round of liar's dice: a tall tapered leather cup at every seat (most turned down over
// their hands, one lifted to show its dice, one tipped over), loose ivory dice in the tray, two tankards on the board. OWNER: hall art (tables).
// Parts: table (static furniture with the tray and the tankards), cups and dice (loose game pieces: the runtime hides
// them while a live game draws the real state). anchors: plain data in centred voxels (+z = the front).
import { sculpt, assemble } from '../../home/art/lib/furniture-b.js';

const C = 32;   // footprint centre (piece voxels)
const TOP = 22; // the table top and the felt in the tray

const shade = (h, k) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(h.slice(i, i + 2), 16) * k).toString(16).padStart(2, '0')).join('');
const flat = (h) => [h, shade(h, 0.86), shade(h, 0.74), shade(h, 0.56), shade(h, 0.2)];
const COL = {
  top: '#c98048', edge: '#7a3e2e', plum: '#442637', leg: '#a35434', legLt: '#c2743b',
  rim: '#582e31', rimTop: '#7a3e35', felt: '#b83c38', brass: '#c77621',
  saddle: '#a35434', tan: '#c2743b', band: '#582e31', well: '#442637',
  ivory: '#fff1c7', pip: '#2a2a44',
  pewter: '#8490a0', pewterLt: '#a8b2c0', ale: '#e99b34', foam: '#fff1c7',
};
const M = Object.fromEntries(Object.keys(COL).map((k) => [k, 'dice:' + k]));
const ramps = Object.fromEntries(Object.entries(COL).map(([k, h]) => ['dice:' + k, flat(h)]));

// a round-ish disc: an octagon (radius r, corners cut by 0.6 r) whose diagonals step two voxels at a time
const disc = (r) => (x, z) => {
  const dx = Math.abs(x - C), dz = Math.abs(z - C);
  return dx <= r && dz <= r && 2 * Math.floor(dx / 2) + 2 * Math.floor(dz / 2) <= 1.42 * r;
};
// an octagon with straight sides of half size r and corners cut by `cut` (diagonals in 2-voxel steps)
const oct = (r, cut) => (x, z) => {
  const dx = Math.abs(x - C), dz = Math.abs(z - C);
  return dx <= r && dz <= r && 2 * Math.floor(dx / 2) + 2 * Math.floor(dz / 2) <= 2 * r - cut;
};

const SEATS = [
  { at: [-15, 17, 40], facing: Math.PI }, { at: [15, 17, 40], facing: Math.PI },
  { at: [42, 17, 0], facing: -Math.PI / 2 },
  { at: [15, 17, -40], facing: 0 }, { at: [-15, 17, -40], facing: 0 },
  { at: [-42, 17, 0], facing: Math.PI / 2 },
];
const TRAY = 16; // inner radius of the tray (felt)
export const anchors = Object.freeze({ top: TOP, play: { center: [0, TOP, 0], size: [2 * TRAY, 2 * TRAY] }, seats: SEATS });

function build() {
  const s = sculpt(0, 0, 0, 64, 30, 64);
  // four turned legs on the diagonals, an apron, a cross stretcher
  for (const [lx, lz] of [[C - 17, C - 17], [C + 13, C - 17], [C - 17, C + 13], [C + 13, C + 13]]) {
    s.box(lx, 0, lz, lx + 4, 3, lz + 4, M.edge);
    s.box(lx + 1, 3, lz + 1, lx + 3, 16, lz + 3, M.leg);
    s.box(lx, 7, lz, lx + 4, 9, lz + 4, M.legLt);
    s.box(lx, 12, lz, lx + 4, 13, lz + 4, M.legLt);
  }
  s.box(C - 15, 5, C - 1, C + 15, 7, C + 1, M.plum); s.box(C - 1, 5, C - 15, C + 1, 7, C + 15, M.plum);
  // a square apron between the legs (straight runs keep the underside cheap), the top in one piece
  for (const d of [-17, 15]) { s.box(C - 13, 16, C + d, C + 13, 19, C + d + 2, M.plum); s.box(C + d, 16, C - 13, C + d + 2, 19, C + 13, M.plum); }
  s.fill(M.top, (x, y, z) => y >= 19 && y < TOP && disc(30)(x, z));
  // the rolling tray: a walnut octagon rim, three voxels proud, a brass stud set in the middle of each side, red felt inside
  const rimOut = oct(TRAY + 3, 10), rimIn = oct(TRAY, 8);
  s.fill(M.rim, (x, y, z) => y >= TOP && y < TOP + 3 && rimOut(x, z) && !rimIn(x, z));
  s.fill(M.felt, (x, y, z) => y >= TOP - 1 && y < TOP && rimIn(x, z));
  for (const [x, z] of [[C + 17, C], [C - 18, C], [C, C + 17], [C, C - 18]]) s.box(x, TOP + 2, z - 1, x + 1, TOP + 3, z + 1, M.brass);
  // two pewter tankards between the seats (staves, two hoops, a handle, a head of ale)
  const tankard = (x, z, hand) => {
    s.box(x, TOP, z, x + 5, TOP + 7, z + 5, M.pewter);
    s.box(x, TOP + 1, z, x + 5, TOP + 2, z + 5, M.pewterLt); s.box(x, TOP + 5, z, x + 5, TOP + 6, z + 5, M.pewterLt);
    s.box(x + 1, TOP + 6, z + 1, x + 4, TOP + 7, z + 4, M.foam);
    const hx = hand > 0 ? x + 5 : x - 1;
    s.box(hx, TOP + 1, z + 2, hx + 1, TOP + 6, z + 3, M.pewter);
    s.box(hand > 0 ? x + 5 : x - 1, TOP + 5, z + 2, hand > 0 ? x + 6 : x, TOP + 6, z + 3, M.pewterLt);
  };
  tankard(C + 20, C + 13, 1); tankard(C - 25, C - 18, -1);

  // cups: one tall leather cup per seat, on the board just outside the tray rim in front of the seat. Most stand turned
  // down over their hand (the brass-bound mouth on the board, tapering to the base); seat 1 has lifted its cup (standing
  // mouth up beside its three dice), seat 2 has tipped its cup over and the dice have spilled out towards the front.
  const cups = sculpt(0, TOP, 0, 64, TOP + 10, 64);
  const dice = sculpt(0, TOP - 1, 0, 64, TOP + 6, 64);
  const die = (x, y, z, pips) => {
    dice.box(x, y, z, x + 3, y + 3, z + 3, M.ivory);
    const P = { 1: [[1, 1]], 2: [[0, 0], [2, 2]], 3: [[0, 0], [1, 1], [2, 2]], 4: [[0, 0], [2, 0], [0, 2], [2, 2]], 5: [[0, 0], [2, 0], [1, 1], [0, 2], [2, 2]], 6: [[0, 0], [2, 0], [0, 1], [2, 1], [0, 2], [2, 2]] }[pips];
    for (const [a, b] of P) dice.box(x + a, y + 2, z + b, x + a + 1, y + 3, z + b + 1, M.pip);
    dice.box(x + 1, y + 1, z + 3 - 1, x + 2, y + 2, z + 3, M.pip); // a pip on the front face too
  };
  // the cup's profile from the mouth (h = 0) to the base (h = 8): [half width, colour]; 7 wide at the mouth (corners
  // cut), 5 at the base
  const PROFILE = [[3, M.brass], [3, M.saddle], [3, M.saddle], [3, M.band], [2, M.tan], [2, M.tan], [2, M.tan], [2, M.tan], [2, M.tan]];
  const cupAt = (place) => PROFILE.forEach(([hw, m], h) => {
    for (let u = -hw; u <= hw; u++) for (let w = -hw; w <= hw; w++) if (hw < 3 || Math.abs(u) < hw || Math.abs(w) < hw) place(h, u, w, hw, m);
  });
  SEATS.forEach(({ at }, k) => {
    const len = Math.hypot(at[0], at[2]), cx = Math.round(C + at[0] / len * 25), cz = Math.round(C + at[2] / len * 25);
    if (k === 1) {
      // lifted: mouth up (hollow, a dark well inside), its hand of three dice beside it
      cupAt((h, u, w, hw, m) => { const inside = Math.abs(u) < hw && Math.abs(w) < hw && h < 6; cups.dot(cx + u, TOP + 8 - h, cz + w, inside ? (h === 5 ? M.well : 0) : m); });
      die(cx - 15, TOP, cz - 1, 5); die(cx - 11, TOP, cz, 3); die(cx - 7, TOP, cz - 1, 6);
      return;
    }
    if (k === 2) {
      // tipped: lying on its side along z, the mouth to the front (+z), the dice spilled out of it
      const zm = C + 3;
      cupAt((h, u, w, hw, m) => { const inside = Math.abs(u) < hw && Math.abs(w) < hw && h < 5; cups.dot(cx + u, TOP + hw + w, zm - h, inside ? (h === 4 ? M.well : 0) : m); });
      die(cx - 3, TOP, zm + 2, 2); die(cx + 1, TOP, zm + 4, 4);
      return;
    }
    cupAt((h, u, w, hw, m) => cups.dot(cx + u, TOP + h, cz + w, m));                  // turned down over the hand
  });
  // a roll in the tray (dice sit on the felt, top surface TOP)
  die(C - 6, TOP, C - 3, 4); die(C + 2, TOP, C - 6, 2); die(C - 1, TOP, C + 3, 6); die(C + 6, TOP, C + 1, 1);
  return assemble([C, C], {
    table: { s },
    cups: { s: cups, parent: 'table', pivot: [C, TOP, C] },
    dice: { s: dice, parent: 'table', pivot: [C, TOP, C] },
  }, { ramps });
}

export default { id: 'dice-table', build, anchors };
