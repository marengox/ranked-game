// Winter's Heart (mainHand, legendary, glacier season winner): a staff crowned with a heart of living ice.
// The 2D art's design in 3D, no longer capped by a frame: a frost-silvered 3-voxel staff with ice-blue cuffs that bows outward above
// the fist (clear of the head and the hair), ends in an ice spike below, and cups a big faceted heart in two ice claws. The heart
// is its own part: a cut-gem cabochon (rings of ice stepping up to a white core, the left side lit), 7 voxels deep. It beats
// (a double pulse, scale and glow) and three ice shards orbit it (animate; the rest pose is a complete model).
//
// Grid = the held model: GRIP is the fist, +y runs along the hand's axis; the staff leans outward and the heart hangs beside the head.
const W = 44, H = 84, D = 13;
const SX = 37, XT = 29, GZ = 6.5;           // staff cells x 36..38 below the bend, x 28..30 above it, z 5..7
const GRIP = [SX + 0.5, 14.5, GZ];          // the fist is 14 above the ground
const TOP = 58;
const HC = [XT + 0.5, 66, GZ];              // the heart's centre

const ramps = {
  wst: ['#f2f9ff', '#b4cdea', '#8aa6d2', '#5a74a6', '#0e1840'],
  wcuff: ['#ffffff', '#d4f0ff', '#8fd0f0', '#4a9acc', '#0c2a50'],
  wgrip: ['#6a86b8', '#41578a', '#32446e', '#233252', '#080e22'],
  fa: ['#ffffff', '#f0fdff', '#c0f2ff', '#82d4f4', '#0c2a50'],
  fb: ['#f0fdff', '#b4eeff', '#74d0f4', '#42a0dc', '#0c2a50'],
  fc: ['#b4eeff', '#74d0f4', '#42a0dc', '#2c72b8', '#0c2a50'],
  fd: ['#74d0f4', '#42a0dc', '#2c72b8', '#204c94', '#0c2a50'],
  core: ['#ffffff', '#ffffff', '#e8fcff', '#aeeeff', '#42a0dc'],
};

// the staff bows outward 8 voxels over y 24..38 in four steps of two, each under a cuff
// the staff bows outward 8 voxels over y 24..38 in four steps of two, each under a cuff
const BENDS = [24, 28, 32, 36];
const shiftAt = (y) => 2 * BENDS.filter((b) => y >= b + 2).length;
function staff(kit) {
  const g = kit.grid(W, H, D), box = (m, x0, y0, z0, x1, y1, z1) => kit.fill(g, m, kit.Box(x0, y0, z0, x1, y1, z1));
  for (let y = 3; y < TOP; y++) { const s = shiftAt(y); box('wst', SX - 1 - s, y, 5, SX + 2 - s, y + 1, 8); }
  box('wgrip', SX - 1, 9, 5, SX + 2, 21, 8);
  for (const y of [...BENDS, 46]) { const s = shiftAt(y + 2); box('wcuff', SX - 1 - s, y, 5, SX + 2 - s, y + 2, 8); }   // flush frost cuffs
  box('wcuff', SX - 1, 1, 5, SX + 2, 3, 8); box('wcuff', SX, 0, 6, SX + 1, 1, 7);                                        // the ice spike foot
  // the collar, and two claws of ice that hug the heart's lower flanks and rise past its shoulders
  box('wcuff', XT - 3, 53, 4, XT + 4, 56, 9);
  for (const side of [-1, 1]) {
    const x = (dx, w) => (side < 0 ? [XT + 0.5 - dx - w, XT + 0.5 - dx] : [XT + 0.5 + dx, XT + 0.5 + dx + w]);
    for (const [dx, w, y0, y1] of [[3, 3, 55, 59], [7, 3, 59, 63], [11, 3, 63, 69], [12, 2, 69, 74]]) { const [x0, x1] = x(dx, w); box('wcuff', x0, y0, 5, x1, y1, 8); }
  }
  return g;
}

