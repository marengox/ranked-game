// The Amber Bell: the village inn, the one landmark every village has. OWNER: Nitocris (art), tavern artist.
// A two-storey timber-framed inn in the tavern red livery: stone plinth, chalk plaster between oak studs, a jettied
// upper floor with a red-balustered gallery, a broad red-tiled roof (ridge along X), a fat stone chimney on the east
// gable, a gabled porch on two posts with a lantern each side, and the signature bronze bell on a wrought-iron arm.
// Contract (halls/index.js): sculpt volumes in voxels of 2 * VOXEL (16 to the cell), centred on the 10 x 8 cell
// footprint (x -80..80, z -64..64), y = 0 on the ground, door on +Z. The approach x -1..1, y 0.07..2.6 from the
// door leaf (z 1.75) to z 4 stays empty in every volume.
import { sculpt, hash, pick, darken, mix } from '../../../home/art/lib/furniture-b.js';
import { VOXEL } from '../../../voxel/contract.js';

const plum = '#442637', dark = '#582e31', oak = '#a35434', cider = '#c2743b', biscuit = '#e69a51', cream = '#fff1c7';
const brass = '#c77621', gold = '#ffb739', shine = '#ffec8f', glow = '#ffbb55';
const shale = '#886364', rock = '#a77b72', ash = '#cc9b83', stone = '#c3b9b0', chalk = '#ffe2bc', slate = '#3d4768';
const deep = '#862d33', red = '#c64434', blush = '#ed6a46';
const bronze = darken(brass, 0.28), iron = mix(slate, plum, 0.35), plaster = mix(chalk, cream, 0.35);

// Massing (voxels): ground floor, jettied upper floor, roof courses.
const GF = { x: 70, z0: -48, z1: 34, top: 48 };
const UP = { x: 74, z0: -52, z1: 40, y0: 50, top: 80 };
const EAVE = 80, COURSE = 5, COURSES = 7, RIDGE_Z = -6, HALF = 54; // eaves z -60..48, ridge cap to y 119
const LEAF = 28, DOOR_H = 42, PORCH_Y = 48; // PORCH_Y: porch roof underside (3 units), roof volume above // door leaf front face (z), opening height (voxels)

// A wall face: draw in (u along the wall, y, d out of the wall) where d = 0 is the surface voxel layer.
// axis 'z' faces use u = x, axis 'x' faces use u = z; sign +1 faces +axis, plane is the outer boundary.
function face(s, axis, sign, plane) {
  const lay = (d0, d1) => sign > 0 ? [plane - 1 + d0, plane - 1 + d1] : [plane - d1 + 1, plane - d0 + 1];
  return (u0, u1, y0, y1, d0, d1, c) => {
    const [a, b] = lay(d0, d1);
    if (axis === 'z') s.box(u0, y0, a, u1, y1, b, c); else s.box(a, y0, u0, b, y1, u1, c);
  };
}

// A leaded window: oak surround, cider sill, panes of 4 x 4 with plum cames, amber glass in the lights volume.
function windowAt(s, lights, axis, sign, plane, u0, y0, nu, nv, { head = dark } = {}) {
  const w = face(s, axis, sign, plane), g = face(lights, axis, sign, plane);
  const u1 = u0 + 5 * nu - 1, y1 = y0 + 5 * nv - 1;
  w(u0 - 2, u1 + 2, y0 - 2, y1 + 2, 1, 2, oak);
  w(u0 - 3, u1 + 3, y1 + 1, y1 + 3, 1, 2, head);
  w(u0 - 3, u1 + 3, y0 - 3, y0 - 1, 1, 3, cider);
  w(u0, u1, y0, y1, -1, 2, 0);
  // Amber glass, paler towards the head, one slab per window (cheap); lead cames sit just in front of it.
  g(u0, u1, y0, y1, -1, 0, glow);
  g(u0, u1, y1 - 4, y1, -1, 0, gold);
  g(u0, u0 + 4, y1 - 4, y1, -1, 0, shine);
  for (let i = 1; i < nu; i++) w(u0 + 5 * i - 1, u0 + 5 * i, y0, y1, 0, 1, plum);
  for (let j = 1; j < nv; j++) w(u0, u1, y0 + 5 * j - 1, y0 + 5 * j, 0, 1, plum);
}

