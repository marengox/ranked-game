import { sculpt, hash } from '../../home/art/lib/furniture-b.js';
import { foot, slab, edge, brass, gold, iron, mint, course } from './court.js';

// Keep clearances and snow caps in world space independent of the artwork.
export const graves = [
  ['obelisk', -7.6, -3.0, 0.1, 1.1], ['tomb', -7.2, -0.3, -0.15, 0.95], ['cross', -8.1, 1.4, 0.2, 1.0],
  ['cross', 5.9, -2.6, -0.15, 1.05], ['tomb', 6.6, 0.0, 0.2, 1.0], ['tomb', 7.5, 2.0, -0.3, 0.85],
  ['tomb', -3.1, -7.2, 0.1, 0.9], ['cross', 3.3, -7.3, -0.1, 0.95],
];
export const lanternSpots = [[-6.6, -5.0], [6.6, -5.0], [-4.3, -8.0], [4.3, -8.0]];

const marble = '#a69bb7', pale = '#d0bfd3';
export function grave(kind) {
  const s = sculpt(-9, 0, -7, 9, 36, 7);
  s.box(-7, 0, -5, 7, 2, 5, foot).box(-7, 2, -5, 7, 3, 5, edge).box(-6, 3, -4, 6, 4, 4, slab);
  if (kind === 'tomb') {
    s.box(-6, 4, -2, 6, 11, 3, marble).box(-5, 11, -2, 5, 13, 3, marble);
    s.box(-4, 13, -2, 4, 14, 3, pale);
    s.box(-4, 4, 2, 4, 10, 3, slab).box(-3, 10, 2, 3, 12, 3, slab);
    for (const y of [5, 7]) s.box(-2, y, 2, 2, y + 1, 3, foot);
    s.box(-1, 9, 2, 1, 11, 3, mint);
  } else if (kind === 'cross') {
    s.box(-2, 4, -2, 2, 27, 2, marble).box(-8, 17, -2, 8, 21, 2, marble);
    for (const x of [-8, 6]) s.box(x, 16, -2, x + 2, 22, 2, pale);
    s.box(-3, 25, -2, 3, 27, 2, pale).box(-3, 16, 2, 3, 22, 3, edge);
    s.box(-2, 17, 3, 2, 21, 4, brass).box(-1, 18, 4, 1, 20, 5, gold);
    s.box(-3, 4, -3, 3, 7, 3, marble);
  } else {
    course(s, 7, 3, 4, 1, marble);
    course(s, 5, 2, 5, 4, slab);
    course(s, 5, 2, 9, 1, brass);
    course(s, 4, 2, 10, 12, edge);
    course(s, 3, 2, 22, 8, marble);
    course(s, 3, 2, 30, 1, gold);
    course(s, 2, 1, 31, 2, brass);
    s.box(-2, 10, 4, 2, 22, 5, foot).box(-1, 14, 5, 1, 20, 6, mint);
  }
  // A handful of violet windflowers tucked into the same footprint.
  for (let i = 0; i < 7; i++) {
    const x = i - 7, h = Math.floor(hash(i, 9) * 4) + 3;
    s.box(x, 0, 4, x + 1, h, 6, i % 2 ? '#36605a' : '#539577');
    if (i % 2) s.dot(x, h, 5, '#d888d6');
  }
  return s;
}

export function lantern() {
  const s = sculpt(-6, 0, -6, 14, 45, 6);
  course(s, 5, 2, 0, 2, foot);
  course(s, 4, 1, 2, 2, slab);
  course(s, 3, 1, 4, 4, iron);
  s.box(-1, 8, -1, 1, 43, 1, iron);
  for (const y of [7, 12, 31, 40]) course(s, 2, 1, y, 1, brass);
  s.box(0, 42, -1, 8, 44, 1, iron).box(6, 39, -1, 8, 44, 1, gold);
  for (const [r, y, h, c] of [[4, 30, 1, brass], [4, 38, 1, iron], [5, 39, 1, brass], [4, 40, 1, iron], [2, 41, 1, iron]]) {
    s.box(7 - r, y, -r, 7 + r, y + h, r, c);
  }
  for (const x of [3, 10]) for (const z of [-4, 3]) s.box(x, 31, z, x + 1, 38, z + 1, iron);
  const glow = sculpt(4, 31, -3, 10, 38, 3);
  glow.box(4, 31, -3, 10, 38, 3, '#ffab32').box(5, 32, -3, 9, 37, 3, '#ffe298');
  glow.box(6, 33, -3, 8, 36, 3, '#fffce0');
  return { post: s, glow };
}

export function votive() {
  const s = sculpt(-3, 0, -3, 3, 10, 3);
  course(s, 3, 2, 0, 1, brass);
  course(s, 2, 1, 1, 8, '#e5bc86');
  course(s, 2, 1, 6, 3, '#fff0c0');
  s.dot(0, 5, 1, '#fff0c0').dot(0, 9, 0, iron);
  return s;
}

export function rail() {
  const s = sculpt(-32, 0, -2, 32, 20, 2);
  s.box(-32, 3, -1, 32, 5, 1, iron).box(-32, 12, -1, 32, 13, 1, iron);
  for (let x = -30; x < 32; x += 5) {
    s.box(x, 0, -1, x + 1, 19, 1, iron).box(x - 1, 15, -1, x + 2, 17, 1, iron);
    if (!(x % 3)) s.box(x, 17, -1, x + 1, 19, 1, brass);
  }
  return s;
}

export function ivy() {
  const s = sculpt(-8, -28, 0, 8, 1, 5);
  for (let i = -6; i <= 6; i += 3) {
    const len = 7 + Math.floor(hash(i) * 20);
    s.box(i, -len, 0, i + 1, 1, 2, '#213749');
    for (let j = 1; j < len; j += 3) {
      const x = i + (j % 2 ? -1 : 0), z = j % 2 + 1;
      s.box(x, -j - 2, z, x + 2, -j, z + 2, hash(i, j) < 0.5 ? '#397267' : '#405669');
      if (hash(j, i) < 0.3) s.dot(x, -j, z + 2, '#7ab894');
    }
  }
  return s;
}
