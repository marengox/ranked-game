// Eight-sided courses rather than a round cutout. Coordinates here are cell
// boundaries: the paving ends exactly at y=0, even in the grout.
import { sculpt, hash, pick } from '../../home/art/lib/furniture-b.js';

export const iron = '#272339', brass = '#bb7940', gold = '#f4bd62', mint = '#81ffdf';
export const foot = '#302940', slab = '#675776', edge = '#9483a1';

export function course(s, r, cut, y, h, c) {
  for (let z = -r; z < r; z++) {
    const w = Math.min(r, 2 * r - cut - Math.max(z + 1, -z));
    s.box(-w, y, z, w, y + h, z + 1, c);
  }
  return s;
}

// Broad staggered pavers with a recessed perimeter of loose chippings. Two
// thin lines of tarnished metal run around the court like an astrolabe.
export function courtyard() {
  const s = sculpt(-100, -3, -100, 100, 0, 100);
  course(s, 100, 56, -3, 2, '#30273e');
  const tiles = ['#554c68', '#584f69', '#605575', '#564b67', '#5c506b'];
  const moss = ['#3a4454', '#36374c', '#434258', '#324352'];
  for (let row = -17; row < 17; row++) {
    const z = 6 * row;
    for (let x = -104 + (row & 1) * 5; x < 100;) {
      const w = 8 + Math.floor(hash(x, row) * 5);
      const base = pick(tiles, hash(x, row, 1)), outer = pick(moss, hash(row, x, 8));
      for (let i = 0; i < w; i++) for (let j = 0; j < 6; j++) {
        const a = x + i, b = z + j;
        if (!s.at(a, -2, b)) continue;
        const u = Math.abs(a + 0.5), v = Math.abs(b + 0.5), r = Math.hypot(u, v);
        const along = Math.max(u, v), across = Math.min(u, v);
        const oct = Math.max(along, (u + v) * Math.SQRT1_2);
        const chip = hash(a, b, 10);
        if (oct > 77 && (chip < 0.05 || oct > 98 + chip * 2)) continue;
        let c = r > 60 + (hash(x, row, 4) * 6) ? outer : base;
        if (!j || !i) c = r > 63 ? '#2d2b43' : '#48405b';
        else if ((j === 1 && i > 1 && i < w - 1 && hash(x, row, 3) < 0.53) || chip < 0.012) c = r > 63 ? '#495f62' : '#6a5e7c';
        else if ((i === 1 || i === w - 1) && (j === 1 || j === 5) && chip < 0.54) c = '#41364e';
        if (r < 20 || oct >= 70 && oct < 74) c = '#362e46';
        if (oct >= 49 && oct < 53) c = oct < 50 || oct >= 52 ? '#41354d' : '#847070';
        if (oct >= 55 && oct < 56) c = '#887159';
        if (oct >= 23 && oct < 24) c = '#826b62';
        const d = Math.min(Math.abs(along - 51) + across, Math.abs(u - 36) + Math.abs(v - 36));
        if (d < 7) c = d > 5 ? '#9d795b' : d > 2 ? '#40364e' : '#659591';
        s.dot(a, -1, b, c);
      }
      x += w;
    }
  }
  return s;
}

// A black reliquary with three broad treads, paired brass clasps and channels
// of luminous enamel. The enamel is a separate solid so it can pulse.
export function altar() {
  const stone = sculpt(-36, 0, -36, 36, 11, 36);
  const enamel = sculpt(-27, 10, -27, 27, 11, 27);
  for (const [y, r, cut, h] of [[0, 34, 20, 3], [3, 30, 18, 4], [7, 26, 15, 4]]) {
    course(stone, r, cut, y, 1, foot);
    course(stone, r - 1, cut, y + 1, h - 2, '#524365');
    course(stone, r, cut, y + h - 1, 1, y === 7 ? '#a18ba5' : edge);
    course(stone, r - 1, cut, y + h - 1, 1, slab);
    for (const dir of [-1, 1]) for (const side of [-1, 1]) {
      for (const flip of [true, false]) {
        const a = dir * (r - 1), b = side * 7, x = flip ? a : b, z = flip ? b : a;
        stone.box(x - 2, y, z - 2, x + 2, y + h, z + 2, brass);
        stone.box(x - 1, y + h - 1, z - 1, x + 1, y + h, z + 1, gold);
      }
    }
  }
  for (let z = -25; z < 25; z++) for (let x = -25; x < 25; x++) {
    const u = Math.abs(x + 0.5), v = Math.abs(z + 0.5), a = Math.max(u, v), b = Math.min(u, v);
    const d = Math.max(a, (u + v) * Math.SQRT1_2);
    if (d >= 23) continue;
    let c = d >= 22 ? '#c48f58' : d >= 21 ? foot : d < 13 ? '#5e5278' : '#423655';
    if (d >= 14 && d < 15) c = '#8c788d';
    // Lozenge-shaped runes, alternating with compass needles.
    const rune = Math.abs(a - 18) + b;
    if ((d >= 20 && d < 21 && b > 4) || rune === 4 || (b < 1 && a < 13 && a > 6) ||
        (Math.abs(a - 13) + Math.abs(b - 13) === 2) || (b < 1 && a > 16 && a < 19)) {
      enamel.dot(x, 10, z, b < 1 ? '#e8ffef' : mint);
      c = 0;
    }
    stone.dot(x, 10, z, c);
  }
  return { stone, enamel };
}