// A stepped diagonal brace from (u0, y0) to (u1, y1), 3 voxels thick, proud of the plaster.
function brace(w, u0, y0, u1, y1, c = oak) {
  const n = Math.max(Math.abs(u1 - u0), Math.abs(y1 - y0)) / 2;
  for (let i = 0; i <= n; i++) {
    const u = Math.round(u0 + (u1 - u0) * i / n), y = Math.round(y0 + (y1 - y0) * i / n);
    w(u - 1, u + 2, y - 1, y + 2, 1, 2, c);
  }
}

function groundFloor(s, lights) {
  const b = s.box;
  // Solid core in plaster (cheaper than a hollow shell), stone plinth with a chalky cap.
  b(-GF.x, 0, GF.z0, GF.x, GF.top, GF.z1, plaster);
  b(-GF.x - 2, 0, GF.z0 - 2, GF.x + 2, 8, GF.z1 + 2, shale);
  for (let x = -GF.x - 2; x < GF.x + 2; x += 10) {
    b(x, 0, GF.z1, x + 5, 4, GF.z1 + 2, rock); b(x + 5, 4, GF.z1, x + 10, 7, GF.z1 + 2, rock);
    b(x, 0, GF.z0 - 2, x + 5, 4, GF.z0, rock); b(x + 5, 4, GF.z0 - 2, x + 10, 7, GF.z0, rock);
  }
  for (let z = GF.z0 - 2; z < GF.z1 + 2; z += 10) for (const sx of [-1, 1]) {
    const x = sx > 0 ? GF.x : -GF.x - 2;
    b(x, 0, z, x + 2, 4, z + 5, rock); b(x, 4, z + 5, x + 2, 7, z + 10, rock);
  }
  b(-GF.x - 2, 7, GF.z0 - 2, GF.x + 2, 8, GF.z1 + 2, ash);

  // Front (+Z): corner posts, sill and head beams, studs, two leaded windows each side of the door.
  const f = face(s, 'z', 1, GF.z1);
  f(-GF.x, GF.x, 8, 11, 1, 2, dark);
  f(-GF.x, GF.x, 44, 48, 1, 2, dark);
  for (const sx of [-1, 1]) {
    const o = (a, c) => sx > 0 ? [a, c] : [-c, -a];
    f(...o(GF.x - 4, GF.x), 8, 48, 1, 2, oak);
    f(...o(28, 31), 11, 44, 1, 2, oak);
    f(...o(44, 47), 11, 44, 1, 2, oak);
    f(...o(31, 44), 26, 28, 1, 2, oak);
    windowAt(s, lights, 'z', 1, GF.z1, sx > 0 ? 51 : -65, 16, 3, 4);
  }
  // Doorway: jambs, lintel with a brass plate, recessed oak leaf with iron straps, flat stone threshold.
  b(-18, 0, LEAF, 18, DOOR_H, GF.z1 + 4, 0);
  for (const sx of [-1, 1]) b(sx > 0 ? 18 : -22, 0, LEAF - 2, sx > 0 ? 22 : -18, DOOR_H + 2, GF.z1 + 2, oak);
  b(-22, DOOR_H, LEAF - 2, 22, 48, GF.z1 + 2, dark);
  b(-8, DOOR_H + 1, GF.z1 + 2, 8, DOOR_H + 4, GF.z1 + 3, brass);
  b(-18, 0, LEAF - 4, 18, DOOR_H, LEAF, oak);
  for (let x = -18; x < 18; x += 6) b(x, 0, LEAF - 1, x + 1, DOOR_H, LEAF, dark);
  for (const y of [7, 30]) b(-18, y, LEAF - 1, 18, y + 2, LEAF, iron);
  b(9, 18, LEAF - 1, 12, 23, LEAF, brass);
  b(-20, 0, LEAF, 20, 1, GF.z1 + 6, ash);

  // Back (-Z): two windows and a plain back door.
  const k = face(s, 'z', -1, GF.z0);
  k(-GF.x, GF.x, 8, 11, 1, 2, dark); k(-GF.x, GF.x, 44, 48, 1, 2, dark);
  for (const u of [-GF.x, GF.x - 4, -6, 2]) k(u, u + 4, 8, 48, 1, 2, oak);
  windowAt(s, lights, 'z', -1, GF.z0, -50, 18, 3, 4);
  windowAt(s, lights, 'z', -1, GF.z0, 26, 18, 3, 4);
  k(-2 - 10, -2 + 10, 0, 36, 0, 1, oak); k(-12, 8, 36, 39, 1, 2, dark);

  // Sides (+-X): windows, studs; the east side carries the chimney breast.
  for (const sx of [-1, 1]) {
    const w = face(s, 'x', sx, sx > 0 ? GF.x : -GF.x);
    w(GF.z0, GF.z1, 8, 11, 1, 2, dark); w(GF.z0, GF.z1, 44, 48, 1, 2, dark);
    w(GF.z0, GF.z0 + 4, 8, 48, 1, 2, oak); w(GF.z1 - 4, GF.z1, 8, 48, 1, 2, oak);
    if (sx < 0) { windowAt(s, lights, 'x', sx, -GF.x, -36, 18, 4, 4); windowAt(s, lights, 'x', sx, -GF.x, 6, 18, 4, 4); w(-9, -6, 11, 44, 1, 2, oak); }
    else { windowAt(s, lights, 'x', sx, GF.x, 14, 18, 3, 4); windowAt(s, lights, 'x', sx, GF.x, -42, 18, 3, 4); }
  }
}

