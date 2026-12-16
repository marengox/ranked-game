// Gullhaven's livery: flax, verdigris and little brass sunbursts. Model
// coordinates are character voxels, water or hoof line at y=0, +Z forward.
import { sculpt, assemble } from '../../home/art/lib/furniture-b.js';

const gold = '#fabc50', flax = '#ffe6af', teal = '#137a80', lagoon = '#49c2b0';
const chestnut = '#994e33', bay = '#b9643d', sienna = '#733629', hide = '#492936';
const ink = '#2c2430', honey = '#da9049', bronze = '#ae6234';

export function horse() {
  const body = sculpt(-13, 15, -23, 13, 37, 22);
  // Tucked belly, rounded quarters and shoulders; leave room for the boots.
  body.box(-7, 17, -18, 7, 31, 18, chestnut)
    .box(-8, 19, -17, 8, 29, 17, bay)
    .box(-6, 16, -13, 6, 19, 16, sienna)
    .box(-7, 21, -21, 7, 31, -13, chestnut)
    .box(-6, 24, -19, 6, 33, -10, bay)
    .box(-6, 19, 16, 6, 30, 20, chestnut);
  // Saddle cloth with a stepped edge, gilt studs and two russet cantle bags.
  body.box(-9, 22, -11, 9, 32, 8, teal)
    .box(-9, 21, -10, 9, 23, 7, gold)
    .box(-9, 19, -8, 9, 21, -5, lagoon)
    .box(-9, 24, -9, 9, 26, -5, lagoon)
    .box(-9, 16, 4, 9, 32, 6, hide)
    .box(-7, 30, -7, 7, 34, 7, hide)
    .box(-6, 31, -7, 6, 36, -5, bronze)
    .box(-6, 32, 5, 6, 36, 7, bronze)
    .box(-10, 23, -17, 10, 31, -10, sienna)
    .box(-11, 27, -17, 11, 31, -10, bronze)
    .box(-11, 26, -15, 11, 29, -13, gold);
  // White blaze, rose ears, flaxen mane falling over one side of the neck.
  const head = sculpt(-8, 24, 8, 8, 56, 36);
  head.box(-5, 25, 10, 5, 37, 20, chestnut)
    .box(-5, 32, 13, 5, 44, 23, bay)
    .box(-6, 38, 17, 6, 48, 28, bay)
    .box(-5, 36, 22, 5, 45, 31, chestnut)
    .box(-5, 33, 28, 5, 41, 35, sienna)
    .box(-4, 35, 33, 4, 40, 36, '#d28c70')
    .box(-2, 42, 25, 2, 48, 29, flax)
    .box(-1, 40, 28, 1, 45, 32, flax)
    .box(-3, 30, 8, 3, 37, 12, honey)
    .box(-3, 35, 10, 3, 44, 15, gold)
    .box(-3, 40, 13, 3, 48, 19, flax)
    .box(-4, 46, 16, 4, 50, 24, flax)
    .box(-2, 47, 23, 3, 49, 27, gold)
    .box(-6, 35, 28, 6, 43, 30, hide)
    .box(-5, 34, 18, -3, 47, 21, gold)
    .box(-6, 35, 12, -4, 44, 16, flax);
  for (const x of [-5, 2]) {
    head.box(x, 47, 19, x + 3, 52, 23, chestnut)
      .box(x, 52, 19, x + 2, 54, 22, sienna)
      .box(x + 1, 49, 22, x + 2, 52, 23, '#ffa17c');
  }
  for (const x of [-7, 5]) {
    head.box(x, 41, 24, x + 2, 44, 27, ink)
      .box(x, 43, 26, x + 2, 44, 27, '#fff9d6')
      .box(x, 38, 21, x + 2, 47, 23, hide)
      .box(x, 37, 19, x + 2, 39, 29, hide)
      .box(x, 37, 20, x + 2, 40, 23, gold)
      .box(x, 37, 8, x + 2, 38, 20, sienna);
  }
  for (const x of [-4, 2]) head.box(x, 37, 35, x + 2, 39, 36, ink);

  const tail = sculpt(-4, 5, -32, 4, 32, -19);
  tail.box(-3, 24, -26, 3, 31, -19, gold)
    .box(-3, 13, -30, 3, 27, -24, honey)
    .box(-3, 10, -31, 2, 24, -28, gold)
    .box(-2, 6, -32, 3, 15, -27, flax)
    .box(-2, 21, -29, 3, 28, -26, flax);
  const parts = {
    saddle: { s: body },
    muzzle: { s: head, pivot: [0, 29, 15] },
    tail: { s: tail, pivot: [0, 28, -20] },
  };
  for (const [name, x, z] of [
    ['foreLeft', 5, 14], ['foreRight', -5, 14],
    ['hindLeft', 5, -15], ['hindRight', -5, -15],
  ]) {
    const leg = sculpt(x - 4, 0, z - 4, x + 4, 23, z + 5);
    leg.box(x - 3, 10, z - 3, x + 3, 22, z + 3, chestnut)
      .box(x - 2, 5, z - 2, x + 2, 12, z + 2, sienna)
      .box(x - 2, 3, z - 2, x + 2, x * z > 0 ? 9 : 6, z + 2, flax)
      .box(x - 3, 0, z - 3, x + 3, 3, z + 4, ink);
    parts[name] = { s: leg, pivot: [x, 20, z] };
  }
  return assemble([0, 0], parts);
}

