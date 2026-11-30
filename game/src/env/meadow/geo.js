// Low-poly geometry builders. Every UV is scaled by world size so one texel stays the same size everywhere.
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const flat = (g) => { const n = g.toNonIndexed(); g.dispose(); n.computeVertexNormals(); return n; };
const scaleUV = (g, su, sv) => { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv); return g; };

export function makeGeo(THREE) {
  const tf = (g, { p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1] } = {}) => {
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...p), new THREE.Quaternion().setFromEuler(new THREE.Euler(...r)), new THREE.Vector3(...s)));
    return g;
  };
  // plane of world size w x h, texture tile of tu x tv units
  const plane = (w, h, tu, tv, t) => tf(scaleUV(new THREE.PlaneGeometry(w, h), w / tu, h / tv), t);
  // closed box, texture tile tu x tv units on every face
  const box = (w, h, d, tu = 1, tv = 1, t) => {
    const g = new THREE.BoxGeometry(w, h, d); const uv = g.attributes.uv, dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
    for (let f = 0; f < 6; f++) for (let i = 0; i < 4; i++) { const k = f * 4 + i; uv.setXY(k, uv.getX(k) * dims[f][0] / tu, uv.getY(k) * dims[f][1] / tv); }
    return tf(g, t);
  };
  const crossQuad = (w, h) => mergeGeometries([tf(new THREE.PlaneGeometry(w, h), { p: [0, h / 2, 0] }), tf(new THREE.PlaneGeometry(w, h), { p: [0, h / 2, 0], r: [0, Math.PI / 2, 0] })]);

  // elliptical pad: a top disc at y = h and an open side wall from 0 to h. Top UVs are planar, side UVs tile every 2 units.
  function pad(rx, rz, h, seg) {
    const top = new THREE.CircleGeometry(1, seg); top.rotateX(-Math.PI / 2);
    const tp = top.attributes.position, tuv = top.attributes.uv;
    for (let i = 0; i < tp.count; i++) { const x = tp.getX(i), z = tp.getZ(i); tp.setXYZ(i, x * rx, h, z * rz); tuv.setXY(i, 0.5 + x / 2, 0.5 - z / 2); }
    const side = new THREE.CylinderGeometry(1, 1, h, seg, 1, true); side.translate(0, h / 2, 0);
    const sp = side.attributes.position, suv = side.attributes.uv, per = Math.PI * (3 * (rx + rz) - Math.sqrt((3 * rx + rz) * (rx + 3 * rz)));
    for (let i = 0; i < sp.count; i++) { sp.setXYZ(i, sp.getX(i) * rx, sp.getY(i), sp.getZ(i) * rz); suv.setXY(i, suv.getX(i) * per / 2, suv.getY(i)); }
    return { top, side };
  }

  const oakCrown = (k = 1) => flat(mergeGeometries([
    tf(new THREE.IcosahedronGeometry(1, 1), { p: [0, 2.55, 0], s: [1.3, 1.05, 1.3] }),
    tf(new THREE.IcosahedronGeometry(1, 1), { p: [0.85, 2.05, 0.2], s: [0.85, 0.75, 0.85], r: [0, 1, 0] }),
    tf(new THREE.IcosahedronGeometry(1, 1), { p: [-0.8, 2.15, -0.35], s: [0.8, 0.72, 0.8], r: [0, 2, 0] }),
    tf(new THREE.IcosahedronGeometry(1, 1), { p: [0.1, 3.2, -0.2], s: [0.75, 0.65, 0.75], r: [0, 3, 0] }),
  ].map((g) => scaleUV(g, 2 * k, 1.4 * k))));
  const trunk = () => { const g = new THREE.CylinderGeometry(0.14, 0.24, 1.9, 6); g.translate(0, 0.95, 0); return scaleUV(g, 1, 1); };
  const pineCones = (k = 1) => flat(mergeGeometries([[1.2, 1.75, 1.7], [0.95, 1.55, 2.5], [0.7, 1.4, 3.3]].map(([r, h, y]) => scaleUV(tf(new THREE.ConeGeometry(r, h, 7, 1, true), { p: [0, y - 0.1, 0] }), 2.2 * k, k))));
  const bush = () => flat(scaleUV(tf(new THREE.IcosahedronGeometry(0.62, 1), { p: [0, 0.35, 0], s: [1.25, 0.8, 1.1] }), 1.4, 1));
  const rock = () => flat(scaleUV(tf(new THREE.DodecahedronGeometry(0.5, 0), { p: [0, 0.18, 0], s: [1.15, 0.65, 0.85] }), 1, 1));

  return { flat, tf, plane, box, crossQuad, pad, oakCrown, trunk, pineCones, bush, rock, merge: mergeGeometries, scaleUV };
}