function upperFloor(s, lights) {
  const b = s.box;
  b(-UP.x, UP.y0 - 2, UP.z0, UP.x, UP.top, UP.z1, plaster);
  // Jetty: the bressumer beam and joist ends where the upper floor oversails the ground floor.
  b(-UP.x - 1, 46, UP.z0 - 1, UP.x + 1, UP.y0 + 1, UP.z1 + 1, dark);
  for (let x = -66; x <= 62; x += 8) if (Math.abs(x + 1) > 30) b(x, 44, GF.z1, x + 3, 46, UP.z1, oak);
  for (let z = -44; z <= 30; z += 8) for (const sx of [-1, 1]) b(sx > 0 ? GF.x : -UP.x, 44, z, sx > 0 ? UP.x : -GF.x, 46, z + 3, oak);

  const f = face(s, 'z', 1, UP.z1);
  f(-UP.x, UP.x, 77, 80, 1, 2, dark);
  for (const sx of [-1, 1]) {
    const o = (a, c) => sx > 0 ? [a, c] : [-c, -a];
    f(...o(UP.x - 4, UP.x), UP.y0, 80, 1, 2, oak);
    f(...o(14, 17), UP.y0, 77, 1, 2, oak);
    f(...o(56, 59), UP.y0, 77, 1, 2, oak);
    windowAt(s, lights, 'z', 1, UP.z1, sx > 0 ? 34 : -53, 58, 4, 3);
    brace(f, sx * 60, 52, sx * 68, 74);
    brace(f, sx * 18, 52, sx * 26, 74);
  }
  windowAt(s, lights, 'z', 1, UP.z1, -7, 64, 3, 2);

  const k = face(s, 'z', -1, UP.z0);
  k(-UP.x, UP.x, 77, 80, 1, 2, dark);
  for (const u of [-UP.x, UP.x - 4, -2]) k(u, u + 4, UP.y0, 80, 1, 2, oak);
  for (const u of [-58, -24, 12, 46]) windowAt(s, lights, 'z', -1, UP.z0, u, 58, 3, 3);
  for (const sx of [-1, 1]) {
    const w = face(s, 'x', sx, sx > 0 ? UP.x : -UP.x);
    w(UP.z0, UP.z1, 77, 80, 1, 2, dark);
    w(UP.z0, UP.z0 + 4, UP.y0, 80, 1, 2, oak); w(UP.z1 - 4, UP.z1, UP.y0, 80, 1, 2, oak);
    windowAt(s, lights, 'x', sx, sx > 0 ? UP.x : -UP.x, 14, 58, 3, 3);
    windowAt(s, lights, 'x', sx, sx > 0 ? UP.x : -UP.x, -42, 58, 3, 3);
    if (sx < 0) windowAt(s, lights, 'x', sx, -UP.x, -16, 58, 3, 3);
  }

  // The front gallery: plank floor on knee brackets, red balusters between oak rails, either side of the porch.
  for (const sx of [-1, 1]) {
    const [x0, x1] = sx > 0 ? [30, 68] : [-68, -30];
    b(x0, 48, UP.z1, x1, 51, UP.z1 + 8, cider);
    b(x0, 50, UP.z1 + 7, x1, 51, UP.z1 + 8, biscuit);
    for (const x of [x0, x1 - 3]) {
      b(x, 51, UP.z1 + 5, x + 3, 64, UP.z1 + 8, oak);
      b(x, 64, UP.z1 + 5, x + 3, 66, UP.z1 + 8, gold);
      for (let i = 0; i < 3; i++) b(x, 44 - 2 * i, UP.z1, x + 3, 46 - 2 * i, UP.z1 + 6 - 2 * i, oak);
    }
    b(x0, 61, UP.z1 + 5, x1, 64, UP.z1 + 8, oak);
    b(x0, 63, UP.z1 + 5, x1, 64, UP.z1 + 8, biscuit);
    b(x0, 51, UP.z1 + 5, x1, 53, UP.z1 + 8, dark);
    for (let x = x0 + 5; x < x1 - 4; x += 4) b(x, 53, UP.z1 + 6, x + 2, 61, UP.z1 + 7, red);
  }
}

