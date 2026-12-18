// Poker table (floor 2x2, six seats): an octagonal oval of green baize in a padded walnut rail with a brass inlay, on two
// oak pedestals. Dealt for a hand in progress: chip stacks at every seat and a pot, two hole cards each, five community
// cards, the deck and the dealer puck. OWNER: hall art (tables).
// Parts: table (static furniture), chips, cards, button (loose game pieces: the runtime hides them while a live game
// draws the real state). anchors: plain data in centred voxels (+z = the front), see the hall art contract.
import { sculpt, assemble } from '../../home/art/lib/furniture-b.js';

const C = 32;   // footprint centre (piece voxels)
const TOP = 23; // the felt surface

// Flat ramps: tops show exactly the drawn colour (a '#hex' voxel's top is lifted a lot, which washes baize and dark
// rails out), sides step down. Named per module so they never collide with another prop's ramps.
const shade = (h, k) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(h.slice(i, i + 2), 16) * k).toString(16).padStart(2, '0')).join('');
const flat = (h) => [h, shade(h, 0.86), shade(h, 0.74), shade(h, 0.56), shade(h, 0.2)];
const COL = {
  felt: '#1f7a4e', feltDk: '#176044', line: '#e99b34',
  rail: '#5a2d33', railTop: '#6e3a3c', plum: '#442637', oak: '#a35434', cider: '#c2743b',
  brass: '#c77621', gold: '#ffb739',
  back: '#b2343a', backHi: '#ed6a46', face: '#fff1c7', pipR: '#c64434', pipK: '#3d4768',
  red: '#c64434', teal: '#16757a', violet: '#60438b', amber: '#e99b34', chalk: '#ffe2bc',
};
const M = Object.fromEntries(Object.keys(COL).map((k) => [k, 'poker:' + k]));
const ramps = Object.fromEntries(Object.entries(COL).map(([k, h]) => ['poker:' + k, flat(h)]));

// an octagonal oval about the centre: half sizes rx, rz, corners cut by `cut`; the diagonal is snapped to 2-voxel steps
// (half the staircase faces of a 1-voxel diagonal)
const oval = (rx, rz, cut) => (x, z) => {
  const dx = Math.abs(x - C), dz = Math.abs(z - C);
  return dx <= rx && dz <= rz && 2 * Math.floor(dx / 2) + 2 * Math.floor(dz / 2) <= rx + rz - cut;
};
const ring = (outer, inner) => (x, z) => outer(x, z) && !inner(x, z);

// Seats: two along each long side, one at each end. at = the sitter's hips (a stool's 13-voxel seat + 4), facing in
// radians about +y (0 = facing +z), always towards the table.
const SEATS = [
  { at: [-15, 17, 40], facing: Math.PI }, { at: [15, 17, 40], facing: Math.PI },
  { at: [42, 17, 0], facing: -Math.PI / 2 },
  { at: [15, 17, -40], facing: 0 }, { at: [-15, 17, -40], facing: 0 },
  { at: [-42, 17, 0], facing: Math.PI / 2 },
];
export const anchors = Object.freeze({ top: TOP, play: { center: [0, TOP, 0], size: [50, 46] }, seats: SEATS });

// Per seat: the felt point in front of the player and the inward axis, so the pieces lay out alike at every seat.
// lay(k, u, v) -> piece [x, z]: u runs along the table edge (negative u towards the middle of a long side), v towards
// the centre.
const SPOT = SEATS.map(({ at }) => {
  const [sx, , sz] = at;
  if (Math.abs(sz) > Math.abs(sx)) { const n = -Math.sign(sz); return { o: [C + sx, C - n * 19], n: [0, n], s: [Math.sign(sx), 0] }; }
  const n = -Math.sign(sx); return { o: [C - n * 22, C + sz], n: [n, 0], s: [0, -n] };
});
const lay = (k, u, v) => { const { o, n, s } = SPOT[k]; return [o[0] + s[0] * u + n[0] * v, o[1] + s[1] * u + n[1] * v]; };
// a w x d rectangle in a seat's frame (u0..u0+w along the edge, v0..v0+d inwards) -> [x0, z0, x1, z1]
const rect = (k, u0, v0, w, d) => {
  const a = lay(k, u0, v0), b = lay(k, u0 + w, v0 + d);
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
};

