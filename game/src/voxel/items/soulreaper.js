// Soulreaper (mainHand, legendary, haunted season winner): a scythe of pale bone with a blade of moonlit indigo steel.
// The 2D art's design in 3D, no longer capped by a frame: a 3-voxel snath ringed with bone vertebrae that bows outward above
// the fist (an S-curve, so it clears the head and the hair), a wrapped grip, an iron socket with a glowing soul gem, and a huge
// crescent blade that rises from the socket, arcs outward (never over the face) and hangs its point down. The inner edge is the
// cutting edge: a moonlight bevel one voxel thin; the outer spine is bone. A glint of moonlight travels along the edge, the soul
// gem pulses and three soul motes drift around it (animate; the rest pose is a complete model without them).
//
// Grid = the held model: GRIP is the fist, +y runs along the hand's axis. The blade extends to the character's right (grid x
// decreasing), away from the body, in the x/y plane of the snath.
const W = 44, H = 84, D = 9;
const SX = 37, XT = 29, GZ = 4.5;          // snath cells x 36..38 below the bend, x 30..32 above it (u = outward distance = XT - x), z 3..5
const GRIP = [SX + 0.5, 14.5, GZ];          // the fist is 14 above the ground
const TOP = 70;

const ramps = {
  sbone: ['#fbf4e2', '#e2d8c0', '#b5a88f', '#807463', '#241a2e'],
  ssnath: ['#7a68a8', '#4c3d74', '#3a2d5c', '#281f44', '#0c0818'],
  sgrip: ['#8c7aa8', '#5a4a78', '#43365e', '#2e2444', '#0e0a1c'],
  sblade: ['#9aa8e0', '#5a68a8', '#454d8a', '#303466', '#0d0d2a'],
  sband: ['#6a708a', '#474c64', '#383c52', '#272a3c', '#0a0a16'],
  sgem: ['#eafff2', '#82f6b6', '#40c884', '#1f8c5c', '#07281c'],
  moon: ['#ffffff', '#f8ffff', '#dff8ff', '#b8f0ff', '#6fc4e8'],
  moon2: ['#e8fcff', '#b8f0ff', '#8fd8f4', '#6fc4e8', '#2a5a9a'],
  glint: ['#ffffff', '#ffffff', '#f0ffff', '#d8f8ff', '#8fd8f4'],
  mote: ['#eafff2', '#a0ffcc', '#60e8a0', '#40c884', '#1f8c5c'],
};

// the snath bows outward 8 voxels over y 22..36, in four steps of two, each hidden under a bone ring
const BENDS = [22, 26, 30, 34];
const shiftAt = (y) => 2 * BENDS.filter((b) => y >= b + 2).length;

// The crescent: an arc of a circle centred at (CU, CY) in (u, y), swept over the top from angle A0 to A1 (clockwise as seen
// from the front: the heel rises from the snath, the point hangs down on the outer side). The radius band narrows to the tip.
const CU = 3, CY = 55, RM = 18, A0 = (108 * Math.PI) / 180, A1 = (-36 * Math.PI) / 180;
const rOut = (t) => RM + 2 - 2 * t * t, rIn = (t) => RM - 9.5 * (1 - t) ** 0.7;
function bladeAt(u, y) { // -> { t, dIn, dOut } at (u, y), or null outside the blade
  const dx = u - CU, dy = y - CY, r = Math.hypot(dx, dy), a = Math.atan2(dy, dx);
  if (a > A0 || a < A1 || u < -1) return null;
  const t = (A0 - a) / (A0 - A1), ro = rOut(t), ri = rIn(t);
  return r <= ro && r >= ri ? { t, dIn: r - ri, dOut: ro - r } : null;
}
// a point on the cutting edge (t = 0 at the heel, 1 at the point) in grid coordinates: the glint's path
const edgeAt = (t) => { const a = A0 + (A1 - A0) * t, r = rIn(t) + 0.8; return [XT + 0.5 - (CU + r * Math.cos(a)), CY + r * Math.sin(a)]; };