// the heart: a pixel-art heart, 11 x 10 cells of 2 x 2 voxels (chunky edges are cheap, and it reads as a heart at a glance),
// 4 voxels thick (a depth step costs hundreds of triangles; the rings of colour give the gem its depth instead): the cut-gem
// look of the 2D heart, dark blue rim through light blue to a white core, with a glint on the upper-left lobe.
const CELL = 2;
const MASK = [ // top row first
  '.XXX...XXX.',
  'XXXXX.XXXXX',
  'XXXXXXXXXXX',
  'XXXXXXXXXXX',
  'XXXXXXXXXXX',
  '.XXXXXXXXX.',
  '..XXXXXXX..',
  '...XXXXX...',
  '....XXX....',
  '.....X.....',
].reverse();
function heart(kit) {
  const HW = MASK[0].length, HH = MASK.length, g = kit.grid(HW * CELL + 2, HH * CELL + 2, 10);
  const d = Array.from({ length: HW + 2 }, (_, x) => Array.from({ length: HH + 2 }, (_, y) => (MASK[y - 1]?.[x - 1] === 'X' ? 1 : 0)));
  for (let k = 1; k < 6; k++) for (let x = 0; x < HW + 2; x++) for (let y = 0; y < HH + 2; y++) {
    if (d[x][y] !== k) continue;
    if ([[1, 0], [-1, 0], [0, 1], [0, -1]].every(([a, b]) => (d[x + a]?.[y + b] ?? 0) >= k)) d[x][y] = k + 1;
  }
  const RING = ['fd', 'fc', 'fb', 'core'];
  for (let x = 1; x <= HW; x++) for (let y = 1; y <= HH; y++) {
    const k = d[x][y]; if (!k) continue;
    const ring = Math.min(3, k - 1), half = 2;
    kit.fill(g, RING[ring], kit.Box(x * CELL - 1, y * CELL - 1, 5 - half, x * CELL + 1, y * CELL + 1, 5 + half));
  }
  kit.paint(g, [[5, 15, 7, '#ffffff'], [6, 15, 7, '#ffffff'], [5, 16, 7, '#ffffff'], [5, 14, 7, '#ffffff']]); // the glint
  return g;
}
function shard(kit) { const g = kit.grid(2, 6, 2); kit.fill(g, 'fa', kit.Box(0, 0, 0, 2, 6, 2)); kit.paint(g, [[0, 5, 0, 'fb'], [1, 5, 1, 'fb']]); return g; } // a small ice crystal; it tumbles when animated
const sub = (p, q) => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
const glow = (part, r, g, b) => { const m = part?.children?.[0]?.material; if (m?.emissive) m.emissive.setRGB(r, g, b); };
const V = 1 / 32;
const SH = [[-18, 6, 2], [17, 10, 3], [4, 17, -8]]; // rest offsets of the three shards from the heart's centre
const beat = (t) => { const p = (t % 1.7) / 1.7; return Math.max(0, Math.sin(Math.PI * Math.min(1, p / 0.22))) ** 2 * 0.9 + Math.max(0, Math.sin(Math.PI * Math.min(1, Math.max(0, (p - 0.28) / 0.2)))) ** 2 * 0.6; };

export default {
  id: 'winters-heart', slot: 'mainHand',
  ramps,
  held: {
    model: (kit) => ({
      parts: {
        main: { grid: staff(kit), pivot: GRIP, at: [0, 0, 0] },
        heart: { grid: heart(kit), pivot: [12, 11, 5], at: sub(HC, GRIP) },
        shard0: { grid: shard(kit), pivot: [1, 3, 1], at: sub([HC[0] + SH[0][0], HC[1] + SH[0][1], HC[2] + SH[0][2]], GRIP) },
        shard1: { grid: shard(kit), pivot: [1, 3, 1], at: sub([HC[0] + SH[1][0], HC[1] + SH[1][1], HC[2] + SH[1][2]], GRIP) },
        shard2: { grid: shard(kit), pivot: [1, 3, 1], at: sub([HC[0] + SH[2][0], HC[1] + SH[2][1], HC[2] + SH[2][2]], GRIP) },
      },
    }),
    grip: GRIP,
    rotate: [0, 0.45, 0], // turned in the fist: the heart faces a little forward and sits beside the head
  },
  animate(parts, { time }) {
    const b = beat(time);
    parts.heart.scale.setScalar(1 + 0.09 * b);
    glow(parts.heart, 0.04 + 0.1 * b, 0.12 + 0.28 * b, 0.2 + 0.36 * b);
    for (let i = 0; i < 3; i++) {
      const p = parts['shard' + i], a = time * 0.7 + (i * Math.PI * 2) / 3 + 0.4, r = 17;
      // an orbit around the heart in a tilted ring; start from the rest offsets' own angle so the rest pose is on the orbit
      const x = Math.cos(a) * r - SH[i][0], z = Math.sin(a) * 13 - SH[i][2], y = Math.sin(time * 1.3 + i * 2.1) * 3 - SH[i][1] + 8 + i * 2;
      p.position.x += x * V; p.position.z += z * V; p.position.y += y * V;
      p.rotation.z = Math.sin(time * 0.9 + i) * 0.5; p.rotation.y = time * 1.2 + i;
      glow(p, 0.05, 0.2 + 0.1 * b, 0.3 + 0.1 * b);
    }
  },
};
