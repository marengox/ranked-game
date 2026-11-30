// Tidecaller Trident (mainHand, epic): the Kraken's trophy, voxel version. A tall pearl-steel trident (taller than the player's
// head) with a dark teal shaft, a sea-green tentacle (the boss's own skin, pink suckers) wrapped round it, a crust of pink and
// orange coral round the collar and the roots of the tines, and the Kraken's amber eye set in the fork, looking forward (+z).
// Held upright in the right fist, butt on the ground (the fist is 14 voxels up). Same ramps as src/assets/items/kraken-trident.js.
const RAMPS = {
  pearl: ['#f4fffa', '#b4efdc', '#6cc0b4', '#38848c', '#0a2c34'],     // tines: pale sea steel
  shaft: ['#58b8a8', '#1f7c80', '#18606a', '#10424e', '#04181e'],      // shaft: deep teal
  tent: ['#c4f4de', '#62d0ae', '#40a898', '#2a7a80', '#082a30'],       // the Kraken's tentacle
  coral: ['#ffe4ec', '#f4a0b8', '#d8688c', '#9c3c60', '#3a1020'],      // pink coral
  coral2: ['#ffe2bc', '#ffa070', '#e0644a', '#a03a30', '#380c0c'],    // orange coral
  iris: ['#fff2a8', '#ffb838', '#e08a1c', '#a05010', '#2e1604'],       // the Kraken's eye
  sclera: ['#ffffff', '#eef6f4', '#c4d8d6', '#8aa8aa', '#2a4046'],
};
const SUCKER = '#f4a0b8', PEARL = '#ffffff', PUPIL = '#0c0c18';

// The grid: the shaft is the 3 x 3 column of cells x 10..12, z 5..7 (centre CX, CZ). v = height above the fist (the grip).
const W = 23, H = 62, D = 13, CX = 11.5, CZ = 6.5, GY = 15;
const Y = (v) => GY + v;

// the 8 cells of the shaft's surface ring, in order round it
const RING = [[1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1]];

function build(kit) {
  const g = kit.grid(W, H, D), { fill, paint, Box, Cyl } = kit;
  const z0 = CZ - 1.5, z1 = CZ + 1.5; // the fork is 3 voxels thick
  // shaft with a pointed butt
  fill(g, 'shaft', Box(CX - 1.5, Y(-6), z0, CX + 1.5, Y(23), z1));
  fill(g, 'shaft', Box(CX - 0.5, Y(-8), CZ - 0.5, CX + 0.5, Y(-6), CZ + 0.5));
  // the tentacle wraps the shaft in bands of 6 of the 8 surface cells, the gap turning a quarter each band
  for (let band = 0; band < 5; band++) {
    const v0 = -4 + band * 4, gap = band * 2 % 8;
    for (let v = v0; v < v0 + 2; v++) for (let i = 0; i < 8; i++) {
      if (i === gap || i === (gap + 1) % 8) continue;
      const [dx, dz] = RING[i];
      paint(g, [[Math.floor(CX + dx), Y(v), Math.floor(CZ + dz), 'tent']]);
    }
  }
  for (const [v, i] of [[-3, 1], [1, 3], [5, 5]]) { const [dx, dz] = RING[i]; paint(g, [[Math.floor(CX + dx), Y(v), Math.floor(CZ + dz), SUCKER]]); } // pink suckers on the tentacle
  // the fork: a crossbar, two outer tines with a barb each and a taller middle tine, each tapering to a point
  fill(g, 'pearl', Box(CX - 8.5, Y(21), z0, CX + 8.5, Y(25), z1));
  for (const s of [-1, 1]) {
    const x = (a, b) => (s < 0 ? [CX - b, CX - a] : [CX + a, CX + b]);
    const [a0, a1] = x(5.5, 8.5), [b0, b1] = x(6.5, 7.5), [c0, c1] = x(8.5, 9.5);
    fill(g, 'pearl', Box(a0, Y(25), z0, a1, Y(35), z1));         // outer tine
    fill(g, 'pearl', Box(b0, Y(35), z0 + 1, b1, Y(38), z1 - 1)); // its point
    fill(g, 'pearl', Box(c0, Y(29), z0, c1, Y(32), z1));         // outward barb
  }
  fill(g, 'pearl', Box(CX - 1.5, Y(25), z0, CX + 1.5, Y(41), z1));             // middle tine
  fill(g, 'pearl', Box(CX - 0.5, Y(41), CZ - 0.5, CX + 0.5, Y(45), CZ + 0.5)); // its point
  // coral crust: little stacks of blocks round the collar and the roots of the tines (pink and orange)
  const blk = (x, v, z, w, h, m) => fill(g, m, Box(CX + x - w / 2, Y(v), CZ + z - w / 2, CX + x + w / 2, Y(v + h), CZ + z + w / 2));
  blk(-7, 20.5, 0, 4, 4, 'coral'); blk(7, 20.5, 0, 4, 4, 'coral2');
  blk(0, 14, 2, 3, 4, 'coral');
  // the Kraken's eye on the middle of the crossbar: a 7 x 7 pearl plate one voxel proud, the eye painted flat on it
  // (white of the eye, amber iris, black pupil, a glint): colour only, so it costs few triangles
  const ez = z1, ey = Y(21);
  fill(g, 'pearl', Box(CX - 3.5, ey, ez, CX + 3.5, ey + 7, ez + 1));
  fill(g, 'sclera', Box(CX - 3.5, ey + 1, ez, CX + 3.5, ey + 6, ez + 1));
  fill(g, 'sclera', Box(CX - 2.5, ey, ez, CX + 2.5, ey + 7, ez + 1));
  fill(g, 'iris', Box(CX - 2.5, ey + 1, ez, CX + 2.5, ey + 6, ez + 1));
  fill(g, PUPIL, Box(CX - 1, ey + 2, ez, CX + 1, ey + 5, ez + 1));
  paint(g, [[Math.floor(CX) - 1, Math.floor(ey) + 4, Math.floor(ez), PEARL]]);
  return g;
}

export default {
  id: 'kraken-trident',
  ramps: RAMPS,
  held: { model: build, grip: [CX, GY, CZ], rotate: [0.15, 0, 0.3] }, // leans out and forward so the fork clears the head
};
