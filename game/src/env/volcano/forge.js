// Carved pieces of the old smelter. Coordinates are local voxels; +z is the
// decorated side. The asymmetric outline, bevels and inlays survive a full orbit.
import { sculpt } from '../../home/art/lib/furniture-b.js';

const soot = '#171625', iron = '#313145', edge = '#53546a', steel = '#7f8394';
const bronze = '#80422b', brass = '#ce8038', gold = '#ffc567';
const clinker = '#822822', coal = '#e44416', fire = '#ff851a', core = '#ffda63';

// One course of dressed stone, with n voxels cut off each corner.
function course(s, x, z, w, d, n, y, top, color) {
  for (let i = -d; i < d; i++) {
    const r = w - Math.max(0, n - Math.min(d + i, d - 1 - i));
    s.box(x - r, y, z + i, x + r, top, z + i + 1, color);
  }
}

// 1/16. The pivot is the exact spot for the boss's feet. A wrought band with
// four hot keyholes, above a much darker undercut and molten footing.
export function anvil() {
  const s = sculpt(-23, -20, -23, 23, 0, 23);
  for (const [start, end, r, color] of [
    [-20, -16, 21, coal], [-16, -14, 20, clinker], [-14, -12, 19, soot],
    [-12, -8, 18, iron], [-8, -7, 18, coal], [-7, -5, 19, soot],
    [-5, -4, 20, bronze], [-4, -2, 20, edge], [-2, -1, 20, brass], [-1, 0, 20, steel],
  ]) course(s, 0, 0, r, r, Math.round(r * 0.58), start, end, color);
  for (const [r, color] of [[19, iron], [18, bronze], [17, edge], [12, iron], [11, '#474259']]) {
    course(s, 0, 0, r, r, Math.round(r * 0.58), -1, 0, color);
  }
  for (const a of [-1, 1]) {
    const plate = (w, y, h, lo, hi, color) => {
      const p = a > 0 ? lo : -hi, q = a > 0 ? hi : -lo;
      s.box(-w, y, p, w, h, q, color).box(p, y, -w, q, h, w, color);
    };
    plate(6, -17, -13, 17, 22, bronze);
    plate(5, -13, -5, 16, 21, soot);
    plate(6, -6, -1, 19, 21, iron);
    plate(5, -5, 0, 17, 21, brass);
    plate(3, -12, -3, 18, 22, bronze);
    plate(2, -10, -5, 21, 23, fire);
    plate(1, -9, -6, 22, 23, core);
    plate(2, -2, 0, 16, 20, gold);
    for (const b of [-1, 1]) {
      const x = b * 13, z = a * 13;
      s.box(x - 2, -13, z - 2, x + 2, -4, z + 2, iron);
      s.box(x - 2, -6, z - 2, x + 2, -5, z + 2, brass);
      s.box(x - 1, -1, z - 1, x + 1, 0, z + 1, gold);
    }
  }
  return s;
}

// 1/16. A coal basket on split iron legs, bolted onto a basalt foot.
export function brazier() {
  const s = sculpt(-12, 0, -12, 12, 30, 12);
  for (const [y, h, r, c] of [
    [0, 2, 10, soot], [2, 4, 9, edge], [4, 5, 8, bronze], [5, 6, 8, brass],
    [12, 14, 7, iron], [14, 15, 8, brass], [15, 17, 9, bronze],
    [17, 20, 11, iron], [20, 21, 11, brass], [21, 22, 9, clinker],
  ]) course(s, 0, 0, r, r, 3, y, h, c);
  for (const i of [-1, 1]) for (const j of [-1, 1]) {
    const x = i * 4, z = j * 4;
    s.box(x - 2, 5, z - 2, x + 2, 12, z + 2, iron);
    s.box(2 * x - 2, 16, 2 * z - 2, 2 * x + 2, 23, 2 * z + 2, bronze);
    s.box(2 * x - 1, 23, 2 * z - 1, 2 * x + 1, 25, 2 * z + 1, gold);
  }
  for (const [x, z, h] of [[-5, -2, 4], [3, -4, 6], [-1, 2, 8], [5, 3, 3], [-5, 4, 2]]) {
    course(s, x, z, 3, 3, 1, 21, 23, coal);
    course(s, x, z, 2, 2, 1, 22, 22 + h, fire);
    s.box(x - 1, 22, z + 1, x + 1, 21 + h, z + 3, core);
  }
  return s;
}

