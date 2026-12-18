// The Map Room (capital library / parlour) exterior. OWNER: housed-cook-engmsq5 (art, task 3912).
// A pale ashlar hall under an octagonal ribbed dome: violet-slate tiles, gold ribs, a glowing lantern and a gold
// armillary globe on top (the Map Room icon). Lower hipped wings either side, a two-column portico with a pediment
// carrying a carved compass rose, and a recessed round-arched violet door with a lit fanlight.
// Voxels of 2 * VOXEL (16 per cell): footprint 10 x 8 cells = x [-80, 80], z [-64, 64], origin on the ground at the
// footprint centre, door on +Z. frame = walls and portico (up to the eaves at y 80 / wings 50), roof = parapet, drum,
// dome, lantern, finial and the wing roofs, lights = emissive glass and lantern cores only.
import { sculpt, mix } from '../../../home/art/lib/furniture-b.js';
import { VOXEL } from '../../../voxel/contract.js';

const plum = '#442637', brass = '#c77621', gold = '#ffb739', shine = '#ffec8f', glow = '#ffbb55', cream = '#fff1c7';
const rock = '#a77b72', ash = '#cc9b83', stone = '#c3b9b0', chalk = '#ffe2bc', slate = '#3d4768';
const vDeep = '#41325e', vMid = '#60438b', vLight = '#9865ba';
const vDusk = mix(vMid, vDeep, 0.45);
const pale = mix(stone, chalk, 0.45);
const ashlar = [stone, mix(stone, chalk, 0.22), mix(stone, ash, 0.25)];
const STONE = '#c3b9b1'; // placeholder colour for wall stone, repainted into ashlar courses at the end

const S = 16;
const CX = 0, CZ = -2; // drum, dome and lantern axis
const oct = (a, b) => { a = Math.abs(a); b = Math.abs(b); return Math.max(a, b, (a + b) * Math.SQRT1_2); };
// distance from the nearest of the octagon's eight corners (22.5 + 45k degrees), across the rib
const ribGap = (dx, dz) => {
  const a = Math.atan2(dz, dx), step = Math.PI / 4, c = Math.PI / 8 + step * Math.round((a - Math.PI / 8) / step);
  return Math.hypot(dx, dz) * Math.abs(Math.sin(a - c));
};

// An octagonal course about (CX, CZ): voxels whose centre lies within octagon radius r (and keep), from y0 to y1.
function course(s, y0, y1, r, c, keep = () => true) {
  const R = Math.ceil(r) + 1;
  for (let z = CZ - R; z <= CZ + R; z++) for (let x = CX - R; x <= CX + R; x++) {
    const dx = x + 0.5 - CX, dz = z + 0.5 - CZ;
    if (oct(dx, dz) <= r && keep(dx, dz)) s.box(x, y0, z, x + 1, y1, z + 1, c);
  }
}
// fill limited to a region (sculpt.fill scans the whole grid)
function region(s, x0, y0, z0, x1, y1, z1, c, test) {
  for (let z = z0; z < z1; z++) for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++)
    if (test(x + 0.5, y + 0.5, z + 0.5)) s.box(x, y, z, x + 1, y + 1, z + 1, c);
}

// A wall face: u runs along the wall, v is height, w is depth into the wall from its outer plane (negative = proud).
function face(s, dir, plane) {
  return (u0, v0, w0, u1, v1, w1, c) => {
    if (dir === 'z+') s.box(u0, v0, plane - w1, u1, v1, plane - w0, c);
    else if (dir === 'z-') s.box(-u1, v0, plane + w0, -u0, v1, plane + w1, c);
    else if (dir === 'x+') s.box(plane - w1, v0, -u1, plane - w0, v1, -u0, c);
    else s.box(plane + w0, v0, u0, plane + w1, v1, u1, c);
  };
}

