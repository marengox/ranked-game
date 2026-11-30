// Dragonwing Cloak (back, epic): the Dragon's trophy, voxel version. A pair of leathery wings (the boss's red-orange membrane between
// bone fingers, a hooked bone claw on each wrist) hinged on bone struts at the shoulder blades and rising taller than the head. The
// wings swing back and forth on the character's clock (a slow breath at rest, a flap on cheer, a flinch on hit, folded when
// defeated); at rest without motion they stand flat behind the shoulders and frame the body. Same ramps as
// src/assets/items/dragonwing-cloak.js.
const RAMPS = {
  wing: ['#ff9040', '#dc3e0e', '#aa280a', '#701404', '#240602'],     // membrane
  scale: ['#f07a30', '#b83210', '#8a2008', '#561004', '#1a0402'],    // scales
  bone: ['#fff6e0', '#e4cca6', '#b89a70', '#7a5e3c', '#241608'],
  hide: ['#a85a3a', '#7a2c14', '#5a1c0c', '#3c1006', '#120402'],
};

// ---- the wing (drawn for the character's left, +x; the right one is its mirror) ----
// Stylised on purpose: a bat wing made of curves costs a stair of quads at every step. So the membrane is one flat cell-thick plate whose
// top is a stepped arm rising to the wrist and falling to the tip (a bone painted flat along it, a claw standing proud on the wrist) and
// whose lower edge is five pointed fingers with notches between them; each finger has a bone line from the wrist down to its tip, painted flat (a near-vertical line that shifts a cell every few rows).
// Grid: x across (outward), y up, z: the membrane is one cell (MZ) thick.
const W = 24, H = 45, D = 10, MZ = 3;                                       // the strut runs from the membrane (z = MZ) forward to the body (z = 9)
const WRIST = [16, 36];                                                   // where the arm bends and the fingers start
const FINGERS = [[3, 6], [9, 1], [15, 4], [21, 16]];                       // [x of the finger's tip, its lowest row]
// the leading edge: up and out to the elbow, a flatter run to the wrist, then down the outer finger; in steps four cells wide
const top = (x) => (x <= 5 ? 16 + 2.4 * x : x <= 16 ? 28 + 0.75 * (x - 5) : 36 - 2.3 * (x - 16));
const topStep = (x) => Math.round(top(4 * Math.floor(x / 4) + 1));
const bottom = (x) => Math.min(...FINGERS.map(([c, low]) => low + 3 * Math.abs(x - c)));

function wingGrid(kit) {
  const g = kit.grid(W, H, D), { fill, Box } = kit;
  const col = (test) => (x, y, z) => test(Math.floor(x), Math.floor(y), Math.floor(z));
  fill(g, 'wing', col((x, y, z) => z === MZ && x >= 0 && x <= 22 && y >= bottom(x) && y < topStep(x)));
  // finger bones fan out from the wrist, painted flat (near-vertical lines that shift a cell every few rows)
  for (const [cx, low] of [FINGERS[1], FINGERS[3]]) fill(g, 'bone', col((x, y, z) => z === MZ && y >= low && y < WRIST[1] && x === Math.round(WRIST[0] + ((cx - WRIST[0]) * (WRIST[1] - 1 - y)) / (WRIST[1] - 1 - low))));
  // the arm: the stepped bone along the top, and a hooked claw on the wrist, standing proud
  fill(g, 'bone', col((x, y, z) => z === MZ && x >= 0 && x <= 22 && y >= topStep(x) - 1 && y < topStep(x) + 1));
  fill(g, 'bone', Box(15, 36, MZ - 1, 18, 40, MZ + 2));
  fill(g, 'bone', Box(0, 15, MZ, 2, 17, 10));                         // the strut: the wing's root, from the membrane to the shoulder blade
  return g;
}

function model(kit) {
  const wing = wingGrid(kit), right = kit.mirror(wing);
  // each wing hinges where its strut meets the back (z = 10 in the grid is the anchor plane), so a swing keeps it attached
  return {
    parts: {
      wingL: { grid: wing, pivot: [1.5, 16, 10], at: [5, 5, 0] },
      wingR: { grid: right, pivot: [W - 1.5, 16, 10], at: [-5, 5, 0] },
    },
  };
}

export default {
  id: 'dragonwing-cloak',
  ramps: RAMPS,
  attached: { anchor: 'back', model, at: [0, 0, 0] },
  // offsets from rest, every frame; not called under reduced motion (the wings then stand flat, which reads fine)
  animate(parts, { clip, k, time, energy }) {
    let sweep = 0.22 + 0.05 * Math.sin(time * 1.4), flutter = 0.02 * Math.sin(time * 2.1);
    if (clip === 'cheer') sweep = 0.22 + 0.4 * Math.sin(k * Math.PI * 6);
    else if (clip === 'attack') sweep = 0.22 - 0.22 * Math.sin(k * Math.PI);
    else if (clip === 'hit') sweep = 0.22 + 0.5 * Math.sin(k * Math.PI);
    else if (clip === 'defeated') sweep = 0.22 + 0.8 * Math.min(1, k * 1.5);
    parts.wingL.rotation.y = sweep; parts.wingR.rotation.y = -sweep;
    const tilt = 0.1; // the wings lean outward a little: a V behind the shoulders
    parts.wingL.rotation.z = -tilt + flutter; parts.wingR.rotation.z = tilt - flutter;
  },
};
