// Shared kit for the first half of the home furniture (home-art-furniture-a): palette, a drawing canvas that works in
// footprint coordinates, and the seat anchor. Pure (no DOM, no three.js). Contract: docs/ranked-game-home.md
// "Home art modules". Used by src/home/art/furniture/<id>.js (seating, tables, beds and storage, rugs).
//
// Piece coordinates (what the drawing methods take): voxels, x across the piece (0 .. W, +x = the piece's left, the
// viewer's right when it faces you), y up from the floor, z from the BACK of the footprint (0) to the FRONT (D); a piece
// faces +z. 1 cell = 32 voxels (W = 32 * cells wide, D = 32 * cells deep). The Model's pivot is the footprint centre on the
// floor, so the world sees the contract's "centred on the footprint, standing on y = 0" with no further work.
// Storage and desks sit at the back of their cell (back at z = 1) so rotated against a wall they touch it.
//
// Seat anchor: seat.at is where the sitter's HIPS bone joint goes, in the Model's space (origin = footprint centre on the
// floor, voxels, +z forward), and seat.facing is the sitter's heading in radians about +y (0 = facing +z, the way the
// piece faces). The hips joint is 4 voxels above the seat surface (the pelvis rests on it), see seatAnchor().
import { Grid3, Box, Cyl, Ell, AND, OR, NOT, paint, set, get } from '../../../voxel/engine.js';
export { Box, Cyl, Ell, AND, OR, NOT };

export const CELL = 32;

// Palette. Woods are warm (honey oak for frames and tops, walnut for darker parts, birch for light tops); cloth is a
// small set of accents the whole room shares (plum, teal, mustard = the pixel engine's gold, cream, blue = tunic).
// [highlight, base, mid, shadow, outline], like the pixel engine's RAMPS; each module lists them in its Model.
export const RAMPS_A = Object.freeze({
  oak: ['#e6b878', '#c28a4a', '#9c6830', '#704622', '#2c180a'],
  walnut: ['#b07c54', '#7e5034', '#60391f', '#42250f', '#1a0d06'],
  birch: ['#f6d88e', '#e6bf70', '#c8a050', '#9a7a36', '#3a2810'],
  plum: ['#e6a8c2', '#b4507c', '#8e3c64', '#662a4c', '#2a0c1e'],
  teal: ['#aef0e4', '#4eb8a4', '#3a9484', '#286a5c', '#0c2a24'],
  rust: ['#f0b090', '#d06a46', '#a84e30', '#7a3320', '#32140a'],
  linen: ['#fff8e4', '#f4e6c0', '#dac9a0', '#b4a07a', '#3a2c1c'],
  rose: ['#f4c0d2', '#d2749a', '#a85880', '#7e3e62', '#34142c'], // the lighter plum, for cushions
  aqua: ['#ccf8ee', '#72d4c0', '#50b4a2', '#388c7e', '#123a32'], // the lighter teal, for cushions
});

// The ramps a module lists as its own (so the Model is self-contained); the engine's brass, iron, cream, stone, gold,
// tunic, moss, leather... are always available besides these.
// Rugs and cloth seen flat from above show only the highlight, so these ramps put the saturated colour in the highlight slot.
export const RUG_RAMPS = Object.freeze({
  rplum: ['#a8467c', '#8a3462', '#6e2850', '#501c3a', '#240a1a'],
  rteal: ['#3ca892', '#2e8672', '#246a5a', '#184a3e', '#082018'],
  rrust: ['#c8603a', '#a84a2c', '#843820', '#5e2614', '#2a0e06'],
  rlinen: ['#f2e2b8', '#dccb9e', '#baa97c', '#8a7a58', '#34281a'],
  rgold: ['#eab43a', '#cc9628', '#a67818', '#7a540c', '#2e1d06'],
});
export const rugRamps = () => ({ ...RUG_RAMPS });

export const modelRamps = (...names) => Object.fromEntries(names.map((n) => [n, RAMPS_A[n]]));

