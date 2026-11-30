// Geometry helpers for the haunted environment: merging, texel-density UVs, and the broken tower wall.
// Every function takes the THREE namespace (the environment never imports three itself).

export function merge(THREE, geos) {
  const P = [], N = [], U = [];
  for (const g0 of geos) {
    const g = g0.index ? g0.toNonIndexed() : g0, p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      P.push(p.getX(i), p.getY(i), p.getZ(i)); N.push(n.getX(i), n.getY(i), n.getZ(i)); U.push(u ? u.getX(i) : 0, u ? u.getY(i) : 0);
    }
    if (g !== g0) g.dispose();
    g0.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  return out;
}

// Move / rotate a geometry in place and return it.
export function place(THREE, g, x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0) {
  const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1));
  g.applyMatrix4(m);
  return g;
}

// A box whose UVs follow world size: one texture tile covers 'tile' world units on every face.
export function texBox(THREE, w, h, d, tile = 1, tileV = tile) {
  const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv, sz = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let i = 0; i < 4; i++) { const k = f * 4 + i; uv.setXY(k, uv.getX(k) * sz[f][0] / tile, uv.getY(k) * sz[f][1] / tileV); }
  return g;
}

// A cylinder (or cone) whose side UVs wrap by circumference / tile; cap UVs stay 0..1. groups: 0 side, 1 top cap, 2 bottom cap.
export function texCyl(THREE, rt, rb, h, seg, tile = 1, tileV = tile, capTile = 0) {
  const g = new THREE.CylinderGeometry(rt, rb, h, seg), uv = g.attributes.uv, side = g.groups[0], c = 2 * Math.PI * Math.max(rt, rb);
  if (capTile) for (const grp of g.groups.slice(1)) for (let i = grp.start; i < grp.start + grp.count; i++) { const k = g.index.getX(i); uv.setXY(k, uv.getX(k) * 2 * Math.max(rt, rb) / capTile, uv.getY(k) * 2 * Math.max(rt, rb) / capTile); }
  for (let i = side.start; i < side.start + side.count; i++) { const k = g.index.getX(i); uv.setXY(k, uv.getX(k) * c / tile, uv.getY(k) * h / tileV); }
  return g;
}

// Quad from 4 points; winding is corrected so the face points along 'want'.
function quad(out, pts, want, uvs) {
  const [a, b, c] = pts, ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  let order = [0, 1, 2, 0, 2, 3];
  if (nx * want[0] + ny * want[1] + nz * want[2] < 0) order = [0, 2, 1, 0, 3, 2];
  for (const i of order) { out.P.push(...pts[i]); out.N.push(...want); out.U.push(...uvs[i]); }
}

// The broken ring wall: a concave inner face (looking at the stage), outer face, top and step faces, in segments.
// angle 0 = straight behind the boss (-z); x = cx + r sin a, z = cz - r cos a. height(a) gives each segment's height.
export function wallRing(THREE, { cx, cz, r, thick, a0, a1, segs, height, tile = 2, base = 0 }) {
  const out = { P: [], N: [], U: [] }, da = (a1 - a0) / segs, hs = [];
  const at = (a, rad, y) => [cx + rad * Math.sin(a), y, cz - rad * Math.cos(a)];
  for (let i = 0; i < segs; i++) hs.push(height(a0 + (i + 0.5) * da, i));
  for (let i = 0; i < segs; i++) {
    const A = a0 + i * da, B = A + da, M = (A + B) / 2, h = hs[i], R2 = r + thick;
    const nin = [-Math.sin(M), 0, Math.cos(M)], nout = [Math.sin(M), 0, -Math.cos(M)];
    const uA = (r * A) / tile, uB = (r * B) / tile, uA2 = (R2 * A) / tile, uB2 = (R2 * B) / tile, v0 = base / tile, v1 = h / tile;
    quad(out, [at(A, r, base), at(B, r, base), at(B, r, h), at(A, r, h)], nin, [[uA, v0], [uB, v0], [uB, v1], [uA, v1]]);
    quad(out, [at(A, R2, base), at(B, R2, base), at(B, R2, h), at(A, R2, h)], nout, [[uA2, v0], [uB2, v0], [uB2, v1], [uA2, v1]]);
    quad(out, [at(A, r, h), at(B, r, h), at(B, R2, h), at(A, R2, h)], [0, 1, 0], [[uA, 0], [uB, 0], [uB2, thick / tile], [uA2, thick / tile]]);
    // step faces toward the lower neighbour
    for (const [j, ang] of [[i - 1, A], [i + 1, B]]) {
      const hj = j < 0 || j >= segs ? base : hs[j];
      if (hj < h) {
        const dir = ang === A ? [-Math.cos(M), 0, -Math.sin(M)] : [Math.cos(M), 0, Math.sin(M)];
        quad(out, [at(ang, r, hj), at(ang, R2, hj), at(ang, R2, h), at(ang, r, h)], dir, [[0, hj / tile], [thick / tile, hj / tile], [thick / tile, h / tile], [0, h / tile]]);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(out.P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(out.N, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(out.U, 2));
  return g;
}
