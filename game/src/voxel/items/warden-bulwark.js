// Warden's Bulwark (offHand, epic): the Warden's trophy, voxel version. A tower shield of grey-green stone plate with a bronze
// rim and a gold boss (the boss's own shield and palette), bound in living vines with leaves and a few flowers. The front shows
// two vines crossing under the boss; the back shows what the fist closes on: planks, a strap and a grip, with a vine coiled
// round the edge. Held at the left fist, turned outward so it stands beside the body and leaves the chest and the face clear.
// Same ramps as src/assets/items/warden-bulwark.js (plus a lighter plate for the raised field).
const RAMPS = {
  rim: ['#ffd69a', '#d89a4a', '#a8682a', '#6e4018', '#241006'],       // bronze, as on the boss's own shield
  plate: ['#eef2e0', '#b8c2aa', '#8e9a82', '#5e6a58', '#1c2418'],     // the Warden's grey-green stone armour
  plate2: ['#f6f8ee', '#cdd6c0', '#a2ae96', '#6e7a68', '#1c2418'],    // the raised field, a little lighter
  vine: ['#b8f08a', '#58b84a', '#3f9440', '#2a6a30', '#0a2010'],
  leaf: ['#d4ff9e', '#62c25a', '#43a24a', '#2c7a38', '#10301a'],
  boss: ['#fff6b8', '#f2c94c', '#d09c2a', '#9a6a14', '#2e1d06'],     // gold
  wood: ['#d9aa6a', '#b07c44', '#8c5c30', '#6a4220', '#2e1a0c'],
  strap: ['#a8784c', '#7a5030', '#5e3c22', '#3e2614', '#1a0e06'],
};
const FLOWER = { pink: ['#ffc4dc', '#ffd34d'], white: ['#ffffff', '#ffd34d'], orange: ['#ffa05a', '#ffe27a'] };

// The grid: 15 wide (centre cell 7), 34 tall, 8 deep. z: 0 straps and vines on the back, 1 planks, 2..4 plate, 5 the rim, vines and
// leaves, 5..6 the boss. The silhouette is a tower shield: flat top, straight sides, a stepped point.
const W = 15, H = 34, D = 8, CX = 7.5;
const STEPS = [[10, 34, 7.5], [6, 10, 5.5], [3, 6, 3.5], [0, 3, 1.5]]; // [from row, to row, half width]
const halfAt = (y) => { for (const [a, b, h] of STEPS) if (y >= a && y < b) return h; return -1; };
const inside = (x, y) => y >= 0 && y < H && Math.abs(x + 0.5 - CX) < halfAt(y);
const isRim = (x, y) => inside(x, y) && !(inside(x - 1, y) && inside(x + 1, y) && inside(x, y - 1) && inside(x, y + 1));

// vine paths on the front, as [x, y] points joined by lines two cells wide; leaves and flowers beside them
const VINES = [
  [[0, 29], [3, 24], [5, 19], [8, 15], [11, 10], [13, 6]],
  [[14, 30], [11, 24], [10, 19], [7, 15], [4, 10], [2, 6]],
];
const LEAVES = [[3, 25], [11, 14], [3, 12]];
const BLOOMS = [[2, 20, 'pink'], [8, 7, 'orange']];

function line(cells, [x0, y0], [x1, y1]) {
  const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
  for (let i = 0; i <= n; i++) { const x = Math.round(x0 + ((x1 - x0) * i) / n), y = Math.round(y0 + ((y1 - y0) * i) / n); cells.push([x, y], [x + 1, y]); }
}

function build(kit) {
  const g = kit.grid(W, H, D), { fill, paint, Cyl } = kit;
  const col = (test) => (x, y, z) => test(Math.floor(x), Math.floor(y), Math.floor(z));
  // planks (back), plate (field), rim (a bronze edge standing one voxel proud, through the whole thickness)
  fill(g, 'wood', col((x, y, z) => z === 1 && inside(x, y)));
  fill(g, 'plate', col((x, y, z) => z >= 2 && z <= 4 && inside(x, y) && !isRim(x, y)));
  fill(g, 'rim', col((x, y, z) => z >= 1 && z <= 4 && isRim(x, y)));
  // the lighter raised field in the middle of the plate, and a bronze band across it under the boss
  fill(g, 'plate2', col((x, y, z) => z === 4 && x >= 3 && x <= 11 && y >= 5 && y <= 30 && inside(x, y) && !isRim(x, y) && halfAt(y) - 1 > Math.abs(x + 0.5 - CX) + 0.4));
  // the gold boss in a bronze ring: octagons made of boxes (a round shape would cost a stair of quads)
  const oct = (z0, z1, mat, hw) => {
    for (const [a, b] of [[hw, hw - 2], [hw - 1, hw - 1], [hw - 2, hw]]) fill(g, mat, kit.Box(CX - a, 22.5 - b, z0, CX + a, 22.5 + b, z1));
  };
  oct(4, 5, 'rim', 5.5);   // the ring is painted flat on the plate
  oct(5, 6, 'boss', 3.5);  // the boss stands one voxel proud
  fill(g, 'boss', kit.Box(CX - 1.5, 21, 6, CX + 1.5, 24, 7));
  // vines, painted on the face (two cells wide) and over the rim, then leaves and flowers one voxel proud
  const cells = [];
  for (const path of VINES) for (let i = 1; i < path.length; i++) line(cells, path[i - 1], path[i]);
  for (const [x, y] of cells) { const z = kit.frontZ(x, y, g); if (z >= 0 && inside(x, y) && !(Math.abs(x + 0.5 - CX) < 6 && Math.abs(y - 22) < 6)) paint(g, [[x, y, z, 'vine']]); } // the boss sits over the vines
  for (const [x, y] of LEAVES) { const z = kit.frontZ(x, y, g); if (z >= 4) paint(g, [[x, y, z + (isRim(x, y) ? 0 : 1), 'leaf']]); }
  for (const [x, y, kind] of BLOOMS) {
    const [petal, heart] = FLOWER[kind];
    paint(g, [[x, y, 4, heart], [x - 1, y, 4, petal], [x + 1, y, 4, petal], [x, y - 1, 4, petal], [x, y + 1, 4, petal]]); // flat on the plate
  }
  // the back: seams between three planks, two straps and the grip, a vine coiled over the edge
  fill(g, 'strap', col((x, y, z) => z === 1 && inside(x, y) && !isRim(x, y) && (x === 7)));
  fill(g, 'strap', col((x, y, z) => z === 0 && inside(x, y) && y >= 22 && y <= 24));
  fill(g, 'strap', col((x, y, z) => z === 0 && y >= 13 && y <= 15 && x >= 4 && x <= 10));    // the grip, where the fist closes
    return g;
}

export default {
  id: 'warden-bulwark',
  ramps: RAMPS,
  // the grip is the middle of the strap on the back; y = 14 puts the point of the shield on the ground (the fist is 14 up).
  // Turned outward about the fist (ry) so the shield stands beside the body, face looking forward and out.
  held: { model: build, grip: [4.5, 14, 0.5], rotate: [0, 0.8, 0] },
};
