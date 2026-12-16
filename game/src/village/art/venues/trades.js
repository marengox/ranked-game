import { sculpt } from '../../../home/art/lib/furniture-b.js';

const plum = '#442637', oak = '#a35434', cider = '#c2743b', biscuit = '#e69a51', cream = '#fff1c7';
const brass = '#c77621', gold = '#ffb739', shine = '#ffec8f', red = '#d84233', bay = '#115366', mint = '#55b4a3';
const iron = '#26374b', steel = '#70899c', bright = '#c0dbe2';

// Each counter is thirteen courses high. Keep the game pieces within reach
// of the apron and the taller dressing at the back, clear of both lights.
export const stock = { guild, tavern, stable, library, market, forge };

function guild(b) {
  // Bills pinned to a race board, with wax seals and a chequered finish.
  b(-13, 13, -27, 13, 36, -24, plum);
  b(-12, 14, -24, 12, 35, -23, cider);
  for (let i = 0; i < 12; i++) {
    for (let j = 0; j < 2; j++) {
      const x = -12 + 2*i, y = 31 + 2*j;
      b(x, y, -23, x+2, y+2, -22, (i+j)%2 ? cream : bay);
    }
  }
  for (const x of [-10, -3, 4]) {
    const y = x === -3 ? 19 : 17;
    b(x, y, -23, x+6, y+10, -22, cream);
    b(x+2, y+9, -22, x+4, y+11, -21, gold);
    b(x+1, y+6, -22, x+5, y+7, -21, oak);
    b(x+1, y+4, -22, x+4, y+5, -21, oak);
    b(x+3, y+1, -22, x+5, y+3, -21, red);
  }
  // The circuit cup, hollow with two swept handles.
  b(-6, 13, -11, 6, 15, -1, plum);
  b(-4, 15, -10, 4, 16, -2, brass);
  b(-2, 16, -8, 2, 19, -4, gold);
  b(-4, 19, -10, 4, 22, -2, gold);
  b(-5, 21, -11, 5, 25, -1, shine);
  b(-4, 21, -10, 4, 25, -2, 0);
  for (const s of [-1, 1]) {
    const x = 7*s;
    b(x-1, 20, -7, x+1, 24, -5, gold);
    for (const h of [19, 23]) b(x-3, h, -7, x+3, h+1, -5, gold);
    b(x*2-3, 13, -10, x*2+3, 14, -4, brass);
    b(x*2-1, 14, -8, x*2+1, 27, -6, oak);
    for (let i = 0; i < 4; i++) {
      const u = x*2 + s*(1+2*i);
      b(u-1, 18+i, -8, u+1, 26-i, -6, i%2 ? shine : gold);
    }
  }
}

function tavern(b) {
  // The Bell & Barley's tuned brass pipes and the little oak keyboard.
  b(-13, 15, -27, 13, 35, -24, plum);
  for (let i = 0; i < 6; i++) {
    const x = -12 + i*4, h = 25 + 2*Math.abs(2-i);
    b(x, 16, -24, x+3, h, -20, brass);
    b(x+1, 17, -20, x+2, h, -19, gold);
    b(x, h, -25, x+4, h+2, -19, shine);
    b(x+1, h-2, -19, x+2, h-1, -18, plum);
    b(x, 13, -12, x+3, 15, -2, cream);
    if (i !== 2 && i !== 5) b(x+2, 15, -12, x+4, 16, -6, iron);
  }
  b(-13, 13, -12, 13, 14, -1, oak);
  for (const x of [-20, 17]) {
    b(x-3, 13, -10, x+3, 21, -4, cider);
    for (const y of [14, 19]) b(x-3, y, -10, x+3, y+1, -4, steel);
    b(x+3, 15, -8, x+6, 20, -6, gold);
    b(x+3, 16, -8, x+5, 19, -6, 0);
    b(x-3, 21, -10, x+3, 22, -4, shine);
    b(x-2, 21, -9, x+2, 23, -5, cream);
    b(x-2, 19, -5, x, 22, -3, cream);
  }
}

function stable(b) {
  // A chestnut pony peering over the manger, flaxen blaze and brass bit.
  b(-12, 0, -27, 7, 20, -13, oak);
  b(-10, 15, -21, 4, 30, -10, cider);
  b(-11, 21, -16, 5, 33, -6, cider);
  b(-10, 18, -9, 4, 26, -2, biscuit);
  b(-10, 17, -5, 4, 23, 0, '#80414a');
  b(-5, 22, -16, -1, 33, -2, cream);
  b(-6, 21, -5, 0, 23, 0, cream);
  b(-7, 20, -23, 1, 34, -16, plum);
  b(-10, 31, -17, 3, 35, -8, plum);
  b(-9, 29, -8, -4, 34, -5, plum);
  for (const x of [-10, 1]) {
    b(x, 31, -14, x+3, 38, -11, oak);
    b(x+1, 33, -11, x+2, 37, -10, biscuit);
    b(x, 26, -6, x+3, 29, -5, plum);
    b(x, 28, -5, x+1, 29, -4, cream);
    b(x, 19, -1, x+2, 21, 0, plum);
    b(x, 22, -14, x+3, 24, -2, bay);
    b(x, 22, -4, x+3, 25, -1, gold);
  }
  b(-11, 22, -3, 5, 24, -2, bay);
  for (const x of [-25, 10]) {
    b(x, 13, -13, x+13, 18, -1, gold);
    for (let i = 0; i < 6; i++) {
      b(x+2*i, 17, -12, x+2*i+1, 19+i%3, -2, i%2 ? biscuit : shine);
    }
    for (const i of [2, 9]) b(x+i, 13, -13, x+i+1, 19, -1, oak);
  }
}