function porch(s, roof, lights) {
  const b = s.box;
  b(-26, 0, GF.z1 + 2, 26, 1, 62, stone);
  for (let z = GF.z1 + 6; z < 62; z += 6) b(-26, 0, z, 26, 1, z + 1, ash);
  b(-20, 0, LEAF, 20, 1, GF.z1 + 6, ash);
  for (const sx of [-1, 1]) {
    const x = sx * 22;
    b(x - 3, 0, 55, x + 3, 3, 61, shale);
    b(x - 3, 2, 55, x + 3, 3, 61, ash);
    b(x - 2, 3, 56, x + 2, 44, 60, oak);
    b(x - 2, 3, 59, x + 2, 44, 60, cider);
    b(x - 3, 40, 55, x + 3, 44, 61, dark);
    b(x - 2, 44, GF.z1, x + 2, 48, 61, dark);
    for (let i = 0; i < 3; i++) b(x - 2, 38 + 2 * i, 54 - 2 * i, x + 2, 40 + 2 * i, 56 - 2 * i, oak);
    // Lantern on the post front: iron hook, plum cap, brass cage, lit core.
    b(x - 1, 42, 60, x + 1, 44, 63, iron);
    b(x - 1, 39, 62, x + 1, 42, 63, iron);
    b(x - 3, 37, 59, x + 3, 39, 64, plum);
    b(x - 2, 39, 60, x + 2, 40, 63, plum);
    b(x - 3, 29, 59, x + 3, 31, 64, brass);
    for (const [u, w] of [[x - 3, 60], [x + 2, 60], [x - 3, 63], [x + 2, 63]]) b(u, 31, w, u + 1, 37, w + 1, brass);
    lights.box(x - 2, 31, 60, x + 2, 37, 63, glow);
    lights.box(x - 1, 32, 61, x + 1, 36, 62, shine);
  }
  b(-26, 44, 55, 26, 48, 61, dark);
  b(-26, 47, 55, 26, 48, 61, oak);
  // Porch gable (everything above the post caps, y >= 3 units) lives in the roof volume so it fades with the
  // canopy: red tile courses, oak barge boards, a chalk tympanum with a gold bell mark. It starts at the upper
  // wall (z 40), not inside it, so the faded roof shows the wall behind.
  const R = roof.box, z0 = UP.z1;
  for (let k = 0; k < 8; k++) {
    const w = 30 - 4 * k, y = PORCH_Y + 2 * k;
    R(-w, y, z0, w, y + 2, 63, k % 2 ? red : deep);
    R(-w, y + 1, z0, -w + 2, y + 2, 63, blush); R(w - 2, y + 1, z0, w, y + 2, 63, blush);
    R(-w, y, 60, w, y + 2, 63, oak);
    if (w > 4) R(-w + 4, y, 59, w - 4, y + 2, 63, k ? 0 : oak);
    if (w > 4) R(-w + 4, y, 59, w - 4, y + 2, 60, plaster);
  }
  R(-26, PORCH_Y, z0, 26, PORCH_Y + 1, 59, dark);
  // the bell mark: half widths per 2-voxel row, crown to lip, with a dark clapper under it
  [1, 3, 3, 4, 6].forEach((w, i) => R(-w, 59 - 2 * i, 59, w, 61 - 2 * i, 60, i === 4 ? shine : gold));
  R(-1, 49, 59, 1, 51, 60, dark);
  R(-2, 64, 60, 2, 67, 63, gold);
  R(-1, 67, 61, 1, 68, 62, shine);
}

