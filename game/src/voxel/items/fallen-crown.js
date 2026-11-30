// Crown of the Fallen King (head, epic): the Crown boss's trophy, voxel version. A heavy gold crown gone dull: an octagonal
// band round an ash-red velvet cap that bulges between six tall points (the front one tallest, one snapped off), a big ruby with a
// crack through it on the band, a crack in the band with molten orange still glowing in it, and two drips of lava
// hanging from the rim that stretch and shrink as they cool, as on the boss. The band and points are an attached model on the
// crown anchor; the velvet cap is painted into the head. It hides the crown of the hair (the sideburns and the nape stay).
// Same ramps as src/assets/items/fallen-crown.js.
const RAMPS = {
  oldgold: ['#ffe9a0', '#e0b43c', '#b0801c', '#704a0c', '#241404'],  // tarnished gold
  tarnish: ['#a08850', '#74602c', '#58461e', '#3a2c10', '#1a1204'],
  velvet: ['#c0607a', '#8a3048', '#6a2038', '#461430', '#16060e'],
  ruby: ['#ffd0d6', '#ff3050', '#c81234', '#860a22', '#2a0410'],
  rubyd: ['#a08088', '#6a2030', '#561828', '#3a0e1a', '#14040a'],
};
const MOLTEN = '#ffb43a', MOLTEN_H = '#fff0a0', MOLTEN_D = '#e0501a', CRACK = '#1a0c04';

// The crown grid: 29 x 24 x 29. The ring is centred on cell (14, 14) in x and z: x = 14 is the face's centre line, z cell 14 is
// model z 0..1 (the skull's centre). Rows gy 2..5 are the band (model y 40..43), the velvet cap shows below it, the points rise from gy 6; the anchor (the top of
// the skull, y = 44) is at gy = 6.
const W = 29, H = 24, D = 29, C = 14;
const AT = [14.5, 6, 14];
// the ring: a rectangle two cells thick round the skull (x 10..11 each side, z 9..10), corners clipped by one cell
const inBox = (dx, dz, hx, hz) => Math.abs(dx) <= hx && Math.abs(dz) <= hz;
const ring = (dx, dz) => inBox(dx, dz, 11, 10) && !inBox(dx, dz, 9, 8) && !(Math.abs(dx) === 11 && Math.abs(dz) === 10);
// the six points on the middle line of the ring (the front left is left free for the crack): [dx, dz, height, snapped]
const POINTS = [[0, 10, 13], [7, 10, 8], [11, 0, 10], [-11, 0, 8], [7, -10, 11], [-7, -10, 5, true]];

function crown(kit) {
  const g = kit.grid(W, H, D), { fill, paint, Box } = kit;
  const cell = (test) => (x, y, z) => test(Math.floor(x) - C, Math.floor(y), Math.floor(z) - C);
  fill(g, 'oldgold', cell((dx, y, dz) => y >= 2 && y <= 5 && ring(dx, dz)));
  // points: flat triangular plates standing on the ring, two cells thick like the ring, 5 wide at the foot, 3, then 1 at the tip;
  // the snapped one ends in a ragged break. Plates on the front and back walls run along x, those on the side walls along z.
  POINTS.forEach(([dx, dz, h, snapped], i) => {
    const mat = i % 2 ? 'tarnish' : 'oldgold', side = Math.abs(dx) === 11, x0 = C + dx, z0 = C + dz, t = h / 3;
    const plate = (hw, y0, y1, lo = -hw, hi = hw) => fill(g, mat, side
      ? Box(x0 - (dx > 0 ? 1 : 0), 6 + y0, z0 + lo, x0 + (dx > 0 ? 1 : 0) + 1, 6 + y1, z0 + hi + 1)
      : Box(x0 + lo, 6 + y0, z0 - (dz > 0 ? 1 : 0), x0 + hi + 1, 6 + y1, z0 + (dz > 0 ? 1 : 0) + 1));
    if (snapped) { plate(2, 0, 2); plate(2, 2, 3, 0, 2); plate(2, 3, 4, -2, -1); return; }
    plate(2, 0, Math.round(t)); plate(1, Math.round(t), Math.round(2 * t)); plate(0, Math.round(2 * t), Math.round(h));
  });
  // the big ruby on the front of the band (a diamond one voxel proud) with a crack through it, and two small ones
  const front = C + 10;
  const gem = (cx, cy, r, mat) => { for (let k = -r; k <= r; k++) fill(g, mat, Box(C + cx - (r - Math.abs(k)), cy + k, front + 1, C + cx + (r - Math.abs(k)) + 1, cy + k + 1, front + 2)); };
  gem(0, 3, 1, 'ruby');
  paint(g, [[C - 1, 3, front + 1, 'rubyd'], [C, 2, front + 1, 'rubyd'], [C, 4, front + 1, 'ruby']]);
  // the molten crack down the front of the band, left of the ruby
  paint(g, [[C - 6, 5, front, MOLTEN_D], [C - 6, 4, front, MOLTEN], [C - 5, 3, front, MOLTEN_H], [C - 5, 2, front, MOLTEN]]);
  return g;
}

// a drip of lava: a thin thread and a bead at the end, hanging from the top (the part's joint)
function drip(kit) {
  const g = kit.grid(3, 6, 3), { fill, Box } = kit;
  fill(g, MOLTEN_D, Box(1, 3, 1, 2, 6, 2));   // a thin thread from the band
  fill(g, MOLTEN, Box(0, 0, 0, 3, 3, 3));     // and a bead of lava at the end
  return g;
}

function head(kit) {
  // the velvet cap: the skull above the band's lower edge grown by 2, and a puff that bulges above the band between the points
  const g = kit.shell((x, y) => y + 23 > 38, 1.8, 'velvet');
  kit.fill(g, 'velvet', kit.Ell(13.5, 21, 12.5, 9.8, 4.2, 9));
  return g;
}

export default {
  id: 'fallen-crown',
  hides: { hair: 'top' },
  ramps: RAMPS,
  worn: { head },
  attached: {
    anchor: 'crown',
    at: AT,
    model: (kit) => ({
      parts: {
        crown: { grid: crown(kit), pivot: AT, at: [0, 0, 0] },
        dripA: { grid: drip(kit), pivot: [1.5, 6, 1.5], at: [10, -4, 10.5], parent: 'crown' },
        dripB: { grid: drip(kit), pivot: [1.5, 6, 1.5], at: [-12, -4, 2], parent: 'crown' },
      },
    }),
  },
  animate(parts, { time }) {
    parts.dripA.scale.y = 1 + 0.18 * Math.sin(time * 2.1);
    parts.dripB.scale.y = 1 + 0.18 * Math.sin(time * 1.7 + 2);
  },
};