function library(b, light) {
  // Leather-bound field notes with bright spine bands.
  const inks = [bay, red, '#735080', oak, '#399469'];
  for (const h of [15, 25]) {
    b(-13, h, -28, 13, h+2, -19, oak);
    for (let i = 0; i < 8; i++) {
      const x = -12 + i*3, y = h+2;
      b(x, y, -26, x+3, y+6+i%3, -20, inks[(h+i)%5]);
      b(x, y+1, -20, x+3, y+2, -19, gold);
    }
  }
  for (const s of [-1, 1]) {
    const x = s * 18;
    b(x-3, 13, -9, x+3, 14, -3, brass);
    b(x-1, 14, -7, x+1, 21, -5, cream);
    light(x-1, 21, -7, x+1, 23, -5, gold);
    light(x, 23, -7, x+1, 24, -6, shine);
  }
  // Open folio on a tilted stand, ribbon spilling across the page.
  for (let i = 0; i < 5; i++) {
    const z = -3 - i*2, h = 14 + i;
    b(-12, 13, z, 12, h, z+2, plum);
    for (const x of [-11, 1]) {
      b(x, h, z, x+10, h+1, z+2, cream);
      if (i > 0 && i < 4) b(x+2, h, z, x+6+i, h+1, z+1, bay);
    }
    b(-1, h, z, 1, h+1, z+2, red);
  }
}

function market(b) {
  // Three slatted packing cases. A top layer peeks over each rim.
  for (const x of [-17, 0, 17]) {
    b(x-8, 13, -13, x+8, 15, -1, plum);
    for (const y of [15, 18]) b(x-8, y, -13, x+8, y+2, -1, cider);
    for (const u of [x-8, x+6]) b(u, 13, -13, u+2, 20, 0, biscuit);
    for (const dx of [-5, 0, 5]) for (const z of [-10, -5]) {
      const u = x+dx, h = 19 + (dx === 0 ? 1 : 0);
      if (x > 0) {
        b(u-1, h-1, z-1, u+1, h+5, z+1, '#ff8121');
        b(u-2, h+1, z-2, u+2, h+4, z+2, '#f96a1c');
        b(u-1, h+5, z-1, u+2, h+7, z+1, '#3a8e36');
      } else {
        const fruit = x < 0 ? red : '#bcd845';
        b(u-2, h, z-2, u+2, h+4, z+2, fruit);
        if (!x) b(u-1, h+4, z-1, u+1, h+6, z+1, fruit);
        const top = h + (x ? 4 : 6);
        b(u, top, z, u+1, top+2, z+1, oak);
        b(u-2, top, z, u, top+1, z+1, '#479644');
        b(u-1, h+2, z+1, u, h+3, z+2, shine);
      }
    }
  }
}

function forge(b, light) {
  // Hood, firebrick jambs and a bank of coals at the back.
  b(-14, 0, -27, 14, 38, -17, iron);
  b(-10, 14, -26, 10, 28, -16, plum);
  b(-12, 26, -27, 12, 29, -16, steel);
  b(-14, 13, -27, 14, 15, -14, steel);
  for (let i = -4; i <= 4; i++) {
    const h = 20 + Math.abs(i)%3*2;
    light(i*2-1, 15, -16, i*2+1, h, -15, '#fe6220');
    light(i*2-1, 15, -15, i*2+1, h-3, -14, gold);
  }
  // Broad horn, pinched waist, polished face and a hot billet.
  b(-10, 13, -12, 8, 15, -2, iron);
  b(-7, 15, -11, 5, 17, -3, steel);
  b(-5, 17, -10, 3, 21, -4, iron);
  b(-8, 20, -11, 6, 22, -3, steel);
  b(-11, 22, -12, 9, 25, -2, iron);
  b(-11, 25, -12, 9, 26, -2, bright);
  for (let i = 0; i < 4; i++) b(9+2*i, 22+i, -11+i, 11+2*i, 26, -3-i, steel);
  light(-8, 26, -9, 3, 28, -5, '#ff9327');
  light(-6, 28, -9, 1, 29, -5, shine);
}

// Full-size character voxels for Gullhaven's small, freestanding float rack.
export function fishingRack() {
  const rack = sculpt(-12, 0, -12, 12, 76, 12), b = rack.box;
  b(-11, 0, -10, 11, 4, 10, plum);
  b(-10, 4, -9, 10, 19, 9, oak);
  for (const y of [5, 15]) b(-11, y, -10, 11, y+2, 10, brass);
  b(-11, 19, -10, 11, 22, 10, biscuit);
  b(-8, 19, -7, 8, 22, 7, plum);
  // A fishing pole bent toward the bright, cork-tipped float.
  b(-7, 22, -3, -4, 56, 0, biscuit);
  b(-8, 23, -4, -3, 34, 1, bay);
  b(-7, 32, 1, -1, 38, 5, iron);
  b(-6, 33, 5, -2, 37, 6, gold);
  for (let i = 0; i < 6; i++) {
    b(-7+2*i, 55+3*i, -3, -3+2*i, 59+3*i, 0, i%2 ? gold : biscuit);
  }
  b(6, 44, -2, 7, 73, -1, cream);
  b(5, 32, -3, 8, 45, 0, gold);
  b(3, 35, -5, 10, 43, 2, red);
  b(3, 36, -5, 10, 39, 2, cream);
  // A little enamel sail on the shore-facing plank.
  b(-9, 4, 10, 9, 19, 11, bay);
  b(-5, 6, 11, 5, 8, 12, gold);
  b(-7, 8, 11, 7, 9, 12, gold);
  for (let i = 0; i < 6; i++) b(-6+i, 10+i, 11, 0, 11+i, 12, cream);
  b(1, 10, 11, 4, 14, 12, mint);
  return rack;
}
