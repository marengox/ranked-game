// Drawing helpers for the head grid shared by the look modules: painting on the skull's surface, spikes, connectivity.
// All coordinates are MODEL space (see ../space.js); columns are x (0 = the centre line, voxel centres are integers on the
// head's lattice), rows are y. The face's rows are in ../anatomy.js FACE.
import { get, set, merge } from '../../engine.js';
import { boneFrame, grow } from '../space.js';
import { skull, ears, SKULL } from '../anatomy.js';

export const DEG = Math.PI / 180;
export const f = () => boneFrame('head');
export const az = (x, z) => Math.atan2(x, z - SKULL.cz) / DEG;

let skullGrid = null;
export const skullG = () => skullGrid ??= (() => { const g = f().grid(); f().fill(g, 'skin', skull); return g; })();
let earsGrid = null;
export const earsG = () => earsGrid ??= (() => { const g = f().grid(); f().fill(g, 'skin', ears); return g; })();

// the front-most skull voxel of the column at model x = c and the row y: its grid z (-1 when none)
export function frontZ(c, row) {
  const g = skullG(), fr = f(), gx = Math.floor(c + fr.origin[0] - fr.joint[0]), gy = row - fr.offset[1];
  for (let z = g.d - 1; z >= 0; z--) if (get(g, gx, gy, z)) return z;
  return -1;
}
// paint the voxel on the face's surface at column c, row, `proud` voxels in front of it (a no-op off the skull)
export function facePaint(g, c, row, mat, proud = 0) {
  const z = frontZ(c, row);
  if (z < 0) return;
  set(g, Math.floor(c - f().offset[0]), row - f().offset[1], z + proud, mat);
}
// paint a list of [column, row] pairs, and their mirror image across the centre line when mirror is true
export function facePaints(g, cells, mat, proud = 0, mirror = false) {
  for (const [c, r] of cells) { facePaint(g, c, r, mat, proud); if (mirror && c !== 0) facePaint(g, -c, r, mat, proud); }
}
// the cells [x, y, z] (model space, voxel centres) inside a shape that are outside the skull, as a grid
export function shapeGrid(mat, test) { const g = f().grid(); f().fillWhere(g, mat, test); return g; }
export const outsideSkull = (x, y, z) => skull(x, y, z) > 0;

// A spike is a stack of square cross-sections along its direction, snapped to voxel centres, tapering from 2r+1 voxels
// to one. Returns test(x, y, z) in model space. [azimuth, elevation, length, half width]
export function spikeShape([a, el, len, r]) {
  const d = [Math.sin(a * DEG) * Math.cos(el * DEG), Math.sin(el * DEG), Math.cos(a * DEG) * Math.cos(el * DEG)];
  const c = [SKULL.cx, SKULL.cy, SKULL.cz];
  let t = 0; while (skull(c[0] + d[0] * t, c[1] + d[1] * t, c[2] + d[2] * t) < 0 && t < 30) t += 0.25; // out to the skull's surface
  const boxes = [], snap = (v) => Math.floor(v) + 0.5;
  for (let k = -1; k <= len; k++) {
    const h = Math.max(0.5, r * (1 - Math.max(0, k) / (len + 1)) + 0.1);
    boxes.push([snap(c[0] + d[0] * (t + k)), snap(c[1] + d[1] * (t + k)), snap(c[2] + d[2] * (t + k)), h]);
  }
  return (x, y, z) => boxes.some(([bx, by, bz, h]) => Math.abs(x - bx) <= h && Math.abs(y - by) <= h && Math.abs(z - bz) <= h);
}

const N6 = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
// Remove the voxels of g that do not connect (6-neighbourhood) to the skull (or the ears): stair-stepped spike tips
// and loose bits. Returns g.
export function keepConnected(g, anchor = skullG()) {
  const at = (x, y, z) => (z * g.h + y) * g.w + x, seen = new Uint8Array(g.v.length), stack = [];
  for (let z = 0; z < g.d; z++) for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++)
    if (g.v[at(x, y, z)] && N6.some(([a, b, c]) => get(anchor, x + a, y + b, z + c))) { seen[at(x, y, z)] = 1; stack.push([x, y, z]); }
  while (stack.length) {
    const [x, y, z] = stack.pop();
    for (const [a, b, c] of N6) { const nx = x + a, ny = y + b, nz = z + c; if (nx >= 0 && ny >= 0 && nz >= 0 && nx < g.w && ny < g.h && nz < g.d && g.v[at(nx, ny, nz)] && !seen[at(nx, ny, nz)]) { seen[at(nx, ny, nz)] = 1; stack.push([nx, ny, nz]); } }
  }
  for (let i = 0; i < g.v.length; i++) if (g.v[i] && !seen[i]) g.v[i] = 0;
  return g;
}
export const copy = (g) => ({ w: g.w, h: g.h, d: g.d, v: g.v.slice() });
export { merge, grow };