// canvas(cellsW, cellsD, height) -> a drawing canvas with the footprint's size. All the draw methods use piece coordinates.
export function canvas(cw, cd, height) {
  const W = cw * CELL, D = cd * CELL, g = Grid3(W, height, D), cx = W / 2;
  const fillBox = (mat, x0, y0, z0, x1, y1, z1) => { for (let z = z0; z < z1; z++) for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) set(g, x, y, z, mat); };
  const c = {
    g, W, D, H: height, cx, cz: D / 2,
    // a plain box [x0, x1) x [y0, y1) x [z0, z1); mat 0 erases
    box(mat, x0, y0, z0, x1, y1, z1) { fillBox(mat, x0, y0, z0, x1, y1, z1); return c; },
    // the box and its mirror image across the centre line (x runs 0 .. W)
    boxS(mat, x0, y0, z0, x1, y1, z1) { fillBox(mat, x0, y0, z0, x1, y1, z1); fillBox(mat, W - x1, y0, z0, W - x0, y1, z1); return c; },
    // a soft block: the box with its 12 edges chamfered by one voxel (cushions, mattresses, rounded tops)
    soft(mat, x0, y0, z0, x1, y1, z1) {
      for (let z = z0; z < z1; z++) for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const e = (x === x0 || x === x1 - 1) + (y === y0 || y === y1 - 1) + (z === z0 || z === z1 - 1);
        if (e < 2) set(g, x, y, z, mat);
      }
      return c;
    },
    softS(mat, x0, y0, z0, x1, y1, z1) { c.soft(mat, x0, y0, z0, x1, y1, z1); c.soft(mat, W - x1, y0, z0, W - x0, y1, z1); return c; },
    // a vertical disc (cylinder along y) at (cx, cz), radius r, from y0 to y1
    disc(mat, cx, cz, r, y0, y1) { g_fill(g, mat, Cyl('y', cx, cz, r, y0, y1)); return c; },
    // a vertical octagon (a square of half-size r with its corners cut by 'cut' voxels): the clean stand-in for a round top
    oct(mat, cx, cz, r, y0, y1, cut) { g_fill(g, mat, (x, y, z) => y >= y0 && y < y1 && Math.abs(x - cx) <= r && Math.abs(z - cz) <= r && Math.abs(x - cx) + Math.abs(z - cz) <= 2 * r - cut); return c; },
    // fill every voxel whose centre passes test(x, y, z) (voxel centres, piece coordinates)
    where(mat, test) { g_fill(g, mat, test); return c; },
    // single voxels [[x, y, z, mat], ...] and their mirror images
    dots(list) { paint(g, list); return c; },
    dotsS(list) { paint(g, list); paint(g, list.map(([x, y, z, m]) => [W - 1 - x, y, z, m])); return c; },
    get: (x, y, z) => get(g, x, y, z),
    // the finished Model: one part, pivot at the footprint centre on the floor
    model(ramps, extra = {}) { return { parts: { main: { grid: g, pivot: [W / 2, 0, D / 2], at: [0, 0, 0] } }, ramps: ramps ?? {}, ...extra }; },
  };
  return c;
}
const g_fill = (g, mat, test) => {
  for (let z = 0; z < g.d; z++) for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) if (test(x + 0.5, y + 0.5, z + 0.5)) g.v[(z * g.h + y) * g.w + x] = mat;
};

// seatAnchor([cellsW, cellsD], { x, z, top, facing }) -> { at, facing }: x, z in piece coordinates (default the footprint
// centre), top = the y of the seat surface. The hips joint rests 4 voxels above it (the pelvis is ~9 voxels tall around it).
export const seatAnchor = ([cw, cd], { x, z, top, facing = 0 }) => ({ at: [(x ?? cw * CELL / 2) - cw * CELL / 2, top + 4, (z ?? cd * CELL / 2) - cd * CELL / 2], facing });

// A 1-voxel weave for cloth and straw: true on a diagonal lattice of period n (used for rugs and the carpet).
export const diagonal = (x, z, n) => ((Math.floor(x) + Math.floor(z)) % n + n) % n === 0;

// floorStyle(id, colours, cell) -> a floor style module { id, ramps, tile }. A floor is seen from above, so only the
// highlight slot of a ramp shows: colours = { name: '#hex' } becomes one flat ramp per name whose top face is exactly that
// colour (sides a little darker), so floors keep their saturation (a '#hex' voxel would be washed out by the engine's
// affine hex ramp). cell(x, z) -> [name, depth]: the colour name of that column and how many voxels below the top it sits
// (0 = the floor level, 1 = a groove or grout line). The tile is the 32 x 4 x 32 Grid3 of the contract and repeats, so
// write rules that are periodic in 32.
export function floorStyle(id, colours, cell) {
  const k = (hex, f) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * f).toString(16).padStart(2, '0')).join('');
  const ramps = {};
  for (const [name, hex] of Object.entries(colours)) ramps[id + ':' + name] = [hex, k(hex, 0.92), k(hex, 0.8), k(hex, 0.55), k(hex, 0.22)];
  const tile = () => {
    const g = Grid3(CELL, 4, CELL);
    for (let z = 0; z < CELL; z++) for (let x = 0; x < CELL; x++) {
      const [name, depth = 0] = cell(x, z);
      if (!colours[name]) throw new Error(id + ': unknown colour ' + name);
      for (let y = 0; y < 4 - depth; y++) set(g, x, y, z, id + ':' + name);
    }
    return g;
  };
  return { id, ramps, tile };
}