// Tall round-arched window: reveal `depth` deep, glass (lights) behind a mullion and transom, chalk surround, violet
// sill and keystone.
function archWindow(F, L, cu, v0, hw, spring, { depth = 3, key = vMid } = {}) {
  const inside = (u, v, r, lo) => {
    const du = u + 0.5 - cu, dv = v + 0.5 - spring;
    return v >= lo && Math.abs(du) <= r && (dv <= 0 || du * du + dv * dv <= r * r);
  };
  for (let u = cu - hw - 3; u < cu + hw + 3; u++) for (let v = v0 - 3; v < spring + hw + 4; v++) {
    if (inside(u, v, hw, v0)) {
      F(u, v, 0, u + 1, v + 1, depth + 1, 0);
      const bar = Math.abs(u + 0.5 - cu) < 1 || v === spring - 1;
      if (bar) F(u, v, depth, u + 1, v + 1, depth + 1, vDeep);
      else L(u, v, depth, u + 1, v + 1, depth + 1, v >= spring ? shine : glow);
    } else if (inside(u, v, hw + 2, v0)) F(u, v, -1, u + 1, v + 1, 0, chalk);
  }
  F(cu - hw - 3, v0 - 2, -2, cu + hw + 3, v0, 0, key);
  F(cu - hw - 3, v0 - 1, -2, cu + hw + 3, v0, -1, vLight);
  F(cu - 2, spring + hw - 1, -2, cu + 2, spring + hw + 3, 0, key);
}
// Round oculus with a cross of glazing bars.
function oculus(F, L, cu, cv, r, depth = 3) {
  for (let u = cu - r - 3; u < cu + r + 3; u++) for (let v = cv - r - 3; v < cv + r + 3; v++) {
    const d = Math.hypot(u + 0.5 - cu, v + 0.5 - cv);
    if (d <= r) {
      F(u, v, 0, u + 1, v + 1, depth + 1, 0);
      if (Math.abs(u + 0.5 - cu) < 1 || Math.abs(v + 0.5 - cv) < 1) F(u, v, depth, u + 1, v + 1, depth + 1, vDeep);
      else L(u, v, depth, u + 1, v + 1, depth + 1, glow);
    } else if (d <= r + 2) F(u, v, -1, u + 1, v + 1, 0, d > r + 1 ? chalk : vMid);
  }
}

