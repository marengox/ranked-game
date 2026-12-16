import { sculpt, hash, pick } from '../../../home/art/lib/furniture-b.js';
import { stock } from './trades.js';

// Spliced Sparrow timbers. A course here is two Wood voxels: 16 to the cell,
// -32..32 across the pad. The empty forecourt is +Z, right up to the sill.
const plum = '#442637', dark = '#582e31', oak = '#a35434', cider = '#c2743b', biscuit = '#e69a51';
const cream = '#fff1c7', brass = '#c77621', gold = '#ffb739', shine = '#ffec8f';
const shale = '#886364', rock = '#a77b72', ash = '#cc9b83';

const liveries = {
  // Deep fascia, mid-tone tiles, sunlit tiles, carved brass-inlaid shop signs.
  guild:   ['#115366', '#16757a', '#55b4a3', ['..#......', '..######.', '..#######', '..######.', '..#......', '..#......', '.###.....']],
  tavern:  ['#862d33', '#c64434', '#ed6a46', ['....#....', '...###...', '..#####..', '..#####..', '..#####..', '.#######.', '....#....']],
  stable:  ['#8a4930', '#d88b33', '#f6bd51', ['.##...##.', '.##...##.', '.##...##.', '.##...##.', '.##...##.', '..#####..', '...###...']],
  library: ['#41325e', '#60438b', '#9865ba', ['.##...##.', '####.####', '####.####', '####.####', '####.####', '.###.###.', '....#....']],
  market:  ['#176044', '#27a264', '#8cd058', ['....#.#..', '....##...', '..#####..', '.#######.', '.#######.', '..#####..', '...#.#...']],
  forge:   ['#26374b', '#405873', '#70899c', ['.........', '#########', '.#######.', '...###...', '...###...', '..#####..', '.#######.']],
};

