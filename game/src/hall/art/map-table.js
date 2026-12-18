// Map table (floor 2x2, no seats: you stand at it): a grand walnut strategy table on four carved legs (ball feet, a
// scrolled knee) with a carved frieze and brass corner caps. On it an unrolled parchment chart (sea, coast, forests,
// hills, a dashed red route with three marker flags), a closed scroll tied with a ribbon, a brass compass, an inkwell
// and quill, and a lit candle in a brass dish. OWNER: hall art (tables).
// Parts: table (static furniture with the candle and the inkwell), charts (the parchment, scroll, compass and flags:
// loose, so the runtime can hide or swap them), flame (pivot at the wick; flickers, still under reduced motion).
// anchors: plain data in centred voxels (+z = the front); light: centred voxels, distance in voxels.
import { sculpt, assemble, flame, flicker, glow, Cyl } from '../../home/art/lib/furniture-b.js';

const C = 32;   // footprint centre (piece voxels)
const TOP = 24; // the table top

const shade = (h, k) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(h.slice(i, i + 2), 16) * k).toString(16).padStart(2, '0')).join('');
const flat = (h) => [h, shade(h, 0.86), shade(h, 0.74), shade(h, 0.56), shade(h, 0.2)];
const COL = {
  top: '#6e3a3c', topEdge: '#582e31', plum: '#442637', leg: '#7a3e35', carve: '#a35434', carveLt: '#c2743b', brass: '#c77621', gold: '#ffb739',
  paper: '#f4dcae', paperDk: '#dcb886', coast: '#b98a5a', sea: '#55b4a3', deep: '#16757a', forest: '#27a264', hill: '#a77b72', route: '#c64434',
  ribbon: '#c64434', face: '#fff1c7', needle: '#cc3d32', ink: '#212039', quill: '#fff1c7',
  wax: '#f4ead0', flagR: '#c64434', flagT: '#16757a', flagG: '#ffb739',
};
const M = Object.fromEntries(Object.keys(COL).map((k) => [k, 'map:' + k]));
const ramps = Object.fromEntries(Object.entries(COL).map(([k, h]) => ['map:' + k, flat(h)]));

// the chart on the table (piece voxels): x 10..50, z 15..45
const CH = { x0: 10, x1: 50, z0: 15, z1: 45 };
const CANDLE = [55, 51]; // the candle's centre (x, z)
export const anchors = Object.freeze({
  top: TOP,
  play: { center: [(CH.x0 + CH.x1) / 2 - C, TOP, (CH.z0 + CH.z1) / 2 - C], size: [CH.x1 - CH.x0, CH.z1 - CH.z0] },
  seats: [],
});

// the chart's picture on 2-voxel pixels: a continent with a bay, an island; forests and hills inland; deep water offshore
const ell = (u, v, cu, cv, ru, rv) => ((u - cu) / ru) ** 2 + ((v - cv) / rv) ** 2 <= 1;
const land = (u, v) => (ell(u, v, 6, 8.5, 5.5, 4.6) || ell(u, v, 3.5, 4, 3, 2.6)) && !ell(u, v, 10, 6, 2.2, 2) || ell(u, v, 15.5, 4.5, 2.2, 1.8) || ell(u, v, 14, 11, 1.4, 1.2);
const ROUTE = [[4, 5], [6, 6], [8, 7], [10, 8], [12, 7], [13, 6], [15, 5]];
function chartColour(u, v) {
  if (land(u, v)) {
    const coast = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => !land(u + a, v + b));
    if (coast) return M.coast;
    if (ell(u, v, 5, 10, 2.2, 1.6)) return M.forest;
    if (ell(u, v, 7.5, 6.5, 1.5, 1.1)) return M.hill;
    return M.paper;
  }
  return ell(u, v, 9.5, 7, 11, 8.5) ? M.sea : M.deep;
}