// The Amber Bell itself: a bronze bell on a scrolled wrought-iron arm from the east porch post.
function bell(s) {
  const b = s.box, cx = 44, cz = 56, top = 44, H = 18;
  b(24, 46, 55, 54, 48, 58, iron);
  b(52, 48, 55, 54, 52, 58, iron); b(48, 50, 55, 52, 52, 58, iron); b(48, 48, 55, 50, 50, 58, iron);
  for (let i = 0; i < 6; i++) b(24 + 2 * i, 34 + 2 * i, 56, 26 + 2 * i, 36 + 2 * i, 57, iron);
  b(42, top, 55, 46, 46, 57, iron);
  // Profile (t = 0 crown .. 1 lip): rounded shoulder, near-straight waist, flared lip.
  const prof = [[0, 3.4], [0.1, 5.2], [0.2, 5.7], [0.62, 5.9], [0.8, 6.7], [0.92, 8.1], [1, 8.6]];
  const r = (y) => { const t = (top - y) / H; for (let i = 1; i < prof.length; i++) if (t <= prof[i][0]) { const [a, ra] = prof[i - 1], [c, rc] = prof[i]; return ra + (rc - ra) * (t - a) / (c - a); } return 8.6; };
  const inBell = (x, y, z) => y < top && y >= top - H && (x - cx) ** 2 + (z - cz) ** 2 <= r(y) ** 2;
  s.fill(bronze, inBell);
  s.paint(brass, (x, y, z) => inBell(x, y, z) && (x - cx) - (z - cz) < 2);
  s.paint(gold, (x, y, z) => inBell(x, y, z) && ((x - cx) - (z - cz) < -5 || y < top - H + 2 || y >= top - 2));
  s.paint(shine, (x, y, z) => inBell(x, y, z) && Math.abs((x - cx) - (z - cz) + 8) < 1.6 && y > top - 13 && y < top - 3);
  s.paint(bronze, (x, y, z) => inBell(x, y, z) && y >= top - 7 && y < top - 6);
  s.fill(0, (x, y, z) => y >= top - H && y < top - H + 4 && (x - cx) ** 2 + (z - cz) ** 2 <= (r(y) - 1.8) ** 2);
  b(43, top - H, 55, 45, top - H + 3, 57, plum);
}

function yard(s) {
  const b = s.box;
  // A settle bench under the west window and two cider barrels and a crate east of the bell.
  b(-62, 0, 38, -58, 7, 46, dark); b(-42, 0, 38, -38, 7, 46, dark);
  b(-63, 7, 37, -37, 9, 47, oak); b(-63, 8, 37, -37, 9, 47, cider);
  b(-63, 9, 37, -37, 20, 39, oak); b(-63, 18, 37, -37, 20, 39, cider);
  for (const [cx, cz] of [[61, 45], [63, 55]]) {
    s.fill(oak, (x, y, z) => y < 15 && (x - cx) ** 2 + (z - cz) ** 2 <= (5.2 + 0.9 * Math.sin(Math.PI * y / 15)) ** 2);
    s.paint(iron, (x, y) => (y >= 2 && y < 3 || y >= 12 && y < 13) && (x - cx) ** 2 >= 0);
    s.paint(cider, (x, y, z) => y >= 14 && (x - cx) ** 2 + (z - cz) ** 2 <= 9);
  }
  b(66, 0, 36, 76, 9, 46, cider); b(66, 8, 36, 76, 9, 46, biscuit); b(66, 3, 36, 76, 5, 46, oak);
}

