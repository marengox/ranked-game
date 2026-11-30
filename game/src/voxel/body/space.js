// Model-space drawing for bone grids. Pure (no DOM, no three.js).
// Bone grids are small and each has its own origin, so drawing in grid coordinates means constant conversions and
// mirrored arms and legs. Instead, shapes and dots are written in MODEL space (feet on y = 0, x = the character's
// left, z = forward; see skeleton.js) and a frame converts them to the bone's grid:
//
//   const f = boneFrame('torso');
//   const g = f.grid();                              // an empty Grid3 of exactly GRIDS.torso.size
//   f.fill(g, '#b49d6e', sdBox(0, 19, 0.5, 8, 6.5, 5.5, 2));   // every voxel whose centre is inside the shape
//   f.dot(g, '#7c94b6', -3, 21, 5.5);                // the voxel that contains the model point
//
// Shapes are signed distance functions (x, y, z) -> distance, negative inside, so a layer that hugs the body is
// just grow(bodyShape, 1) (1 voxel thicker), and union / inter / sub combine them.
import { Grid3, fill, set, get } from '../engine.js';
import { GRIDS, jointWorld } from './skeleton.js';

// ---- shapes ----
// Rounded box: centre, half extents, corner radius.
export const sdBox = (cx, cy, cz, hx, hy, hz, r = 0) => (x, y, z) => {
  const qx = Math.abs(x - cx) - (hx - r), qy = Math.abs(y - cy) - (hy - r), qz = Math.abs(z - cz) - (hz - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - r;
};
// Ellipsoid (approximate distance, exact zero level).
export const sdEll = (cx, cy, cz, rx, ry, rz) => (x, y, z) => {
  const px = (x - cx) / rx, py = (y - cy) / ry, pz = (z - cz) / rz;
  const k0 = Math.hypot(px, py, pz), k1 = Math.hypot(px / rx, py / ry, pz / rz);
  return k1 === 0 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
};
// Capsule between two points; r is the radius at a, r2 (default r) at b (a tapered limb or spike).
export const sdCap = ([ax, ay, az], [bx, by, bz], r, r2 = r) => (x, y, z) => {
  const dx = bx - ax, dy = by - ay, dz = bz - az, L = dx * dx + dy * dy + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy + (z - az) * dz) / L));
  return Math.hypot(x - ax - t * dx, y - ay - t * dy, z - az - t * dz) - (r + (r2 - r) * t);
};
// Cylinder along y through (cx, cz), radius r, from y0 to y1.
export const sdCylY = (cx, cz, r, y0, y1) => (x, y, z) => Math.max(Math.hypot(x - cx, z - cz) - r, y0 - y, y - y1);
export const union = (...s) => (x, y, z) => Math.min(...s.map((f) => f(x, y, z)));
export const inter = (...s) => (x, y, z) => Math.max(...s.map((f) => f(x, y, z)));
export const sub = (a, b) => (x, y, z) => Math.max(a(x, y, z), -b(x, y, z));
export const grow = (s, n) => (x, y, z) => s(x, y, z) - n;
export const shell = (s, n) => sub(grow(s, n), s); // the layer between s and s grown by n
export const mirrorShape = (s) => (x, y, z) => s(-x, y, z); // left <-> right
export const above = (y0) => (x, y, z) => y0 - y;  // a half-space: y >= y0
export const below = (y0) => (x, y, z) => y - y0;  // y < y0

// ---- frames ----
const frames = {};
export function boneFrame(bone) {
  if (frames[bone]) return frames[bone];
  const { size, origin } = GRIDS[bone], j = jointWorld(bone);
  const d = [j[0] - origin[0], j[1] - origin[1], j[2] - origin[2]]; // model = grid + d
  const f = {
    bone, size, origin, joint: j, offset: d,
    grid: () => Grid3(...size),
    toModel: (gx, gy, gz) => [gx + d[0], gy + d[1], gz + d[2]],
    toGrid: (x, y, z) => [x - d[0], y - d[1], z - d[2]],
    // fill every voxel whose centre is inside the shape (a signed distance function, see above)
    fill: (g, mat, shape) => fill(g, mat, (x, y, z) => shape(x + d[0], y + d[1], z + d[2]) <= 0),
    // like fill, with a boolean test in model space: (x, y, z) => boolean
    fillWhere: (g, mat, test) => fill(g, mat, (x, y, z) => test(x + d[0], y + d[1], z + d[2])),
    // the voxel containing the model point (voxels outside the grid are ignored)
    dot: (g, mat, x, y, z) => { set(g, Math.floor(x - d[0]), Math.floor(y - d[1]), Math.floor(z - d[2]), mat); return g; },
    at: (g, x, y, z) => get(g, Math.floor(x - d[0]), Math.floor(y - d[1]), Math.floor(z - d[2])),
    // is the model point inside the grid's box
    contains: (x, y, z) => x >= d[0] && y >= d[1] && z >= d[2] && x < d[0] + size[0] && y < d[1] + size[1] && z < d[2] + size[2],
  };
  frames[bone] = f;
  return f;
}
