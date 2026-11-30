// Shroud of Echoes (back, epic): the Echo's ghostly cloak. Lavender wraith cloth that fades paler toward the hem; the hem is a
// sound wave (a zigzag whose swing follows a bell envelope, tall in the middle and dying away at the edges) and the cloth repeats it as
// bands. From behind: a green core with an echo ring on the back; two tall mint crystals stand at the shoulders (the Echo's horns). From the
// front the shroud shows as a lavender mantle over the shoulders and a pale chain with a green gem at the throat (his eyes).
// The cloak is three chained segments that sway and lag like the demo cape.
import { sides } from '../rig/kit.js';

const RAMPS = {
  deep: ['#a48ee8', '#7a62cc', '#6450b0', '#4c3c90', '#120a30'],
  mid: ['#cdbcfa', '#a892ee', '#8f7ad6', '#7260b8', '#120a30'],
  pale: ['#ffffff', '#e8e0fd', '#cfc2f5', '#aa9adc', '#25134c'],
  eye: ['#f0fff6', '#8cffc0', '#46dc98', '#1fa070', '#062a1c'],
};
const W = 40, CX = 20;
// The cloak leans back as it falls (0.2 voxel back per voxel down), so it clears a belt that stands off the tunic. The slant is
// drawn into the grids, row by row, because the rest pose has no animation (reduced motion). S = the room for it in depth.
const S = 6, ZC = S + 2, D = S + 4, SLOPE = 0.2;
const TOTAL = [10, 7, 7], OFF = [0, 10, 17]; // the three segments' heights, and how far each one's top hangs below the cloak's top

// the hem: how many voxels the zigzag cuts off the bottom of column pair i (17 pairs across the 34 wide hem)
const cut = (i) => (i % 2 ? Math.round(1 + 5 * Math.exp(-(((i - 8) / 4) ** 2))) : 0);
// a row of cloth, two thick, at local height y of segment s (its top is local y = TOTAL[s])
const rowZ = (s, y) => S + 1 - Math.round(SLOPE * (OFF[s] + TOTAL[s] - y));
const cloth = (kit, g, s, mat, x0, x1, y0, y1) => { for (let y = y0; y < y1; y++) kit.fill(g, mat, kit.Box(x0, y, rowZ(s, y), x1, y + 1, rowZ(s, y) + 2)); };
const backZ = (kit, g, x, y) => { for (let z = 0; z < g.d; z++) if (kit.get(g, x, y, z)) return z; return -1; };

function top(kit) {
  const g = kit.grid(W, 24, D);
  cloth(kit, g, 0, 'deep', CX - 13, CX + 13, 6, 10);          // the shoulder line, wider than the neck and arms
  cloth(kit, g, 0, 'deep', CX - 11, CX + 11, 0, 6);
  cloth(kit, g, 0, 'pale', CX - 13, CX + 13, 9, 10);          // a pale rim along the top edge
  // an echo ring on the back, round a green core that stands one voxel proud
  for (let y = 0; y < 9; y++) for (let x = 0; x < W; x++) if (Math.abs(Math.hypot(x + 0.5 - CX, y + 0.5 - 4.5) - 4.2) < 0.55 && backZ(kit, g, x, y) >= 0) kit.set(g, x, y, backZ(kit, g, x, y), 'pale');
  for (let y = 3; y < 6; y++) for (let x = CX - 1; x < CX + 1; x++) kit.set(g, x, y, backZ(kit, g, x, y) - 1, 'eye');
  // mint crystals at the shoulders, standing 12 up: a four wide base with a pale lit edge, narrowing to a point
  for (const x0 of [CX - 14, CX + 10]) {
    const z = rowZ(0, 10);
    kit.fill(g, 'eye', kit.Box(x0, 10, z, x0 + 4, 16, z + 2));
    kit.fill(g, 'eye', kit.Box(x0 + 1, 16, z, x0 + 3, 21, z + 2));
    kit.fill(g, 'eye', kit.Box(x0 + 1, 21, z, x0 + 2, 24, z + 2));
    kit.fill(g, 'pale', kit.Box(x0 + (x0 < CX ? 0 : 3), 10, z, x0 + (x0 < CX ? 1 : 4), 15, z + 1));
  }
  return g;
}
function mid(kit) {
  const g = kit.grid(W, 7, D);
  cloth(kit, g, 1, 'deep', CX - 15, CX + 15, 4, 7);
  cloth(kit, g, 1, 'mid', CX - 15, CX + 15, 0, 4);
  return g;
}
function low(kit) {
  const g = kit.grid(W, 7, D);
  for (let i = 0; i < 17; i++) {
    const x0 = CX - 17 + i * 2, c = cut(i);
    cloth(kit, g, 2, 'mid', x0, x0 + 2, c, 7);
    cloth(kit, g, 2, 'pale', x0, x0 + 2, c, Math.min(7, c + 2)); // the nested band that follows the wave
  }
  return g;
}

// the mantle over the shoulder: a skin of cloth on the top of the arm, a pale rim at its lower edge
const mantle = (kit) => kit.shell((x, y) => y > kit.size[1] - 5, 1, (x, y) => (y < kit.size[1] - 4 ? 'pale' : 'deep'));

export default {
  id: 'echo-shroud',
  ramps: RAMPS,
  worn: {
    // a yoke on the upper chest, and a pale chain with a green gem at the throat, found on the surface so it sits on any tunic
    torso: (kit) => {
      const g = kit.shell((x, y) => y > kit.size[1] - 5, 1, (x, y) => (y < kit.size[1] - 4 ? 'pale' : 'deep'));
      const cx = Math.floor(kit.origin[0]), y = kit.size[1] - 6;
      const z = (x, yy) => Math.max(kit.frontZ(x, yy, g), kit.frontZ(x, yy)) + 1;
      kit.fill(g, 'eye', kit.Box(cx - 1, y, z(cx, y) - 1, cx + 1, y + 3, z(cx, y)));
      for (const dx of [-4, -3, -2, 2, 3, 4]) { const x = cx + dx, yy = y + 3 - Math.min(2, Math.floor((4 - Math.abs(dx)) / 1.5)); kit.set(g, x, yy, z(x, yy) - 1, 'pale'); }
      return g;
    },
    ...sides('arm', mantle),
  },
  attached: {
    anchor: 'back',
    model: (kit) => ({
      parts: {
        top: { grid: top(kit), pivot: [CX, 10, ZC], at: [0, 3, -2] },
        mid: { grid: mid(kit), pivot: [CX, 7, ZC], at: [0, -10, 0], parent: 'top' },
        low: { grid: low(kit), pivot: [CX, 7, ZC], at: [0, -7, 0], parent: 'mid' },
      },
    }),
  },
  animate(parts, { time, energy }) {
    const sway = Math.sin(time * 1.5), lag = 0.06 + energy * 0.4;
    parts.top.rotation.x = lag * 0.5 + sway * 0.015;
    parts.mid.rotation.x = lag * 0.7 + Math.sin(time * 1.5 - 0.8) * 0.035;
    parts.low.rotation.x = lag * 0.8 + Math.sin(time * 1.5 - 1.6) * 0.05;
    parts.low.rotation.z = Math.sin(time * 1.1) * 0.035;
  },
};
