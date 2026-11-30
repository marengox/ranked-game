// Hydrascale Girdle (belt, epic): a broad girdle of overlapping teal Hydra scales (brick-laid, four wide and two tall) with the Hydra's
// head for a buckle (ice-white horns and ring, yellow eyes, pale belly), scale plates hanging over the hips, and two scale tails that
// hang from the middle of the back and sway ("cut one, two grow back"). Palette from the Hydra: teal scales, pale belly, ice-white horns.
// The band is 5 rows high round the waist, one voxel proud of the rag tunic at the front, back and sides; the buckle is one more.
import { boneFrame, sdBox } from '../body/space.js';

const C = { hi: '#9ff0e0', lt: '#6cdcc8', base: '#46b8b0', mid: '#2e909e', dk: '#1e6684' };
const RAMPS = { scale: ['#8fe8d8', '#46b8b0', '#2e909e', '#1e6684', '#061c3c'] };

// the buckle, front: the Hydra's head on a navy plate in an ice rim. r rim, N plate, s scale, S shaded scale, y eye, h horn, b jaw
const MEDAL = [
  '...rrrrr...',
  '..rNNNNNr..',
  '.rNhNNNhNr.',
  'rNNhsssshNr',
  'rNsysssysNr',
  'rNNsSSSsNNr',
  '.rNbbbbbNr.',
  '..rNbbbNr..',
  '...rrbrr...',
];
const PIX = { r: '#dffcf4', N: '#0a2a48', h: '#ffffff', s: C.lt, S: C.base, y: '#fff3b0', b: '#e8fff8' };

// scale texture: a lit top course, a body course with a seam between scales every six voxels (the second row shifted by three), and
// a shaded bottom row. Few colours and wide scales on purpose: a fine texture turns to speckle at game distance.
function scales(yTop, yBot, u, y) {
  if (y >= yTop - 1) return y === yTop ? C.hi : C.lt;
  if (y === yBot) return C.mid;
  const p = (((u + (y === yBot + 1 ? 3 : 0)) % 6) + 6) % 6;
  return p === 5 ? C.mid : C.base;
}
// distance along the belt, so the texture runs round the corners: x on the front and back, z on the sides
const along = (x, z) => Math.floor(x < -6.5 ? -6.5 - z : x > 6.5 ? 6.5 + z : x);

// paint every voxel of a bone whose centre is inside shape, with material mat(x, y, z) in model space
function carve(f, g, shape, mat) {
  for (let z = 0; z < g.d; z++) for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
    const [mx, my, mz] = f.toModel(x + 0.5, y + 0.5, z + 0.5);
    if (shape(mx, my, mz) > 0) continue;
    const m = mat(mx, my, mz);
    if (m) g.v[(z * g.h + y) * g.w + x] = m;
  }
}

function torso() {
  const f = boneFrame('torso'), g = f.grid();
  // the band: a rounded slab, y 12-16, 1 proud of the tunic (x +-8, z -5..6): x +-9, z -6..7 (room for the buckle at z 7..8)
  carve(f, g, sdBox(0, 14.5, 0.5, 9, 2.5, 6.5, 1.4), (x, y, z) => scales(16, 12, along(x, z), Math.floor(y)));
  // the buckle: one voxel proud of the band, and two thick above and below it where the band is not
  const x0 = -5, y0 = 19; // top row at model y 19, columns -5..5
  MEDAL.forEach((row, j) => [...row].forEach((ch, i) => {
    if (!PIX[ch]) return;
    const x = x0 + i, y = y0 - j;
    f.dot(g, PIX[ch], x + 0.5, y + 0.5, 7.5);
    if (y < 12 || y > 16) f.dot(g, PIX[ch] === PIX.N ? PIX.N : C.mid, x + 0.5, y + 0.5, 6.5); // two thick where it stands over the tunic
  }));
  return g;
}
function hips() {
  const f = boneFrame('hips'), g = f.grid();
  // two scale plates hanging over the front of the thighs from the band, narrowing to a point
  for (const cx of [-4, 4]) {
    const shape = (x, y, z) => (z >= 5 && z < 7 && y >= 7.5 && y < 13 && Math.abs(x - cx) <= Math.min(2.5, 0.8 + (y - 7.5) * 0.7) ? -1 : 1);
    carve(f, g, shape, (x, y) => (y >= 12 ? C.mid : Math.floor(y) % 2 ? C.base : C.lt));
  }
  return g;
}

// a tail: two chained scale pieces hanging from the back band, courses of base and light scale, a point at the end
function tail(kit, last) {
  const g = kit.grid(4, 6, 2);
  kit.fill(g, C.base, kit.Box(0, last ? 1 : 0, 0, 4, 6, 2));
  if (last) { kit.fill(g, C.base, kit.Box(1, 0, 0, 3, 1, 2)); }
  kit.fill(g, C.lt, kit.Box(1, 1, 1, 3, 2, 2)); kit.fill(g, C.lt, kit.Box(1, 4, 1, 3, 5, 2));
  kit.fill(g, C.mid, kit.Box(0, 0, 0, 1, 6, 1)); kit.fill(g, C.mid, kit.Box(3, 0, 0, 4, 6, 1));
  if (last) { kit.fill(g, 0, kit.Box(0, 0, 0, 1, 1, 2)); kit.fill(g, 0, kit.Box(3, 0, 0, 4, 1, 2)); }
  return g;
}

export default {
  id: 'hydra-girdle',
  ramps: RAMPS,
  worn: { torso, hips },
  attached: {
    anchor: 'back',
    model: (kit) => ({
      parts: {
        tailR1: { grid: tail(kit, false), pivot: [2, 6, 1], at: [-2.5, -10, -1] },
        tailR2: { grid: tail(kit, true), pivot: [2, 6, 1], at: [0, -5.5, 0], parent: 'tailR1' },
        tailL1: { grid: tail(kit, false), pivot: [2, 6, 1], at: [2.5, -10, -1] },
        tailL2: { grid: tail(kit, true), pivot: [2, 6, 1], at: [0, -5.5, 0], parent: 'tailL1' },
      },
    }),
  },
  animate(parts, { time, energy }) {
    const lag = 0.05 + energy * 0.35;
    for (const [s, ph] of [['R', 0], ['L', 1.3]]) {
      parts['tail' + s + '1'].rotation.x = lag * 0.6 + Math.sin(time * 1.9 + ph) * 0.04;
      parts['tail' + s + '2'].rotation.x = lag * 0.7 + Math.sin(time * 1.9 + ph - 0.9) * 0.07;
    }
  },
};