export function skiff() {
  // Clinker-built sides, with a low stern and a rising stem. Each row is
  // [aft, forward, beam radius, sheer lift] in voxels.
  const hull = sculpt(-20, -6, -38, 20, 20, 40);
  for (const [aft, fore, w, rise] of [
    [-37, -33, 12, 2], [-33, -26, 15, 1], [-26, -17, 18, 0],
    [-17, 15, 20, 0], [15, 22, 18, 1], [22, 28, 15, 2],
    [28, 32, 12, 3], [32, 35, 9, 4], [35, 38, 6, 5], [38, 40, 3, 6],
  ]) {
    const rail = 10 + rise;
    hull.box(-w + 2, -5, aft, w - 2, 3, fore, bronze)
      .box(-w + 1, 3, aft, w - 1, rail, fore, honey)
      .box(-w, rail - 3, aft, w, rail, fore, teal)
      .box(-w, rail, aft, w, rail + 1, fore, flax);
    if (aft >= -33 && fore <= 22) hull.box(-w + 3, 2, aft, w - 3, rail + 1, fore, 0);
  }
  hull.box(-17, 9, -5, 17, 12, 5, honey)
    .box(-12, 9, -5, 12, 12, 5, teal)
    .box(-17, 8, -24, 17, 10, -18, bronze)
    .box(-12, 10, -24, -2, 15, -18, teal)
    .box(-8, 10, -24, -6, 15, -18, gold)
    .box(-2, 13, 24, 2, 15, 35, teal)
    .box(-6, 13, 27, 6, 15, 31, teal)
    .box(-2, 15, 27, 2, 16, 31, gold)
    .box(-2, 15, 35, 2, 19, 40, bronze);
  const parts = { hull: { s: hull } };
  for (const [name, side] of [['oarLeft', 1], ['oarRight', -1]]) {
    const blade = sculpt(-54, 9, 3, 54, 17, 13);
    function shaft(a, b, r, colour) {
      blade.box(side > 0 ? a : -b, 13, 7 - r, side > 0 ? b : -a, 15, 7 + r, colour);
    }
    shaft(8, 50, 1, honey);
    shaft(8, 13, 1, sienna);
    shaft(39, 53, 4, bronze);
    shaft(44, 46, 4, flax);
    shaft(49, 53, 4, teal);
    const x = side * 18;
    hull.box(x - 2, 10, 5, x + 2, 14, 9, gold);
    parts[name] = { s: blade, pivot: [x, 14, 7] };
  }
  return assemble([0, 0], parts);
}

export function wake() {
  // Broken bands leave the terrain's painted ripples visible between them.
  const foam = sculpt(-30, 0, -12, 30, 4, 13);
  for (const side of [-1, 1]) {
    for (const [x, z, r, h] of [[20, 9, 4, 1], [22, 3, 2, 2], [24, -3, 4, 1], [28, -10, 2, 1]]) {
      foam.box(x * side - 1, 0, z - r, x * side + 1, h, z + r, h === 2 ? '#edfff3' : '#bcf0ed');
    }
  }
  return assemble([0, 0], { foam: { s: foam } });
}