function build() {
  const s = sculpt(0, 0, 0, 64, 46, 64);
  // carved legs: ball foot, ankle, a swelling calf, a scrolled knee under the frieze
  for (const [lx, lz] of [[3, 8], [55, 8], [3, 50], [55, 50]]) {
    s.box(lx, 0, lz, lx + 6, 3, lz + 6, M.plum); s.box(lx + 1, 0, lz - 1, lx + 5, 3, lz + 7, M.plum); s.box(lx - 1, 0, lz + 1, lx + 7, 3, lz + 5, M.plum);
    s.box(lx + 2, 3, lz + 2, lx + 4, 6, lz + 4, M.leg);
    s.box(lx + 1, 6, lz + 1, lx + 5, 12, lz + 5, M.leg);
    s.box(lx + 1, 9, lz + 1, lx + 5, 10, lz + 5, M.carve);                  // a carved ring
    s.box(lx, 12, lz, lx + 6, 16, lz + 6, M.leg);
    s.box(lx, 13, lz, lx + 6, 15, lz + 6, M.carveLt);                       // the scroll on the knee
    s.box(lx + 1, 16, lz + 1, lx + 5, 21, lz + 5, M.leg);
  }
  // an H stretcher with a turned finial in the middle
  s.box(5, 5, 14, 9, 7, 50, M.plum); s.box(57, 5, 14, 61, 7, 50, M.plum); s.box(9, 5, 30, 57, 7, 34, M.plum);
  s.box(30, 7, 30, 34, 10, 34, M.carve); s.box(31, 10, 31, 33, 12, 33, M.carveLt);
  // the frieze: plum apron with carved oak blocks (a dentil band), and the top with a dark edge and brass corner caps
  s.box(4, 16, 9, 60, 21, 55, M.plum);
  for (let x = 11; x < 54; x += 6) { s.box(x, 17, 8, x + 3, 20, 9, M.carve); s.box(x, 17, 55, x + 3, 20, 56, M.carve); }
  for (let z = 16; z < 48; z += 6) { s.box(3, 17, z, 4, 20, z + 3, M.carve); s.box(60, 17, z, 61, 20, z + 3, M.carve); }
  s.box(1, 21, 6, 63, 22, 58, M.topEdge);
  s.box(1, 22, 6, 63, TOP, 58, M.top);
  for (const [x, z] of [[1, 6], [59, 6], [1, 54], [59, 54]]) s.box(x, 21, z, x + 4, TOP, z + 4, M.brass);
  // the candle in a brass dish, and an inkwell with a quill
  const [cx, cz] = CANDLE;
  s.fill(M.brass, Cyl('y', cx, cz, 3.4, TOP, TOP + 1)); s.box(cx - 1, TOP + 1, cz - 1, cx + 1, TOP + 2, cz + 1, M.gold);
  s.box(cx - 1, TOP + 2, cz - 1, cx + 1, TOP + 10, cz + 1, M.wax);
  s.box(cx, TOP + 8, cz + 1, cx + 1, TOP + 10, cz + 2, M.wax);            // a drip
  s.box(cx - 1, TOP + 10, cz - 1, cx, TOP + 11, cz, M.ink);               // the wick
  s.box(47, TOP, 50, 51, TOP + 3, 54, M.ink); s.box(48, TOP + 3, 51, 50, TOP + 4, 53, M.brass);
  for (let i = 0; i < 6; i++) s.box(49 - i, TOP + 4 + i, 52, 50 - i, TOP + 5 + i, 53, M.quill);

  // charts: the parchment (rolled at both ends), the closed scroll, the compass, three flags on the route
  const c = sculpt(0, TOP, 0, 64, TOP + 7, 64);
  for (let z = CH.z0; z < CH.z1; z += 2) for (let x = CH.x0; x < CH.x1; x += 2) c.box(x, TOP, z, x + 2, TOP + 1, z + 2, chartColour((x - CH.x0) / 2, (z - CH.z0) / 2));
  c.box(CH.x0, TOP, CH.z0, CH.x1, TOP + 1, CH.z0 + 1, M.paperDk); c.box(CH.x0, TOP, CH.z1 - 1, CH.x1, TOP + 1, CH.z1, M.paperDk);
  for (const x of [CH.x0 - 2, CH.x1]) c.box(x, TOP, CH.z0, x + 2, TOP + 3, CH.z1, M.paper), c.box(x, TOP + 2, CH.z0, x + 2, TOP + 3, CH.z1, M.paperDk);
  ROUTE.forEach(([u, v]) => c.box(CH.x0 + u * 2, TOP, CH.z0 + v * 2, CH.x0 + u * 2 + 2, TOP + 1, CH.z0 + v * 2 + 1, M.route)); // a dashed course
  // the scroll: tied in the middle with a red ribbon
  c.box(8, TOP, 49, 26, TOP + 3, 52, M.paper); c.box(8, TOP + 2, 49, 26, TOP + 3, 52, M.paperDk); c.box(8, TOP, 49, 9, TOP + 3, 52, M.coast); c.box(16, TOP, 48, 18, TOP + 4, 53, M.ribbon);
  // the compass: a brass ring, an ivory face, a red needle pointing north (-z)
  c.fill(M.brass, Cyl('y', 45, 37, 3.6, TOP + 1, TOP + 2)); c.fill(M.face, Cyl('y', 45, 37, 2.4, TOP + 1, TOP + 2));
  c.box(44, TOP + 1, 34, 45, TOP + 2, 37, M.needle); c.box(44, TOP + 1, 37, 45, TOP + 2, 39, M.ink);
  // flags at the start, the middle and the end of the route
  for (const [[u, v], m] of [[ROUTE[0], M.flagR], [ROUTE[3], M.flagT], [ROUTE[6], M.flagG]]) {
    const x = CH.x0 + u * 2, z = CH.z0 + v * 2;
    c.box(x, TOP + 1, z, x + 1, TOP + 6, z + 1, M.ink); c.box(x + 1, TOP + 4, z, x + 3, TOP + 6, z + 1, m);
  }
  const fl = flame(sculpt(0, TOP + 11, 0, 64, TOP + 20, 64), cx - 0.5, TOP + 11, cz - 0.5, 7, 1.9);
  return assemble([C, C], {
    table: { s },
    charts: { s: c, parent: 'table', pivot: [C, TOP, C] },
    flame: { s: fl, parent: 'table', pivot: [cx - 1, TOP + 11, cz - 1] },
  }, { ramps, animate });
}
// Idempotent: absolute values each call (the world may call the model's or the module's).
function animate(p, { t, reduced }) { flicker(p.flame, t, reduced, { ph: 0.3 }); glow(p.flame, '#ffa860', 0.3); }

export default {
  id: 'map-table',
  build,
  animate,
  light: { color: '#ffb35e', intensity: 1.4, distance: 170, at: [CANDLE[0] - C, TOP + 15, CANDLE[1] - C] },
  anchors,
};
