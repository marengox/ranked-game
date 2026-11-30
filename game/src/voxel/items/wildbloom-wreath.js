// Wildbloom Wreath (head, rare): a vine garland of pointed leaves and fresh flowers, tied at the back with a cream ribbon.
// It sits ON the hair (no hides), so Ben's spikes and every fringe poke out above it. The band is a box ring one voxel proud
// of the hair; leaf tufts stand on its rim, the blooms are inlaid on the faces (proud at the sides and back), the bow hangs
// two tails over the nape. Voxel version of assets/items/wildbloom-wreath.js (design, palette and personality kept).
import { frame, WILD, azimuth, mod } from './lib/vox-art-sets-warm.js';
import { sdBox } from '../body/space.js';

const Y0 = 38, Y1 = 43;                                   // the band: rows 38..42, on the hairline
const outer = sdBox(0, 0, 0.5, 12.5, 50, 11.4, 3.5);       // the ring's footprint: sides at x = +-12, front z = 11.5, back z = -10.5
const inner = sdBox(0, 0, 0.5, 11.5, 50, 10.4, 2.8);        // the first and last rows are one voxel smaller: a rounded garland, not a flat band
const ring = (x, y, z) => (y < Y0 + 1 || y >= Y1 - 1 ? inner(x, 0, z) : outer(x, 0, z));
const rimOuter = (x, z) => outer(x, 0, z) <= 0;
const onRim = (x, z) => rimOuter(x, z) && sdBox(0, 0, 0.5, 10.5, 50, 9.4, 2.5)(x, 0, z) > 0;
const onRimIn = (x, z) => inner(x, 0, z) <= 0 && sdBox(0, 0, 0.5, 9.5, 50, 8.4, 2)(x, 0, z) > 0;   // where the top and bottom leaves root
const deg = (x, z) => (azimuth(x, z) * 180) / Math.PI;

// a flower on one face of the ring: face 'F' (front, flush), 'B' (back), 'L' / 'R' (sides, proud one voxel)
const FACE = { F: { z: 11.5, axis: 'x', n: 1 }, B: { z: -11.5, axis: 'x', n: -1 }, L: { x: 13, axis: 'z' }, R: { x: -13, axis: 'z' } };
const BLOOM5 = ['.PPP.', 'PPPPP', 'PPSPP', 'PPPPP', '.PPP.'], DAISY3 = ['DDD', 'DSD', 'DDD'], BUD3 = ['.P.', 'PSP', '.P.'];
function flower(f, g, face, u, y, rows, petal, heart) {
  const h = rows.length, w = rows[0].length, F = FACE[face];
  rows.forEach((row, j) => [...row].forEach((ch, i) => {
    if (ch === '.') return;
    const du = i - (w - 1) / 2, dy = (h - 1) / 2 - j, mat = ch === 'S' ? heart : petal;
    if (F.axis === 'x') f.dot(g, mat, u + du, y + dy, F.z);
    else f.dot(g, mat, F.x, y + dy, u + du);
  }));
}

function headGrid() {
  const f = frame('head'), g = f.grid();
  // the vine band, with leaf stripes in it: two greens alternate in 14 degree sectors, the lower row stays dark vine
  f.fillWhere(g, 'deep', (x, y, z) => y >= Y0 && y < Y1 && ring(x, y, z) <= 0);
  f.fillWhere(g, 'leaf', (x, y, z) => y >= Y0 + 1 && y < Y1 && onRim(x, z) && mod(Math.floor(deg(x, z) / 14), 2) === 0);
  f.fillWhere(g, 'sage', (x, y, z) => y >= Y0 + 2 && y < Y1 && onRim(x, z) && mod(Math.floor(deg(x, z) / 14), 2) === 1);
  // leaf tufts rooted on the top and bottom rows: pointed leaves, three wide, one or two high, in two greens, every 20 degrees
  const phase = (x, z, off) => mod(deg(x, z) + off, 20);
  const tuft = (x, z, off) => { const d = phase(x, z, off); return d < 9 ? (d > 3 && d < 6 ? 2 : 1) : 0; };
  const odd = (x, z, off) => mod(Math.floor((deg(x, z) + off) / 20), 2) === 1;
  const hang = (x, z) => Math.abs(deg(x, z)) > 75 && Math.abs(deg(x, z)) < 145; // under the band: sides and back only (the brows stay clear)
  const up = (x, y, z) => onRimIn(x, z) && ((y >= Y1 && y < Y1 + 1 && tuft(x, z, 6) >= 1) || (y >= Y1 + 1 && y < Y1 + 2 && tuft(x, z, 6) >= 2));
  const down = (x, y, z) => hang(x, z) && onRimIn(x, z) && ((y >= Y0 - 1 && y < Y0 && tuft(x, z, 16) >= 1) || (y >= Y0 - 2 && y < Y0 - 1 && tuft(x, z, 16) >= 2));
  f.fillWhere(g, 'leaf', up); f.fillWhere(g, 'sage', (x, y, z) => up(x, y, z) && odd(x, z, 6));
  f.fillWhere(g, 'leaf', down); f.fillWhere(g, 'sage', (x, y, z) => down(x, y, z) && odd(x, z, 16));
  // flowers: pink bloom with a sun heart on the brow, daisies either side, violet buds and a pink bud on the temples, a daisy behind
  flower(f, g, 'F', 0, 40.5, BLOOM5, 'bloom', 'sun');
  f.dot(g, 'daisy', -1, 41.5, 11.5);
  flower(f, g, 'F', -7, 40.5, DAISY3, 'daisy', 'sun');
  flower(f, g, 'F', 7, 40.5, DAISY3, 'daisy', 'sun');
  flower(f, g, 'L', 3, 40.5, BUD3, 'violet', 'sun');
  flower(f, g, 'R', 3, 40.5, BUD3, 'bloom', 'sun');
  flower(f, g, 'L', -4, 40.5, DAISY3, 'daisy', 'sun');
  flower(f, g, 'R', -4, 40.5, BUD3, 'violet', 'sun');
  flower(f, g, 'B', -7, 40.5, DAISY3, 'daisy', 'sun');
  flower(f, g, 'B', 7, 40.5, BUD3, 'bloom', 'sun');
  // the ribbon: a cream bow on the back (two loops and a pink knot, one voxel proud) and two tails over the nape
  for (const s of [-1, 1]) {
    for (const [dx, dy] of [[2, 1], [3, 1], [4, 1], [2, 0], [4, 0], [2, -1], [3, -1], [4, -1]]) f.dot(g, dy === 0 && dx === 3 ? 'reed2' : 'trim', s * dx, 40.5 + dy - 0.5 + 0.5, -11.5);
    f.dot(g, 'reed2', s * 3, 39.5, -11.5);
  }
  f.dot(g, 'bloom', 0, 40.5, -11.5); f.dot(g, 'bloom', 0, 39.5, -11.5); f.dot(g, 'bloom', 1, 40.5, -11.5); f.dot(g, 'bloom', -1, 40.5, -11.5);
  for (const s of [-1, 1]) for (let i = 0; i < 8; i++) {
    const y = 38.5 - i, x = s * (1 + Math.floor(i / 3));
    f.dot(g, i % 4 === 3 ? 'reed2' : 'trim', x, y, -10.5); f.dot(g, i % 4 === 3 ? 'reed2' : 'trim', x + s, y, -10.5);
  }
  return g;
}

export default {
  id: 'wildbloom-wreath',
  ramps: { ...WILD },
  worn: { head: headGrid },
};
