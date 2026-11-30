// Geometry helpers for the glacier environment: seeded noise, flat shading, box-projected UVs, inverted-hull
// outlines, merging. Everything is low-poly and flat shaded.

export const rng = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
// Deterministic value in 0..1 from three numbers (quantised, so duplicated seam vertices agree).
export const hash3 = (x, y, z) => { const n = Math.sin(Math.round(x * 20) * 127.1 + Math.round(y * 20) * 311.7 + Math.round(z * 20) * 74.7) * 43758.5453; return n - Math.floor(n); };
export const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// Flat shading: unindex and recompute normals per face.
export function flat(g) { const n = g.index ? g.toNonIndexed() : g; n.computeVertexNormals(); return n; }

// Move vertices by a deterministic random offset (same position -> same offset, so seams stay closed).
export function jitter(g, amt, seed = 0, ay = 1) {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    p.setXYZ(i, x + (hash3(x, y, z + seed) - 0.5) * amt, y + (hash3(y, z, x + seed) - 0.5) * amt * ay, z + (hash3(z, x, y + seed) - 0.5) * amt);
  }
  return g;
}

// Box-projected UVs for a non-indexed geometry: each face is mapped along its dominant axis, so a pixel texture
// keeps one pixel size on every face. scale = texture repeats per world unit.
export function boxUV(g, scale) {
  const p = g.attributes.position, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i += 3) {
    const ax = (j) => p.getX(i + j), ay = (j) => p.getY(i + j), az = (j) => p.getZ(i + j);
    const nx = Math.abs((ay(1) - ay(0)) * (az(2) - az(0)) - (az(1) - az(0)) * (ay(2) - ay(0)));
    const ny = Math.abs((az(1) - az(0)) * (ax(2) - ax(0)) - (ax(1) - ax(0)) * (az(2) - az(0)));
    const nz = Math.abs((ax(1) - ax(0)) * (ay(2) - ay(0)) - (ay(1) - ay(0)) * (ax(2) - ax(0)));
    for (let j = 0; j < 3; j++) {
      let u, v;
      if (ny >= nx && ny >= nz) { u = ax(j); v = az(j); } else if (nx >= nz) { u = az(j); v = ay(j); } else { u = ax(j); v = ay(j); }
      uv[(i + j) * 2] = u * scale; uv[(i + j) * 2 + 1] = v * scale;
    }
  }
  g.setAttribute('uv', new (p.constructor)(uv, 2));
  return g;
}

// Remap a geometry's 0..1 UVs into a sub-rectangle of an atlas.
export function remapUV(g, u0, v0, u1, v1) {
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + (u1 - u0) * uv.getX(i), v0 + (v1 - v0) * uv.getY(i));
  return g;
}

// Concatenate non-indexed geometries that share position / normal / uv.
export function merge(THREE, list) {
  const gs = list.map((g) => (g.index ? g.toNonIndexed() : g));
  const n = gs.reduce((s, g) => s + g.attributes.position.count, 0);
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2);
  let o = 0;
  for (const g of gs) {
    pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3);
    if (g.attributes.uv) uv.set(g.attributes.uv.array, o * 2);
    o += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  for (const g of list) g.dispose();
  return out;
}

export function transform(THREE, g, { x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, ry = 0, rx = 0, rz = 0 } = {}) {
  const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
  g.applyMatrix4(m);
  return g;
}

// Inverted-hull outline: the same mesh pushed out along smoothed normals, drawn back-face only in the ink colour.
export function hull(THREE, g, t) {
  const h = g.index ? g.toNonIndexed() : g.clone();
  const p = h.attributes.position, nrm = new Map();
  const key = (i) => Math.round(p.getX(i) * 500) + ',' + Math.round(p.getY(i) * 500) + ',' + Math.round(p.getZ(i) * 500);
  const fn = new THREE.Vector3();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
    fn.crossVectors(b.sub(a), c.sub(a)).normalize();
    for (let j = 0; j < 3; j++) { const k = key(i + j); const v = nrm.get(k) ?? new THREE.Vector3(); v.add(fn); nrm.set(k, v); }
  }
  for (let i = 0; i < p.count; i++) {
    const v = nrm.get(key(i)).clone().normalize();
    p.setXYZ(i, p.getX(i) + v.x * t, p.getY(i) + v.y * t, p.getZ(i) + v.z * t);
  }
  return h;
}