export function workshop(kind) {
  const frame = sculpt(-32, 0, -32, 32, 40, 32);
  const lights = sculpt(-27, 14, -32, 27, 36, 30);
  const roof = sculpt(-32, 32, -32, 32, 84, 32);
  const b = frame.box, light = lights.box;
  const [trim, tile, high, mark] = liveries[kind];
  const stall = kind === 'market' || kind === 'stable';

  // Centred on the two blocked front feet. Shoe, shaft, shoulder and knee.
  for (const side of [-1, 1]) {
    const x = side * 29;
    for (const z of [-28, 27]) {
      b(x-2, 0, z-2, x+2, 40, z+2, dark);
      b(x-1, 6, z-1, x+2, 36, z+2, oak);
      b(x-3, 0, z-3, x+3, 5, z+3, shale);
      b(x-3, 4, z-3, x+3, 6, z+3, ash);
      b(x-3, 35, z-3, x+3, 39, z+3, cider);
      b(x-3, 35, z-3, x+3, 36, z+3, gold);
      for (let i = 1; i <= 4; i++) {
        const u = x - side * i * 2, y = 28 + i * 2;
        b(u-2, y, z-2, u+2, y+4, z+2, oak);
      }
    }
    b(x-2, 37, -28, x+2, 40, 29, dark);
    b(x-2, 0, -28, x+2, stall ? 15 : 39, -1, oak);
    for (const h of [4, 13, 36]) b(x-3, h, -29, x+3, h+2, 0, dark);
    b(x-3, 0, -5, x+3, 37, 0, dark);
    b(x-2, 5, -4, x+2, 36, 0, cider);
    if (!stall) {
      b(x-2, 15, -26, x+2, 36, -5, biscuit);
      for (let i = 0; i < 7; i++) {
        const z = -26 + 3*i;
        b(x-3, 15+3*i, z, x+3, 19+3*i, z+4, oak);
      }
    }
    // Suspended lanterns, set back beneath the front beam.
    const u = side * 21;
    b(u-1, 33, 23, u+1, 39, 27, plum);
    for (const y of [28, 33]) b(u-3, y, 22, u+3, y+1, 28, brass);
    light(u-2, 29, 23, u+2, 33, 27, shine);
    light(u-1, 30, 27, u+1, 33, 28, cream);
  }
  // Keep the lanterns on short corbels. The beam above the opening
  // lifts away with the canopy so it can't obscure the counter.
  for (const x of [-30, 19]) b(x, 37, 24, x+11, 40, 29, dark);
  b(-28, 0, -31, 28, stall ? 15 : 40, -28, biscuit);
  for (const h of [0, 13, 36]) b(-30, h, -32, 30, h+4, -27, dark);
  if (!stall) {
    // Paired through-lights on either side of the rear display.
    for (const x of [-20, 20]) {
      b(x-7, 15, -32, x+7, 36, -26, oak);
      b(x-7, 15, -32, x+7, 17, -25, cider);
      for (const u of [x-5, x+1]) for (const y of [18, 27]) {
        b(u, y, -32, u+4, y+7, -26, 0);
        light(u, y, -30, u+4, y+7, -29, '#ffbb55');
        light(u, y+4, -30, u+4, y+7, -29, shine);
      }
    }
    for (const x of [-12, 10]) b(x, 0, -32, x+2, 40, -27, oak);
    b(-11, 16, -32, 11, 36, -31, trim);
    for (let i = -4; i <= 4; i++) {
      const w = 5 - Math.abs(i);
      b(-w, 25+i, -32, w, 26+i, -31, i === 0 ? shine : gold);
    }
  }

  // Plank apron and shelf, continuous at z=0 with no extra step to climb.
  b(-28, 0, -12, 28, 13, -1, dark);
  for (let x = -26; x < 26; x += 4) b(x, 2, -2, x+3, 11, 0, (x+26) % 8 ? oak : cider);
  b(-30, 11, -13, 30, 13, 0, biscuit);
  b(-10, 4, -1, 10, 13, 0, trim);
  b(-9, 5, -1, 9, 6, 0, gold);
  stock[kind](b, light);

  const r = roof.box;
  r(-19, 37, 24, 19, 40, 29, dark);
  r(-19, 38, 29, 19, 40, 30, biscuit);
  if (kind === 'market') {
    // Rebate the timbers beneath the scalloped canvas at both ends.
    b(-32, 35, -32, 32, 40, -29, 0);
    b(-32, 35, 29, 32, 40, 32, 0);
    awning(r, tile, high);
  } else if (kind === 'forge') smithy(r, trim, tile, high);
  else {
    shingles(r, kind, trim, tile, high);
    if (kind === 'tavern') flue(r, -18, -15, 65);
    if (kind === 'guild') pennant(r, trim);
    if (kind === 'library') star(r);
  }
  sign(r, trim, mark);
  return { frame, roof, lights };
}

// Tall gable, broken gambrel, broad thatch and a four-sided reading tower.
function shingles(b, kind, trim, tile, high) {
  const rise = {
    guild: [0, 2, 5, 8, 11, 14, 17, 20],
    tavern: [0, 5, 10, 14, 16, 18, 20, 21],
    stable: [0, 1, 2, 4, 6, 8, 10, 12],
    library: [0, 1, 3, 5, 8, 12, 17, 23],
  }[kind];
  for (let i = 0; i < 8; i++) {
    const w = 32 - 4*i, d = kind === 'library' ? w : 31;
    const y = 40 + rise[i];
    b(-w, y, -d, w, y+6, d, trim);
    for (let z = -d; z < d; z += 8) {
      for (let x = -w; x < w; x += 8) {
        if (Math.abs(x + 4) < w - 4 && Math.abs(z + 4) < d - 4) continue;
        b(x, y+5, z, Math.min(w,x+8), y+6, Math.min(d,z+8), pick([tile, tile, high], hash(x,z,i)));
      }
    }
    for (const s of [-1, 1]) {
      const x = (w-2)*s;
      b(x-2, y+4, -d, x+2, y+5, d, tile);
      if (kind !== 'library') {
        b(x-2, y+1, -32, x+2, y+7, -29, dark);
        b(x-2, y+1, 28, x+2, y+7, 31, oak);
        b(x-2, y+6, 28, x+2, y+7, 31, biscuit);
      }
    }
  }
  if (kind === 'library') return;
  const peak = 46 + rise[7];
  b(-3, peak, -32, 3, peak+2, 31, trim);
  b(-2, peak+2, -32, 2, peak+3, 31, high);
  for (const z of [-32, 27]) b(-3, peak, z, 3, peak+4, z+4, brass);
}