// x in [-80, 80], z in [-64, 64]; central block x +-46, z [-44, 40]; wings x 46..78, z [-36, 22]; portico z 40..64.
export function mapRoom() {
  const frame = sculpt(-80, 0, -64, 80, 96, 64);
  const roof = sculpt(-80, 48, -64, 80, 160, 64);
  const lights = sculpt(-80, 0, -64, 80, 160, 64);
  const b = frame.box, r = roof.box, l = lights.box;

  // ---- masses ----
  b(-46, 0, -44, 46, 76, 40, STONE);                                  // central hall
  for (const sx of [-1, 1]) {
    const [x0, x1] = sx < 0 ? [-78, -46] : [46, 78];
    b(x0, 0, -36, x1, 46, 22, STONE);                                 // wing
    b(sx < 0 ? -79 : 46, 0, -37, sx < 0 ? -46 : 79, 5, 23, rock);     // wing plinth
    b(sx < 0 ? -79 : 46, 5, -37, sx < 0 ? -46 : 79, 6, 23, ash);
    b(x0, 40, -36, x1, 44, 22, vMid);                                 // violet frieze
    b(x0, 43, -36, x1, 44, 22, vLight);
    b(sx < 0 ? -80 : 46, 44, -38, sx < 0 ? -46 : 80, 48, 24, chalk);  // wing cornice
    b(sx < 0 ? -80 : 46, 44, -38, sx < 0 ? -46 : 80, 45, 24, pale);
  }
  b(-47, 0, -45, 47, 5, 41, rock);                                    // central plinth
  b(-47, 5, -45, 47, 6, 41, ash);
  b(-47, 44, -45, 47, 46, 41, chalk);                                 // string course
  b(-46, 68, -44, 46, 74, 40, vMid);                                  // frieze
  b(-46, 73, -44, 46, 74, 40, vLight);
  for (let x = -42; x <= 42; x += 7) b(x - 1, 70, 40, x + 1, 72, 41, gold);
  b(-48, 74, -46, 48, 80, 42, chalk);                                 // cornice
  b(-48, 74, -46, 48, 76, 42, pale);
  b(-44, 79, -42, 44, 80, 38, slate);                                 // leads behind the parapet
  // quoins on the central block
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (let k = 1; k < 11; k++) {
    const y = 6 * k, long = k % 2, xe = sx * 46, ze = sz < 0 ? -44 : 40;
    const lx = long ? 9 : 4, lz = long ? 4 : 9;
    b(Math.min(xe, xe - sx * lx), y, Math.min(ze, ze - sz * lz), Math.max(xe, xe - sx * lx), y + 5, Math.max(ze, ze - sz * lz), pale);
  }

  // ---- windows ----
  const front = face(frame, 'z+', 40), frontL = face(lights, 'z+', 40);
  for (const x of [-38, 38]) {
    archWindow(front, frontL, x, 12, 4, 46);
    oculus(front, frontL, x, 63, 3);
  }
  const back = face(frame, 'z-', -44), backL = face(lights, 'z-', -44);
  for (const u of [-34, -12, 12, 34]) archWindow(back, backL, u, 12, 4, 46);
  for (const sx of [-1, 1]) {
    const wf = face(frame, 'z+', 22), wl = face(lights, 'z+', 22);
    const wb = face(frame, 'z-', -36), wbl = face(lights, 'z-', -36);
    for (const x of [55, 69]) { archWindow(wf, wl, sx * x, 12, 4, 32); archWindow(wb, wbl, -sx * x, 12, 4, 32); }
    const ef = face(frame, sx > 0 ? 'x+' : 'x-', sx * 78), el = face(lights, sx > 0 ? 'x+' : 'x-', sx * 78);
    archWindow(ef, el, sx > 0 ? 7 : -7, 12, 5, 31);
  }

  // ---- door: round arch, leaves recessed at z 32..34 ----
  const DOOR_HW = 19, SPRING = 36, LEAF = 34;
  const inArch = (x, y, hw = DOOR_HW) => Math.abs(x) <= hw && (y <= SPRING || x * x + (y - SPRING) ** 2 <= hw * hw);
  region(frame, -DOOR_HW - 1, 1, LEAF, DOOR_HW + 1, SPRING + DOOR_HW + 1, 42, 0, (x, y) => inArch(x, y));
  region(frame, -24, 1, 40, 24, 62, 42, chalk, (x, y) => !inArch(x, y) && inArch(x, y, 23));       // archivolt
  b(-2, 54, 40, 2, 60, 42, vMid);                                                                   // keystone
  b(-1, 55, 41, 1, 59, 42, gold);
  for (let y = 1; y < SPRING + DOOR_HW + 1; y++) for (let x = -DOOR_HW - 1; x <= DOOR_HW; x++) {
    const px = x + 0.5, py = y + 0.5;
    if (!inArch(px, py)) continue;
    if (y < 38) {                                                                                   // leaves
      const ax = Math.abs(px), stile = ax < 1.5 || ax > DOOR_HW - 2.5, rail = y < 3 || (y >= 19 && y < 21) || y >= 36;
      const handle = Math.abs(ax - 3.5) < 1 && y >= 17 && y < 23;
      b(x, y, LEAF - 2, x + 1, y + 1, LEAF, handle ? brass : stile || rail ? plum : (y + Math.floor(ax / 4)) % 9 ? vMid : vDusk);
    } else {                                                                                        // fanlight
      const dy = py - 38, d = Math.hypot(px, dy), a = Math.atan2(dy, px);
      const spoke = [1, 2, 3, 4, 5].some((k) => Math.abs(Math.sin(a - (k * Math.PI) / 6)) * d < 0.8);
      if (d < 4 || spoke || y < 39) b(x, y, LEAF - 2, x + 1, y + 1, LEAF, d < 4 ? gold : vDeep);
      else { b(x, y, LEAF - 2, x + 1, y + 1, LEAF, 0); l(x, y, LEAF - 2, x + 1, y + 1, LEAF - 1, d > 13 ? glow : shine); }
    }
  }

  // ---- portico: two columns, entablature, pediment with a compass rose ----
  b(-34, 0, 41, 34, 1, 64, ash);                                        // flags, one voxel high
  for (const sx of [-1, 1]) {
    const c = sx * 28;
    b(c - 3, 1, 40, c + 3, 62, 42, pale);                                // pilaster on the wall
    b(c - 4, 1, 54, c + 4, 4, 62, ash);                                  // column base
    b(c - 3, 4, 55, c + 3, 6, 61, chalk);
    region(frame, c - 4, 6, 54, c + 4, 57, 62, pale, (x, y, z) => oct(x - c, z - 58) <= 2.9);
    region(frame, c - 4, 6, 54, c + 4, 57, 62, chalk, (x, y, z) => oct(x - c, z - 58) <= 2.9 && x - c < -1);
    b(c - 3, 56, 55, c + 3, 58, 61, gold);                               // capital
    b(c - 4, 58, 54, c + 4, 62, 62, chalk);
    // hanging lantern between column and door
    const u = sx * 20;
    b(u, 58, 58, u + 1, 62, 59, plum);
    b(u - 3, 55, 56, u + 4, 58, 61, brass);
    b(u - 2, 58, 57, u + 3, 59, 60, gold);
    for (const ex of [u - 2, u + 2]) for (const ez of [56, 60]) b(ex, 48, ez, ex + 1, 55, ez + 1, brass);
    l(u - 2, 48, 57, u + 3, 55, 60, glow);
    l(u - 1, 51, 57, u + 2, 55, 60, shine);
    b(u - 2, 46, 56, u + 3, 48, 61, brass);
    b(u, 45, 58, u + 1, 46, 59, gold);
  }
  b(-33, 62, 40, 33, 66, 63, chalk);                                     // architrave
  b(-33, 66, 40, 33, 70, 63, vMid);                                      // frieze
  for (let x = -30; x <= 30; x += 6) b(x - 1, 67, 63, x + 1, 69, 64, gold);
  b(-34, 70, 40, 34, 72, 64, chalk);                                     // cornice
  const PED = 72, PHW = 34, SLOPE = 1.6;
  for (let y = PED; y < PED + 22; y++) {
    const hw = Math.round(PHW - (y - PED) * SLOPE);
    if (hw < 2) break;
    b(-hw, y, 40, hw, y + 1, 64, (y - PED) % 2 ? vMid : vDusk);           // tiled pitch running back to the hall
    b(-hw, y, 61, hw, y + 1, 64, chalk);                                 // raking cornice face
    if (hw > 4) { b(-hw + 4, y, 61, hw - 4, y + 1, 64, 0); b(-hw + 4, y, 61, hw - 4, y + 1, 62, vDeep); } // tympanum
  }
  b(-34, PED, 61, 34, PED + 1, 64, chalk);
  // compass rose (an eight-point star: gold cardinals, chalk ordinals, shine boss) in a brass ring
  const RX = 0, RY = 80.5;
  for (let y = PED + 1; y < PED + 18; y++) for (let x = -10; x < 10; x++) {
    const dx = x + 0.5 - RX, dy = y + 0.5 - RY, d = Math.hypot(dx, dy), a = Math.atan2(dy, dx);
    const star = (n, R, r0, rot) => { let t = ((a - rot) % (2 * Math.PI / n) + 2 * Math.PI) % (2 * Math.PI / n); const h = Math.PI / n; t = t < h ? t / h : (2 * h - t) / h; return d <= R + (r0 - R) * t; };
    let c = 0;
    if (d < 1.3) c = shine;
    else if (star(4, 7.6, 1.2, 0)) c = Math.abs(dx) < Math.abs(dy) && dy > 0 ? shine : gold;
    else if (star(4, 5.2, 1.3, Math.PI / 4)) c = cream;
    else if (d >= 5.6 && d < 6.6) c = brass;
    if (c) b(x, y, 62, x + 1, y + 1, 63, c);
  }
  b(-2, PED + 20, 59, 2, PED + 22, 63, gold);                            // acroterion
  b(-1, PED + 22, 60, 1, PED + 23, 62, shine);

  // ---- roof: parapet, drum, dome, lantern, armillary ----
  for (const [x0, z0, x1, z1] of [[-47, -45, 47, -43], [-47, 39, 47, 41], [-47, -45, -45, 41], [45, -45, 47, 41]]) {
    r(x0, 80, z0, x1, 83, z1, pale);
    r(x0, 83, z0, x1, 84, z1, chalk);
  }
  r(-42, 80, -40, 42, 82, 36, slate);                                  // stepped slate podium under the drum
  r(-38, 82, -36, 38, 84, 32, vDusk);
  course(roof, 80, 84, 33, ash);
  course(roof, 84, 85, 32, chalk);
  course(roof, 85, 97, 30, stone);
  course(roof, 85, 97, 31, pale, (dx, dz) => ribGap(dx, dz) < 1.6);    // corner pilasters
  for (const [dir, plane, cu] of [['z+', CZ + 30, CX], ['z-', CZ - 30, -CX], ['x+', CX + 30, -CZ], ['x-', CX - 30, CZ]])
    archWindow(face(roof, dir, plane), face(lights, dir, plane), cu, 87, 3, 92, { depth: 2 });
  course(roof, 97, 99, 32, chalk);
  course(roof, 99, 101, 33, pale);
  const D0 = 101, R0 = 31, H = 27;
  for (let k = 0; ; k++) {
    const y = D0 + 3 * k, t = (y + 1.5 - D0) / H;
    if (t >= 1) break;
    const rr = R0 * Math.sqrt(1 - t * t);
    if (rr < 7) break;
    const top = Math.min(y + 3, 127);
    course(roof, y, top, rr, k % 2 ? vDusk : vMid);                                                // violet-slate courses
    course(roof, y, top, rr + 1.2, gold, (dx, dz) => ribGap(dx, dz) < 1.4);                       // gold ribs
  }
  course(roof, 127, 129, 9.5, chalk);                                   // lantern
  course(roof, 129, 138, 7.5, chalk, (dx, dz) => ribGap(dx, dz) < 1.5 && oct(dx, dz) > 6);    // eight posts round the glow
  course(lights, 129, 138, 6, glow);
  course(lights, 134, 138, 6, shine);
  course(roof, 138, 140, 9.5, chalk);
  course(roof, 140, 141, 9.5, gold, (dx, dz) => oct(dx, dz) > 8.5);
  [[141, 143, 7.5], [143, 145, 5.5], [145, 146, 3.5]].forEach(([y0, y1, rr], i) => {
    course(roof, y0, y1, rr, i % 2 ? vMid : vDusk);
    course(roof, y0, y1, rr + 1, gold, (dx, dz) => ribGap(dx, dz) < 1.2);
  });
  course(roof, 146, 148, 1.6, gold);
  // armillary sphere: equator and two meridians round a violet globe, on a gold stem
  const AY = 152.5;
  region(roof, CX - 8, 146, CZ - 8, CX + 8, 160, CZ + 8, gold, (x, y, z) => {
    const dx = x - CX, dy = y - AY, dz = z - CZ, d2 = dx * dx + dy * dy + dz * dz;
    const ring = (c) => (Math.sqrt(Math.max(0, d2 - c * c)) - 6) ** 2 + c * c <= 1.05; // c: distance from the ring's plane
    return ring(dy) || ring((dz - dx) * Math.SQRT1_2) || ring((dz + dx) * Math.SQRT1_2);   // equator, two diagonal meridians
  });
  region(roof, CX - 4, 148, CZ - 4, CX + 4, 157, CZ + 4, vLight, (x, y, z) => Math.hypot(x - CX, y - AY, z - CZ) <= 3.3);
  region(roof, CX - 4, 148, CZ - 4, CX + 4, 157, CZ + 4, shine, (x, y, z) => Math.hypot(x - CX, y - AY, z - CZ) <= 3.3 && y > AY + 1.5 && x < CX + 1);
  roof.box(CX, 158, CZ, CX + 1, 160, CZ + 1, shine);

  // wing roofs: hipped, stepped violet courses under a chalk ridge, abutting the hall
  for (const sx of [-1, 1]) {
    for (let i = 0; ; i++) {
      const y = 48 + 3 * i, xo = 80 - 2 * i, z0 = -38 + 4 * i, z1 = 24 - 4 * i;
      if (z1 - z0 < 4) break;
      const top = z1 - z0 < 10;
      const [x0, x1] = sx < 0 ? [-xo, -46] : [46, xo];
      r(x0, y, z0, x1, y + 3, z1, top ? chalk : i % 2 ? vDusk : vMid);
      if (i === 0) r(x0, y + 2, z0, x1, y + 3, z1, vLight);
    }
  }

  // ---- ashlar: repaint the wall stone in staggered courses ----
  frame.paint((x, y, z, cur) => {
    if (cur !== STONE) return null;
    const row = Math.floor(y / 6), col = Math.floor((x + z + 400 + (row % 2) * 7) / 14);
    return ashlar[(col * 7 + row * 3) % 3];
  }, () => true);

  return {
    frame, roof, lights,
    scale: 2 * VOXEL,
    footprint: [10, 8],
    doorZ: 4,
    door: { x: 0, z: 4, width: 2, height: (SPRING + DOOR_HW) / S },
    // world units, local: the central hall and the two wings (the runtime fades these when they hide the player)
    cutawayBoxes: [
      [-46 / S, 0, -44 / S, 46 / S, 80 / S, 40 / S],
      [-80 / S, 0, -38 / S, -46 / S, 50 / S, 24 / S],
      [46 / S, 0, -38 / S, 80 / S, 50 / S, 24 / S],
    ],
  };
}
