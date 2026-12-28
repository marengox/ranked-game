// The village trophy bases at hero scale. One solid per place: the enamel,
// raised number and seasonal carvings all move with the same ring seat.
import { VOXEL } from '../voxel/contract.js';
import { RAMPS, toMesh } from '../voxel/engine.js';
import { BRONZE } from '../voxel/items/lib/vox-art-ranks.js';
import { sculpt } from '../home/art/lib/furniture-b.js';
import { plinthRamps } from '../home/art/lib/trophies.js';
import { PLINTH } from './combat.js';

const METALS = [RAMPS.gold, RAMPS.silver, BRONZE];
const INK = '#19172a', IVORY = '#fff7d5';

// Thick strokes and open counters for the foreshortened +Z face.
// The taller places have room for a longer stem and diagonal.
const NUMBERS = [
  [
    '.....###....',
    '....####....',
    '...#####....',
    '..######....',
    '.#######....',
    '.###.###....',
    '.....###....',
    '.....###....',
    '.....###....',
    '.....###....',
    '.....###....',
    '.....###....',
    '.....###....',
    '.....###....',
    '.....###....',
    '.##########.',
    '.##########.',
    '.##########.',
  ], [
    '..########..',
    '.##########.',
    '############',
    '###......###',
    '###......###',
    '.........###',
    '........####',
    '......#####.',
    '....######..',
    '..######....',
    '.#####......',
    '####........',
    '###.........',
    '############',
    '############',
    '############',
  ], [
    '##########..',
    '###########.',
    '############',
    '.........###',
    '.........###',
    '....#######.',
    '....######..',
    '....#######.',
    '.........###',
    '.........###',
    '.........###',
    '############',
    '###########.',
    '##########..',
  ],
];

function plaque(s, n, metal) {
  const rows = NUMBERS[n - 1], y = Math.floor((s.grid.h - rows.length) / 2);
  const lo = y - 3, hi = y + rows.length + 3;
  // Clipped corners, a polished upper bevel and a one-voxel recess.
  s.box(-11, lo + 2, 20, 11, hi - 2, 24, metal[1]);
  s.box(-9, lo, 20, 9, hi, 24, metal[2]);
  s.box(-9, hi - 1, 23, 9, hi, 24, metal[0]);
  s.box(-9, lo + 1, 22, 9, hi - 1, 24, 0);
  s.box(-9, lo + 1, 22, 9, hi - 1, 23, INK);
  for (const x of [-11, 9]) s.box(x, hi - 5, 23, x + 2, hi - 3, 24, metal[0]);
  rows.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) {
      if (row[i] === '#') s.dot(i - 6, hi - 4 - j, 23, IVORY);
    }
  });
}

// A pair of small reliefs flanks the plate. Keep the brightest accents
// in clusters, not a continuous bright stripe competing with the number.
function relief(s, theme, { pl_trim: trim, pl_cap: cap }) {
  const top = s.grid.h - 4, mid = Math.floor(s.grid.h / 2);
  function pair(x, y, w, h, color) {
    s.box(x, y, 21, x + w, y + h, 23, color);
    s.box(-x - w, y, 21, -x, y + h, 23, color);
  }
  if (theme === 'haunted') {
    // A pair of pointed lancets with a floating wisp.
    pair(13, 5, 6, top - 8, INK);
    pair(14, top - 3, 4, 2, INK);
    pair(15, top - 1, 2, 1, INK);
    pair(15, mid - 3, 2, 6, trim[2]);
    pair(14, mid - 1, 4, 2, trim[1]);
  } else if (theme === 'meadow') {
    // Vines hanging over oak, with a small buttercup.
    pair(13, top - 4, 6, 5, trim[1]);
    pair(16, top - 7, 3, 4, trim[2]);
    pair(14, top - 9, 3, 3, cap[2]);
    pair(13, top - 3, 4, 2, '#fff09a');
    pair(14, top - 4, 2, 4, '#ffbe39');
  } else if (theme === 'volcano') {
    // A hot fissure in a split basalt pier.
    pair(13, 4, 6, 2, trim[3]);
    pair(14, 6, 3, mid - 5, trim[2]);
    pair(16, mid, 2, 3, trim[3]);
    pair(15, mid + 3, 1, top - mid - 3, trim[3]);
    pair(14, 5, 2, 3, trim[1]);
  } else {
    // Deep blue ice below the lip, with two different lengths of icicle.
    pair(13, top - 4, 6, 4, trim[3]);
    pair(16, top - 8, 3, 7, trim[2]);
    pair(17, top - 10, 1, 6, trim[1]);
    pair(13, top - 6, 2, 5, trim[1]);
    pair(13, top - 2, 6, 2, cap[0]);
  }
}

function podium(theme, ramps, n, height) {
  const { pl_blk: block, pl_cap: cap, pl_trim: trim } = ramps, metal = METALS[n - 1];
  const s = sculpt(-24, 0, -24, 24, height, 24);
  // Two corner steps on each course, cut on the character's 1/32 grid.
  function course(r, lo, hi, color) {
    s.box(5 - r, lo, -r, r - 5, hi, r, color);
    s.box(-r, lo, 5 - r, r, hi, r - 5, color);
    s.box(2 - r, lo, 2 - r, r - 2, hi, r - 2, color);
  }
  course(23, 0, 2, block[3]);
  course(23, 2, 4, 'pl_blk');
  course(20, 4, height - 6, block[2]);
  // The two outside seats show their sides: upright oak boards or two
  // staggered courses of stone, set back between the corner posts.
  if (theme === 'meadow') {
    for (const z of [-5, 4]) s.box(-20, 4, z, 20, height - 6, z + 1, block[3]);
  } else {
    const joint = Math.floor(height / 2) - 1;
    s.box(-20, joint, -12, 20, joint + 1, 12, block[3]);
    s.box(-20, 4, -5, 20, joint, -4, block[3]);
    s.box(-20, joint + 1, 4, 20, height - 6, 5, block[3]);
  }
  course(21, height - 6, height - 4, trim[3]);
  for (const x of [-21, 12]) for (const z of [-21, 12]) {
    s.box(x, 4, z, x + 9, height - 4, z + 9, 'pl_blk');
    s.box(x, height - 7, z, x + 9, height - 6, z + 9, block[0]);
  }
  course(24, height - 4, height - 1, 'pl_cap');
  // Flush inlay: the entire tread is at the height of the hero's feet.
  course(24, height - 1, height, cap[0]);
  course(22, height - 1, height, block[2]);
  course(21, height - 1, height, 'pl_cap');
  for (const x of [-20, 16]) for (const z of [-20, 16]) {
    s.box(x, height - 1, z, x + 4, height, z + 4, metal[1]);
    s.box(x + 1, height - 1, z + 1, x + 3, height, z + 3, metal[0]);
  }
  relief(s, theme, ramps);
  plaque(s, n, metal);
  return s.grid;
}

export function rankPlinths(THREE, theme, spots) {
  const ramps = plinthRamps(theme);
  return spots.map(({ x, z, h, n }) => {
    const grid = podium(theme, ramps, n, Math.round(h / VOXEL));
    const mesh = toMesh(THREE, grid, {
      origin: [grid.w / 2, 0, grid.d / 2], scale: VOXEL, ramps,
      outline: false, eps: 0, shade: 0.65, aoStrength: 0.7,
    });
    // The shorter podiums aren't whole numbers of character voxels tall.
    mesh.scale.set(PLINTH.w / (grid.w * VOXEL), h / (grid.h * VOXEL), PLINTH.d / (grid.d * VOXEL));
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    group.add(mesh);
    return group;
  });
}