// Main roof: stepped red tile courses over a chalk gable core, deep verges, ridge cap with brass finials.
function mainRoof(r, lights) {
  const b = r.box;
  const front = (k) => RIDGE_Z + Math.round(HALF * (1 - k / COURSES));
  for (let k = 0; k < COURSES; k++) {
    const y = EAVE + COURSE * k, zf = front(k), zb = 2 * RIDGE_Z - zf, zn = front(k + 1), T = zf - zn + 1;
    b(-80, y, zb, 80, y + COURSE, zf, red);
    b(-80, y, zb, 80, y + 2, zf, deep);
    for (let x = -80; x < 80; x += 8) {
      const c = pick([red, red, blush, deep], hash(x, k, 7));
      if (c !== red) { b(x, y + COURSE - 1, zf - T + 3, x + 8, y + COURSE, zf, c); b(x, y + COURSE - 1, zb, x + 8, y + COURSE, zb + T - 3, c); }
    }
    b(-80, y + COURSE - 1, zf - 1, 80, y + COURSE, zf, blush);
    b(-80, y + COURSE - 1, zb, 80, y + COURSE, zb + 1, blush);
    if (k === 0) { b(-80, y, zb, 80, y + 1, zf, dark); }
    if (zf - T > zb + T) for (const sx of [-1, 1]) {
      b(sx > 0 ? UP.x : -80, y, zb + T, sx > 0 ? 80 : -UP.x, y + COURSE, zf - T, 0);
      r.paint(plaster, (x, yy, z) => Math.abs(x) > UP.x - 1 && Math.abs(x) < UP.x && yy >= y && yy < y + COURSE && z > zb + T && z < zf - T);
      // barge boards under each verge step
      b(sx > 0 ? 78 : -80, y, zf - T, sx > 0 ? 80 : -78, y + 1, zf - T + 2, dark);
    }
  }
  const top = EAVE + COURSE * COURSES;
  b(-80, top, RIDGE_Z - 4, 80, top + 3, RIDGE_Z + 4, deep);
  b(-80, top + 2, RIDGE_Z - 3, 80, top + 3, RIDGE_Z + 3, red);
  b(-80, top, RIDGE_Z - 5, 80, top + 1, RIDGE_Z + 5, dark);
  b(-80, top + 3, RIDGE_Z - 2, -74, top + 5, RIDGE_Z + 2, brass); b(-79, top + 5, RIDGE_Z - 1, -76, top + 7, RIDGE_Z + 1, gold);
  // Gable timbers and a small attic window in each gable.
  for (const sx of [-1, 1]) {
    const w = face(r, 'x', sx, sx > 0 ? UP.x : -UP.x);
    w(RIDGE_Z - 1, RIDGE_Z + 2, EAVE, top - 2, 1, 2, oak);
    w(-40, 28, EAVE, EAVE + 2, 1, 2, dark);
    for (const z of [-24, 14]) w(z, z + 3, EAVE, EAVE + 16, 1, 2, oak);
    if (sx < 0) windowAt(r, lights, 'x', sx, -UP.x, RIDGE_Z - 6, EAVE + 7, 2, 2);
  }
}

// A dormer on the front slope: chalk cheeks, a leaded window, its own little tiled gable.
function dormer(r, lights, cx) {
  const b = r.box, zf = 38, y0 = EAVE + 5;
  b(cx - 11, y0, 8, cx + 11, 100, zf, plaster);
  b(cx - 11, y0, zf - 1, cx - 9, 100, zf + 1, oak); b(cx + 9, y0, zf - 1, cx + 11, 100, zf + 1, oak);
  windowAt(r, lights, 'z', 1, zf, cx - 7, y0 + 4, 3, 2);
  for (let k = 0; k < 6; k++) {
    const w = 14 - 2 * k, y = 99 + 2 * k;
    b(cx - w, y, 6, cx + w, y + 2, zf + 3, k % 2 ? red : deep);
    b(cx - w, y + 1, 6, cx - w + 2, y + 2, zf + 3, blush); b(cx + w - 2, y + 1, 6, cx + w, y + 2, zf + 3, blush);
    b(cx - w, y, zf + 1, cx + w, y + 2, zf + 3, oak);
    if (w > 4) b(cx - w + 3, y, zf, cx + w - 3, y + 2, zf + 3, 0);
  }
  b(cx - 1, 111, zf, cx + 1, 114, zf + 3, gold);
}