function build() {
  const s = sculpt(0, 0, 0, 64, 26, 64);
  const outer = oval(31, 29, 14), railIn = oval(25, 23, 12);
  // two oak pedestals on plank feet, a stretcher between them
  for (const px of [C - 14, C + 14]) {
    s.box(px - 3, 0, C - 15, px + 3, 2, C + 15, M.plum);
    s.box(px - 4, 2, C - 4, px + 4, 4, C + 4, M.oak);
    s.box(px - 2, 4, C - 2, px + 2, 16, C + 2, M.cider);
    s.box(px - 3, 8, C - 3, px + 3, 10, C + 3, M.oak);                     // knop
    s.box(px - 4, 14, C - 4, px + 4, 16, C + 4, M.oak);
  }
  s.box(C - 14, 4, C - 2, C + 14, 6, C + 2, M.plum);
  // apron, the padded rail with a brass band and a gold inlay at its inner edge, the baize
  s.fill(M.plum, (x, y, z) => y >= 16 && y < 19 && oval(28, 26, 13)(x, z));
  s.fill(M.rail, (x, y, z) => y >= 19 && y < 25 && ring(outer, railIn)(x, z));
  s.fill(M.brass, (x, y, z) => y >= 21 && y < 22 && ring(outer, oval(29, 27, 14))(x, z));
  s.fill(M.railTop, (x, y, z) => y >= 24 && y < 25 && ring(oval(29, 27, 14), oval(27, 25, 12))(x, z));
  s.fill(M.gold, (x, y, z) => y >= 24 && y < 25 && ring(oval(27, 25, 12), railIn)(x, z));
  s.fill(M.felt, (x, y, z) => y >= 19 && y < TOP && railIn(x, z));
  s.fill(M.line, (x, y, z) => y >= TOP - 1 && y < TOP && ring(oval(18, 16, 8), oval(17, 15, 8))(x, z)); // the betting line

  // chips: banded 3x3 stacks (two colours, a chip of each), three per seat and the pot in the middle
  const chips = sculpt(0, TOP, 0, 64, TOP + 8, 64);
  const stack = (x, z, h, a, b) => { for (let y = 0; y < h; y++) chips.box(x, TOP + y, z, x + 3, TOP + y + 1, z + 3, y % 2 ? b : a); };
  const CH = [M.red, M.teal, M.violet, M.amber, M.chalk];
  SEATS.forEach((_, k) => {
    const hs = [[4, 3, 2], [5, 2, 3], [3, 4, 1], [2, 5, 3], [4, 2, 4], [3, 3, 2]][k];
    [[-11, 1], [-11, 5], [-7, 3]].forEach(([u, v], i) => { const [x0, z0] = rect(k, u, v, 3, 3); stack(x0, z0, hs[i], CH[(k + i * 2) % 5], M.chalk); });
  });
  for (const [dx, dz, h, a] of [[-4, -7, 5, 0], [0, -8, 4, 1], [-1, -4, 3, 3], [3, -5, 2, 2]]) stack(C + dx, C + dz, h, CH[a], a === 4 ? M.red : M.chalk);

  // cards: two hole cards per seat (backs with a light centre), five community cards (faces with a pip), the deck
  const cards = sculpt(0, TOP, 0, 64, TOP + 4, 64);
  SEATS.forEach((_, k) => {
    for (const [u, v] of [[-2, 2], [2, 3]]) {
      const [x0, z0, x1, z1] = rect(k, u, v, 3, 4); cards.box(x0, TOP, z0, x1, TOP + 1, z1, M.back);
      const [a0, b0, a1, b1] = rect(k, u + 1, v + 1, 1, 2); cards.box(a0, TOP, b0, a1, TOP + 1, b1, M.backHi);
    }
  });
  for (let i = 0; i < 5; i++) {
    const x0 = C - 12 + i * 5, z0 = C + 2;
    cards.box(x0, TOP, z0, x0 + 4, TOP + 1, z0 + 5, M.face);
    cards.box(x0 + 1, TOP, z0 + 1, x0 + 3, TOP + 1, z0 + 4, i % 2 ? M.pipK : M.pipR);
  }
  cards.box(C + 14, TOP, C + 2, C + 17, TOP + 3, C + 6, M.face); cards.box(C + 14, TOP + 2, C + 2, C + 17, TOP + 3, C + 6, M.back); // the deck
  // the dealer puck, at seat 1
  const button = sculpt(0, TOP, 0, 64, TOP + 3, 64);
  { const [x0, z0] = rect(1, 0, 9, 3, 3); button.box(x0, TOP, z0, x0 + 3, TOP + 2, z0 + 3, M.chalk); button.box(x0 + 1, TOP + 1, z0 + 1, x0 + 2, TOP + 2, z0 + 2, M.gold); }

  return assemble([C, C], {
    table: { s },
    chips: { s: chips, parent: 'table', pivot: [C, TOP, C] },
    cards: { s: cards, parent: 'table', pivot: [C, TOP, C] },
    button: { s: button, parent: 'table', pivot: [C, TOP, C] },
  }, { ramps });
}

export default { id: 'poker-table', build, anchors };
