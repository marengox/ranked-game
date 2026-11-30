// Gilded Aegis (off hand, rare): a round gold shield strapped to the left forearm. A stepped gold rim with a dark groove inside it, an
// inset field with four raised spokes, a domed boss with a ruby (Gold rank colour, a spark of Challenger red). Seen from behind it
// shows its dark leather lining and the grip strap the fist closes on. The 3D version of src/assets/items/gilded-aegis.js (same
// palette and zones). Held in the left fist: the disc looks along +z, a little turned out, and stands just in front of the forearm.
const R = 8, C = 9;           // shield radius, and the centre of the disc in the grid (18 x 18)
const Z0 = 2;                  // the back of the disc (the handle fills z 0..2 so the fist closes on it)

function shield(kit) {
  const g = kit.grid(2 * C, 2 * C, 8), { Cyl, Box, fill } = kit;
  const disc = (r, z0, z1) => Cyl('z', C, C, r, Z0 + z0, Z0 + z1);
  const ring = (r0, r1, z0, z1) => kit.AND(disc(r1, z0, z1), kit.NOT(disc(r0, z0 - 1, z1 + 1)));
  // the back: leather lining, and the handle the fist closes on
  fill(g, 'lining', disc(R - 0.6, 0, 1));
  fill(g, 'strap', Box(C - 5, C - 5, 0, C - 3, C + 4, Z0 + 1));
  // the rim: stepped (full radius for 2 rows, one row narrower on top), then the dark groove, then the field
  fill(g, 'gold', disc(R, 1, 3));
  fill(g, 'gold', disc(R - 0.8, 3, 4));
  fill(g, 'rimHi', ring(R - 1.8, R - 0.8, 3, 4));   // the lit lip of the rim
  fill(g, 'groove', disc(R - 2, 1, 3));
  fill(g, 'gilt', disc(R - 3, 1, 3));
  // four spokes, raised one row above the field, from the boss to the rim
  fill(g, 'spoke', Box(C - 1, C - (R - 1.6), Z0 + 1, C + 1, C + (R - 1.6), Z0 + 4));
  fill(g, 'spoke', Box(C - (R - 1.6), C - 1, Z0 + 1, C + (R - 1.6), C + 1, Z0 + 4));
  // the boss: a two-step dome with the ruby on top
  fill(g, 'boss', disc(2.8, 1, 4));
  fill(g, 'boss', disc(2, 4, 5));
  fill(g, 'ruby', Box(C - 1, C - 1, Z0 + 5, C + 1, C + 1, Z0 + 6));
  fill(g, 'rubyHi', Box(C - 1, C, Z0 + 5, C, C + 1, Z0 + 6));
  return g;
}

export default {
  id: 'gilded-aegis',
  ramps: {
    gold: ['#fff3a6', '#f6d25a', '#d9a42c', '#a8741c', '#2e1d06'],     // rim
    rimHi: ['#fff6c0', '#fff3a6', '#f6d25a', '#d9a42c', '#2e1d06'],
    groove: ['#d9a42c', '#a8741c', '#8a5c14', '#6a420c', '#2e1d06'],
    gilt: ['#ffe58a', '#f0c040', '#d49a28', '#a8741c', '#2e1d06'],       // the field
    spoke: ['#f0c040', '#c28a20', '#a8741c', '#7a5010', '#2e1d06'],
    boss: ['#fff6c0', '#f6d25a', '#bd8420', '#8a5c14', '#2e1d06'],
    ruby: ['#ffc4ba', '#e8443a', '#b02a22', '#701510', '#2a0604'],
    rubyHi: ['#ffc4ba', '#ffc4ba', '#e8443a', '#b02a22', '#2a0604'],
    lining: ['#76503a', '#5e4030', '#4a3226', '#3a2518', '#140c08'],
    strap: ['#cf9a5a', '#a8703c', '#7a4a28', '#5a3418', '#1c1008'],
  },
  held: { model: shield, grip: [C - 4, C, 1], rotate: [0, 0.3, 0] },
};
