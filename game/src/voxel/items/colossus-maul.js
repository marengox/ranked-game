// Colossus Maul (main hand, epic): a chunk of the Colossus on a frozen handle. The head is a block of the giant's blue ice with grey
// rock ends, a snow cap, a glowing cyan crack on both faces, ice spikes and the icicles of his beard; the haft is wood under a skin
// of frost. Palette from the 2D art (the Colossus's ice, frost, rock and cyan eyes). Held low and carried out and forward, so the
// big head stays clear of the face: the model is turned outward (z) and forward (x) about the fist.
const RAMPS = {
  ice: ['#a8dcf6', '#5aa4d8', '#4282c0', '#2e62a0', '#0a1c44'],
  iceD: ['#7cc0ec', '#4282c0', '#3468a8', '#264c88', '#0a1c44'],
  frost: ['#ffffff', '#e4f8ff', '#b8e6fa', '#88c4e8', '#0e2850'],
  rock: ['#b4b0c0', '#7e7a92', '#625e78', '#48445c', '#14121e'],
  cyan: ['#ffffff', '#b6fbff', '#7ff6ff', '#3cc4e0', '#0a1a40'],
};
const W = 24, H = 52, D = 12, CX = 12, CZ = 6;
const GRIP_Y = 6;
const X0 = 5, X1 = 19, HY0 = 25, HY1 = 36, HZ0 = 1, HZ1 = 11; // the head block: 14 wide, 11 tall, 10 deep

function build(kit) {
  const g = kit.grid(W, H, D), { fill, paint, Box } = kit;
  // haft: frosted wood, 3 x 3, with a lighter band every few voxels, and a pommel icicle
  fill(g, 'iceD', Box(CX - 1.5, 3, CZ - 1.5, CX + 1.5, HY0 + 1, CZ + 1.5));
  for (const y of [8, 15]) fill(g, 'frost', Box(CX - 1.5, y, CZ - 1.5, CX + 1.5, y + 2, CZ + 1.5));
  fill(g, 'ice', Box(CX - 1.5, 1, CZ - 1.5, CX + 1.5, 3, CZ + 1.5));
  fill(g, 'frost', Box(CX - 0.5, 0, CZ - 0.5, CX + 0.5, 1, CZ + 0.5));
  // the head: a chipped block of ice (the four edges along its depth cut by one voxel, so the faces have chamfered corners)
  const [a, b, c, d, e, f] = [X0, HY0, HZ0, X1, HY1, HZ1];
  fill(g, 'ice', Box(a + 1, b, c, d - 1, e, f)); fill(g, 'ice', Box(a, b + 1, c, d, e - 1, f));
  // rock ends, three voxels each, banded with a darker course
  for (const [x0, x1] of [[a, a + 3], [d - 3, d]]) { fill(g, 'rock', Box(x0, b + 1, c + 1, x1, e - 1, f - 1)); }
  // the snow cap: it covers the top and drips over the front and back faces in ragged teeth, two long and one short
  fill(g, 'frost', Box(a + 2, e - 2, c + 1, d - 2, e, f - 1));
  for (const [x0, len] of [[a + 3, 4], [a + 6, 2], [a + 9, 4]]) {
    fill(g, 'frost', Box(x0, e - len, f - 1, x0 + 2, e - 2, f));
    fill(g, 'frost', Box(x0, e - len, c, x0 + 2, e - 2, c + 1));
  }
  // the glowing crack, front and back: a zigzag two voxels wide down the middle of the face, from the cap to the foot
  const crack = [[11, 30], [12, 30], [12, 29], [13, 29], [13, 28], [12, 28], [12, 27], [11, 27], [11, 26], [12, 26], [12, 25]];
  paint(g, crack.map(([x, y]) => [x, y, f - 1, 'cyan']));
  paint(g, crack.map(([x, y]) => [W - 1 - x, y, c, 'cyan']));
    // a crown of ice spikes on top: the middle one tallest, a two-voxel pillar stepping to a point; two shorter at the corners
  for (const [x, hgt] of [[a + 1, 4], [CX - 1, 8], [d - 3, 4]]) {
    fill(g, 'frost', Box(x, e, c + 4, x + 2, e + hgt - 2, c + 6));
    fill(g, 'frost', Box(x + 0.5, e + hgt - 2, c + 4.5, x + 1.5, e + hgt, c + 5.5));
  }
  // the beard: icicles hanging under the front of the head, clear of the haft, long at the ends and shorter inside
  for (const [x, len] of [[a + 1, 8], [a + 4, 5], [d - 6, 5], [d - 3, 8]]) {
    fill(g, 'frost', Box(x, b - len + 2, f - 4, x + 2, b, f - 2));
    fill(g, 'frost', Box(x + 0.5, b - len, f - 3.5, x + 1.5, b - len + 2, f - 2.5));
  }
  return g;
}

export default {
  id: 'colossus-maul',
  ramps: RAMPS,
  held: { model: build, grip: [CX + 1.5, GRIP_Y, CZ], rotate: [0.4, 0, 0.7] },
};