function scythe(kit) {
  const g = kit.grid(W, H, D), box = (m, x0, y0, z0, x1, y1, z1) => kit.fill(g, m, kit.Box(x0, y0, z0, x1, y1, z1));
  // ---- snath: dark indigo, bone vertebra rings (on every bend), a wrapped grip, a bone foot
  for (let y = 3; y < TOP; y++) { const s = shiftAt(y); box('ssnath', SX - 1 - s, y, 3, SX + 2 - s, y + 1, 6); }
  for (const y of [...BENDS, 42, 50]) { const s = shiftAt(y + 2); box('sbone', SX - 1 - s, y, 3, SX + 2 - s, y + 2, 6); } // flush vertebra bands
  for (const y of [22, 58]) { const s = shiftAt(y + 2); box('sbone', SX - 2 - s, y, 2, SX + 3 - s, y + 2, 7); } // two knuckles
  box('sgrip', SX - 1, 9, 3, SX + 2, 21, 6);
  box('sbone', SX - 1, 1, 3, SX + 2, 3, 6); box('sbone', SX, 0, 4, SX + 1, 1, 5);
  const sock = (m) => box(m, XT - 2, 63, 2, XT + 3, 66, 7);
  sock('sband');
  // ---- blade
  for (let x = 0; x < W; x++) for (let y = 40; y < H; y++) {
    const b = bladeAt(XT - x, y + 0.5);
    if (!b) continue;
    const m = b.dIn < 1.3 ? 'moon' : b.dIn < 2.6 ? 'moon2' : b.dOut < 1.1 ? 'sbone' : 'sblade';
    const ridge = b.t < 0.2; // the heel is three thick; the rest of the blade is one voxel thin
    box(m, x, y, ridge ? 3 : 4, x + 1, y + 1, ridge ? 6 : 5);
  }
  return g;
}
const small = (kit, m, n) => { const g = kit.grid(n, n, n); kit.fill(g, m, kit.Ell(n / 2, n / 2, n / 2, n / 2, n / 2, n / 2)); return g; };
const cube = (kit, m, n) => { const g = kit.grid(n, n, n); kit.fill(g, m, kit.Box(0, 0, 0, n, n, n)); return g; };
const sub = (p, q) => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
const GEM_AT = [XT + 0.5, 64.5, 7.5];       // proud of the socket's front
const GLINT_REST = [...edgeAt(0.5), GZ];

const glow = (part, r, g, b) => { const m = part?.children?.[0]?.material; if (m?.emissive) m.emissive.setRGB(r, g, b); };
const V = 1 / 32;

export default {
  id: 'soulreaper', slot: 'mainHand',
  ramps,
  held: {
    model: (kit) => ({
      parts: {
        main: { grid: scythe(kit), pivot: GRIP, at: [0, 0, 0] },
        gem: { grid: cube(kit, 'sgem', 3), pivot: [1.5, 1.5, 1.5], at: sub(GEM_AT, GRIP) },
        glint: { grid: cube(kit, 'glint', 2), pivot: [1, 1, 1], at: sub(GLINT_REST, GRIP) },
        mote0: { grid: small(kit, 'mote', 2), pivot: [1, 1, 1], at: sub([XT + 0.5, 66, GZ], GRIP) },
        mote1: { grid: small(kit, 'mote', 2), pivot: [1, 1, 1], at: sub([XT + 0.5, 66, GZ], GRIP) },
        mote2: { grid: small(kit, 'mote', 2), pivot: [1, 1, 1], at: sub([XT + 0.5, 66, GZ], GRIP) },
      },
    }),
    grip: GRIP,
    rotate: [0, 0.55, 0], // turned in the fist, so the blade sweeps out and forward: it reads from the front and from the side
  },
  animate(parts, { time }) {
    // the glint runs from the heel to the point every 5 s, then rests
    const ph = (time % 5) / 1.5, on = ph < 1, p = parts.glint;
    p.visible = on;
    if (on) {
      const [x, y] = edgeAt(ph), s = Math.sin(Math.PI * ph) ** 0.6;
      p.position.x += (x - GLINT_REST[0]) * V; p.position.y += (y - GLINT_REST[1]) * V; p.scale.setScalar(0.4 + 1.1 * s); p.rotation.z = Math.PI / 4; glow(p, 0.75, 0.85, 0.9);
    }
    // the soul gem breathes, and glows
    const beat = 0.5 + 0.5 * Math.sin(time * 2.4);
    parts.gem.scale.setScalar(0.95 + 0.25 * beat); parts.gem.rotation.z = Math.PI / 4;
    glow(parts.gem, 0.05 + 0.15 * beat, 0.2 + 0.3 * beat, 0.12 + 0.12 * beat);
    // three soul motes orbit the socket, rising slowly
    for (let i = 0; i < 3; i++) {
      const m = parts['mote' + i], a = time * 1.1 + (i * Math.PI * 2) / 3, rise = ((time * 0.12 + i / 3) % 1);
      m.position.x += Math.cos(a) * 6.5 * V; m.position.z += Math.sin(a) * 6.5 * V; m.position.y += (rise * 10 - 2) * V;
      m.scale.setScalar(Math.sin(Math.PI * rise) * 0.9 + 0.1);
      glow(m, 0.2, 0.55, 0.3);
    }
  },
};