// The east gable chimney: a fat stone breast from the ground, shoulders, a stack through the verge, soot-dark cap.
function chimney(frame, roof) {
  const z0 = -19, z1 = 7, sz0 = -17, sz1 = 5, TOP = 138;
  const masonry = (s, x0, y0, x1, y1, a, c) => {
    s.box(x0, y0, a, x1, y1, c, shale);
    for (let y = y0; y < y1; y += 4) {
      const off = ((y - y0) / 4) % 2 ? 0 : 4;
      for (let z = a - off; z < c; z += 8) s.box(x1 - 1, y, Math.max(a, z), x1, Math.min(y + 3, y1), Math.min(c, z + 7), hash(z, y) < 0.5 ? rock : ash);
      s.box(x0, y, a, x1, Math.min(y + 3, y1), a + 1, hash(y, 1) < 0.5 ? rock : shale);
      s.box(x0, y, c - 1, x1, Math.min(y + 3, y1), c, hash(y, 2) < 0.5 ? rock : ash);
    }
  };
  masonry(frame, GF.x, 0, 80, 72, z0, z1);
  frame.box(GF.x, 72, z0, 80, 76, z1, ash);
  frame.box(GF.x, 76, z0 + 1, 80, 80, z1 - 1, rock);
  masonry(roof, 66, EAVE, 80, TOP - 8, sz0, sz1);
  roof.box(64, EAVE, sz0, 66, EAVE + 20, sz1, shale);
  roof.box(65, TOP - 8, sz0 - 1, 80, TOP - 5, sz1 + 1, ash);
  roof.box(66, TOP - 5, sz0, 80, TOP - 2, sz1, rock);
  roof.box(66, TOP - 3, sz0 - 1, 80, TOP, sz1 + 1, plum);
  roof.box(70, TOP - 6, sz0 + 3, 77, TOP, sz1 - 3, 0);
  roof.box(70, TOP - 6, sz0 + 3, 77, TOP - 5, sz1 - 3, plum);
}

export function tavern() {
  const frame = sculpt(-80, 0, -64, 80, 82, 64);
  const roof = sculpt(-80, PORCH_Y, -64, 80, 140, 64);
  const lights = sculpt(-80, 0, -64, 80, 110, 64);
  groundFloor(frame, lights);
  upperFloor(frame, lights);
  porch(frame, roof, lights);
  bell(frame);
  yard(frame);
  mainRoof(roof, lights);
  for (const cx of [-44, 44]) dormer(roof, lights, cx);
  chimney(frame, roof);
  const u = 1 / 16;
  return {
    frame, roof, lights, scale: 2 * VOXEL,
    footprint: [10, 8], doorZ: 4,
    door: {
      x: 0, z: 4, width: 2, height: DOOR_H * u, leafZ: LEAF * u,
      // the open porch under the porch roof (floor, posts, doorstep): the runtime's porch box for peeling the canopy
      porch: [-26 * u, 0, GF.z1 * u, 26 * u, PORCH_Y * u, 4],
    },
    // Body masses the runtime fades when they hide the player (the open porch stays out: standing in it must
    // not fade the inn). Ground floor, jettied upper floor with gallery, and the east chimney breast.
    cutawayBoxes: [
      [-GF.x * u - 0.125, 0, GF.z0 * u - 0.125, GF.x * u + 0.125, 3, GF.z1 * u + 0.125],
      [-UP.x * u - 0.0625, 2.75, UP.z0 * u - 0.0625, UP.x * u + 0.0625, UP.top * u, (UP.z1 + 8) * u],
      [GF.x * u, 0, -19 * u, 5, UP.top * u, 7 * u],
    ],
  };
}
