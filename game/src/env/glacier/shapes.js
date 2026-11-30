// Low-poly shapes of the glacier: terrain, peaks, pines, crystals, boulders, drifts, podium blocks.
// Pure geometry (no materials). Units are world units; y = 0 is the top of the ice-floe plate the stage stands on.
import { rng, hash3, smooth, flat, jitter, boxUV, remapUV, merge, transform } from './geometry.js';

export const PLATE_R = 7.4;

// Height of the snowfield around the plate: a hollow just outside the plate, then rolling foothills.
export function groundY(x, z) {
  const r = Math.hypot(x, z);
  const h1 = Math.sin(x * 0.21 + 1.3) * Math.cos(z * 0.17) + 0.6 * Math.sin(x * 0.09 + z * 0.13 + 2) + 0.35 * Math.sin(x * 0.43 - z * 0.37);
  const near = Math.pow(smooth(9, 36, r), 1.3) * 3.6 * (0.55 + 0.45 * h1);
  const far = smooth(30, 70, r) * 6 * (0.6 + 0.4 * Math.sin(x * 0.07 - z * 0.05 + 1));
  return -0.45 + Math.max(0, near + far) - smooth(PLATE_R + 0.2, PLATE_R + 1.6, r) * 0 ;
}

export function terrain(THREE) {
  const radii = [PLATE_R - 0.6, PLATE_R + 0.5, 9.5, 11.5, 14, 17, 20.5, 25, 30, 36, 43, 51, 60, 70, 80, 95, 112, 135, 160], seg = 64, r = rng(3);
  const pos = [], idx = [];
  radii.forEach((rad, k) => {
    for (let i = 0; i < seg; i++) {
      const a = (i + (k % 2 ? 0.5 : 0) + (k > 1 ? (r() - 0.5) * 0.5 : 0)) / seg * Math.PI * 2, rr = rad * (k > 1 ? 1 + (r() - 0.5) * 0.06 : 1);
      const x = Math.sin(a) * rr, z = Math.cos(a) * rr;
      pos.push(x, k === 0 ? -0.5 : groundY(x, z), z);
    }
  });
  for (let k = 0; k + 1 < radii.length; k++) for (let i = 0; i < seg; i++) {
    const a = k * seg + i, b = k * seg + (i + 1) % seg, c = (k + 1) * seg + i, d = (k + 1) * seg + (i + 1) % seg;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  const f = flat(g); boxUV(f, 1 / 8);
  return f;
}

// An irregular faceted peak. u wraps twice round, v runs foot (0) to peak (1) over the mountain texture.
export function peak(THREE, { x = 0, z = 0, r = 10, h = 20, sides = 7, rings = 6, seed = 1, lean = 0.12, base = -3, vScale = 0.9 }) {
  const g = new THREE.CylinderGeometry(0.02, 1, 1, sides, rings, true), p = g.attributes.position, uv = g.attributes.uv, rot = seed * 1.7;
  for (let i = 0; i < p.count; i++) {
    const t = p.getY(i) + 0.5, th = Math.atan2(p.getX(i), p.getZ(i));
    const spur = 1 + 0.38 * Math.sin(3 * th + rot) * (1 - t) + 0.2 * Math.sin(5 * th - rot * 2);
    const noise = 0.82 + 0.4 * hash3(Math.round(th * 4), Math.round(t * 6), seed);
    const rad = r * (0.04 + Math.pow(1 - t, 0.9)) * spur * noise;
    const yy = base + t * (h - base) + (hash3(th * 3, t * 5, seed + 4) - 0.5) * 0.06 * h * (t < 0.98 ? 1 : 0);
    p.setXYZ(i, Math.sin(th) * rad + lean * h * t * t * Math.sin(rot), yy, Math.cos(th) * rad + lean * h * t * t * Math.cos(rot));
    uv.setXY(i, uv.getX(i) * 2, t * vScale);
  }
  const f = flat(g);
  return transform(THREE, f, { x, z });
}

// A conifer of unit height ~2.75: trunk + three tiers. UVs index the 64 x 36 pine texture.
export function pineGeometry(THREE) {
  const parts = [];
  const trunk = new THREE.CylinderGeometry(0.07, 0.1, 0.6, 6, 1, true); transform(THREE, trunk, { y: 0.3 }); remapUV(trunk, 0, 0, 1, 8 / 36); parts.push(flat(trunk));
  [[0.98, 1.3, 0.5], [0.76, 1.15, 1.2], [0.5, 1.05, 1.82]].forEach(([rad, hh, y0], i) => {
    const c = new THREE.ConeGeometry(rad, hh, 8, 1, true); transform(THREE, c, { y: y0 + hh / 2 }); remapUV(c, 0, 8 / 36, 1, i < 2 ? 8 / 36 + (28 / 36) / 0.55 : 1); // lower tiers: only the lower ~55% of the slant shows, so the snow band is stretched over it
    const q = c.attributes.position;
    for (let k = 0; k < q.count; k++) if (q.getY(k) < y0 + 0.01) { const a = Math.atan2(q.getX(k), q.getZ(k)); const s = 1 + 0.1 * Math.sin(a * 8 + i * 2); q.setX(k, q.getX(k) * s); q.setZ(k, q.getZ(k) * s); q.setY(k, q.getY(k) - 0.06 * (Math.round(a * 8 / Math.PI * 0.5) % 2)); }
    parts.push(flat(c));
  });
  return merge(THREE, parts);
}

// A crystal of unit radius ~0.5 and height ~1.55: hexagonal prism and a pointed tip. UVs index the 48 x 32 crystal texture.
export function crystalGeometry(THREE) {
  const prism = new THREE.CylinderGeometry(0.42, 0.5, 1, 6, 1, true); transform(THREE, prism, { y: 0.5 }); remapUV(prism, 0, 0, 1, 0.6875);
  const tip = new THREE.ConeGeometry(0.42, 0.55, 6, 1, true); transform(THREE, tip, { y: 1.275 }); remapUV(tip, 0, 0.6875, 1, 1);
  return merge(THREE, [flat(prism), flat(tip)]);
}

export function boulderGeometry(THREE, seed) {
  const g = new THREE.IcosahedronGeometry(1, 0); jitter(g, 0.35, seed);
  const f = flat(g); boxUV(f, 0.5); return f;
}
export function driftGeometry(THREE, seed) {
  const g = new THREE.IcosahedronGeometry(1, 1); jitter(g, 0.18, seed);
  const f = flat(g); boxUV(f, 0.5); return f;
}

// A podium block, top at y = height. Sides index the 32 x 16 brick tile (2 x 1 units); the top maps the whole snow plate.
export function podiumGeometry(THREE, w, height, d, bury = 0.4) {
  const hh = height + bury, g = new THREE.BoxGeometry(w, hh, d);
  transform(THREE, g, { y: height - hh / 2 });
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) if (Math.abs(n.getY(i)) < 0.5) uv.setXY(i, (Math.abs(n.getX(i)) > 0.5 ? p.getZ(i) : p.getX(i)) * 0.5, p.getY(i) - height);
  return g;
}
