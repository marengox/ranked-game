// Gatekeeper's Keyblade (main hand, epic): the Gatekeeper's key as a sword. Blue-grey portcullis iron, his gold keys and the
// orange of his lantern eyes (the 2D art's palette). A gold ring bow for a pommel, a dark grip, a winged gold guard with a lantern
// gem, a long iron blade with a fuller, and a gold key bit with three teeth at the top. Drawn upright (+y), gripped at the handle;
// the bit points away from the body (the right hand is -x, a grid's low x), and the whole key leans outward a little.
const RAMPS = {
  ironL: ['#c0c6dc', '#8086a0', '#656b84', '#474c64', '#0a0a16'],
  ironD: ['#6a708a', '#474c64', '#383c52', '#272a3c', '#06060c'],
  keyGold: ['#fff6b8', '#f2c94c', '#d09c2a', '#9a6a14', '#2e1d06'],
  lantern: ['#fff8d0', '#ffd04a', '#f0a020', '#b06008', '#301604'],
};
const W = 22, H = 60, D = 7, CX = 11, GRIP_Y = 12;

function build(kit) {
  const g = kit.grid(W, H, D), { fill, Box } = kit;
  // the bow: a square gold ring hanging under the fist (blocks mesh cheaply)
  fill(g, 'keyGold', Box(CX - 3, 2, 2, CX + 3, 9, 5));
  fill(g, 0, Box(CX - 1, 4, 0, CX + 1, 7, D));
  // grip
  fill(g, 'ironD', Box(CX - 1, 9, 2, CX + 3, 19, 5));
  // the winged guard: wings only on the outer side (low x); on the inner side it stops at the fist, so it never cuts through the body
  fill(g, 'keyGold', Box(CX - 5, 18, 1, CX + 3, 23, 6));
  fill(g, 'keyGold', Box(CX - 8, 20, 1, CX - 4, 25, 6));
  fill(g, 'keyGold', Box(CX - 11, 22, 1, CX - 7, 27, 6));
  // the lantern gem in the middle of the guard, proud on both faces
  fill(g, 'lantern', Box(CX - 2, 18.5, 0.5, CX + 2, 23.5, 6.5));
  // the blade: five wide, three thick, a dark fuller down both faces
  fill(g, 'ironL', Box(CX - 3, 23, 2, CX + 2, 42, 5));
  fill(g, 'ironD', Box(CX - 1, 24, 4, CX + 1, 42, 5));
  fill(g, 'ironD', Box(CX - 1, 24, 2, CX + 1, 42, 3));
  // the key bit: a gold plate on the end of the shaft that sticks out to the left of it (low x, away from the body), its free
  // edge cut into three teeth by two deep slots, the way a key's bit is
  fill(g, 'keyGold', Box(CX - 3, 42, 1.5, CX + 2, 54, 5.5));
  fill(g, 'keyGold', Box(1, 44, 1.5, CX - 3, 54, 5.5));
  fill(g, 0, Box(0, 46, 0, 6, 48.5, D));        // first slot
  fill(g, 0, Box(0, 50.5, 0, 6, 52.5, D));      // second slot
  fill(g, 'keyGold', Box(CX - 2, 54, 2, CX + 2, 56, 5)); fill(g, 'keyGold', Box(CX - 1, 56, 2, CX + 1, 58, 5));
  return g;
}

export default {
  id: 'gatekeeper-keyblade',
  ramps: RAMPS,
  held: { model: build, grip: [CX + 2.2, GRIP_Y, 3.5], rotate: [0, 0, 0.3] },
};