function pennant(b, trim) {
  b(-1, 68, -5, 1, 82, -3, brass);
  b(-2, 81, -6, 2, 84, -2, shine);
  for (let i = 0; i < 5; i++) {
    const y = i < 2 ? 73 : 72, x = 1 + 4*i;
    b(x, y, -5, x+4, y+8, -3, gold);
    if (i === 4) b(x+1, y+2, -5, x+4, y+6, -3, 0);
    else b(x, y+2*(i%2), -5, x+4, y+2*(i%2)+3, -3, trim);
  }
}

function star(b) {
  b(-2, 69, -2, 2, 74, 2, brass);
  for (let i = -6; i <= 6; i++) {
    const w = [6, 3, 2, 1, 1, 1, 1][Math.abs(i)];
    b(-w, 76+i, -1, w, 77+i, 1, shine);
    b(-1, 76+i, -w, 1, 77+i, w, gold);
  }
}

function awning(b, tile, high) {
  for (let i = 0; i < 8; i++) {
    const x = -32 + i*8, cloth = i%2 ? cream : tile;
    for (let j = 0; j < 8; j++) {
      const z = 8*j - 32, y = 40 + [0, 2, 5, 9, 9, 5, 2, 0][j];
      b(x, y, z, x+8, y+5, z+8, cloth);
      b(x, y+4, z, x+1, y+5, z+8, i%2 ? shine : high);
    }
    for (const z of [-32, 29]) {
      b(x, 38, z, x+8, 41, z+3, cloth);
      b(x+1, 36, z, x+7, 38, z+3, cloth);
      b(x+2, 35, z, x+6, 36, z+3, gold);
    }
  }
}

function smithy(b, trim, tile, high) {
  for (let i = 0; i < 8; i++) {
    const x = -32 + i*8, y = 40 + Math.min(i, 5) * 2;
    b(x, 40, -32, x+8, y+5, 31, trim);
    b(x, y+4, -32, x+8, y+5, 31, tile);
    b(x, y+4, -32, x+2, y+6, 31, high);
    b(x, y+1, 29, x+8, y+4, 31, brass);
  }
  flue(b, 16, -13, 72);
}

function flue(b, x, z, top) {
  b(x-7, 40, z-7, x+7, top, z+7, shale);
  for (let y = top-4; y >= 42; y -= 4) {
    const u = (top-y)%8 ? x-6 : x;
    b(u, y, z-7, u+6, y+3, z+7, rock);
    b(x-7, y, z-3, x+7, y+3, z+2, ash);
  }
  b(x-8, top-4, z-8, x+8, top-2, z+8, ash);
  b(x-8, top-2, z-8, x+8, top, z+8, plum);
  b(x-5, top-4, z-5, x+5, top, z+5, 0);
}

function sign(b, trim, mark) {
  b(-12, 33, 27, 12, 51, 32, dark);
  b(-13, 36, 27, 13, 48, 32, oak);
  b(-11, 34, 31, 11, 50, 32, brass);
  b(-10, 35, 31, 10, 49, 32, trim);
  for (const x of [-12, 11]) b(x, 41, 31, x+1, 43, 32, shine);
  for (const [i, row] of mark.entries()) {
    for (let j = 0; j < row.length; j++) {
      if (row[j] === '#') b(j*2-9, 47-i*2, 31, j*2-7, 49-i*2, 32, i < 3 ? cream : gold);
    }
  }
}