// 1/8. Horned spillway at the river bend. The mouth opens at z=10;
// the moving liquid falls just in front of that lip.
export function spillway() {
  const s = sculpt(-21, -6, -12, 21, 36, 12);
  course(s, 0, -1, 15, 10, 4, -6, 2, soot);
  course(s, 0, -2, 14, 10, 4, 2, 19, iron);
  course(s, 0, -2, 15, 11, 4, 19, 24, edge);
  course(s, 0, -2, 14, 10, 4, 24, 25, steel);
  course(s, 0, -2, 12, 9, 4, 25, 27, iron);
  s.box(-6, -1, 6, 6, 10, 10, soot).box(-5, 3, 10, 5, 4, 11, bronze);
  s.box(-5, 5, 10, 5, 9, 11, clinker).box(-5, 8, 10, 5, 9, 11, fire);
  for (let j = 0; j < 4; j++) {
    s.box(-7 + j * 4, 9, 8, -5 + j * 4, 12, 11, brass);
  }
  for (const a of [-1, 1]) {
    const block = (l, r, y, h, z, d, c) => s.box(a > 0 ? l : -r, y, z, a > 0 ? r : -l, h, d, c);
    block(6, 12, -5, 4, 4, 11, soot);
    block(6, 12, 4, 7, 5, 10, edge);
    block(6, 9, 7, 12, 5, 11, iron);
    block(9, 12, 7, 13, 5, 10, bronze);
    block(10, 11, 8, 12, 9, 11, gold);
    // Light in the stepped eye sockets; the brow shades their top edge.
    block(2, 12, 13, 20, 7, 9, soot);
    for (let j = 0; j < 3; j++) {
      const x = j * 3 + 2;
      block(x, x + 3, 14 + j, 17 + j, 9, 10, coal);
      block(x, x + 3, 15 + j, 16 + j, 9, 10, core);
      block(x, x + 4, 17 + j, 20 + j, 7, 11, iron);
      block(x, x + 4, 20 + j, 21 + j, 8, 11, steel);
    }
    block(11, 16, 12, 23, 1, 7, iron);
    block(12, 16, 20, 22, 0, 7, brass);
    block(11, 17, 22, 25, -4, 6, bronze);
    block(12, 18, 24, 26, -3, 5, brass);
    for (let j = 0; j < 4; j++) {
      block(13 + j * 2, 18 + j, 26 + j * 2, 28 + j * 2, j - 3, 4, j === 3 ? gold : edge);
    }
  }
  s.box(-4, 11, 7, 4, 14, 11, edge).box(-2, 14, 7, 2, 21, 11, iron);
  s.box(-3, 21, 8, 3, 26, 10, bronze).box(-2, 22, 10, 2, 25, 11, gold);
  return s;
}

// 1/8. A colossal blade driven into the basalt. A forked bronze guard
// curls back towards the ground around a bright, diamond-set fire opal.
export function sword() {
  const s = sculpt(-15, 0, -6, 15, 46, 6);
  s.box(-5, 0, -1, 5, 21, 1, steel).box(-4, 0, -2, 4, 22, 2, edge);
  s.box(-2, 0, -2, 2, 21, 2, soot).box(-1, 0, 2, 1, 21, 3, coal);
  for (const y of [6, 12, 18]) s.box(-1, y - 1, 2, 1, y + 1, 3, core);
  s.box(-6, 19, -3, 6, 22, 3, iron).box(-11, 22, -3, 11, 25, 3, bronze);
  s.box(-10, 25, -3, 10, 26, 3, gold);
  for (const a of [-1, 1]) {
    for (let j = 0; j < 4; j++) {
      const x = a * (8 + 2 * j);
      s.box(x - 2, 21 - j * 2, -2, x + 2, 25 - j * 2, 2, brass);
      s.box(x - 1, 24 - j * 2, -2, x + 1, 25 - j * 2, 2, gold);
    }
  }
  for (let i = -5; i <= 5; i++) {
    const w = 6 - Math.abs(i);
    s.box(-w, 23 + i, -4, w, 24 + i, 4, brass);
    if (w > 1) s.box(1 - w, 23 + i, 3, w - 1, 24 + i, 5, iron);
    if (w > 2) s.box(2 - w, 23 + i, 5, w - 2, 24 + i, 6, w === 6 ? core : fire);
  }
  s.box(-2, 26, -2, 2, 40, 2, soot);
  for (let y = 28; y < 39; y += 3) s.box(-2, y, -2, 2, y + 1, 2, bronze);
  s.box(-3, 38, -3, 3, 40, 3, brass).box(-4, 40, -3, 4, 43, 3, iron);
  s.box(-2, 40, 3, 2, 43, 4, fire).box(-3, 43, -2, 3, 44, 2, gold);
  return s;
}
