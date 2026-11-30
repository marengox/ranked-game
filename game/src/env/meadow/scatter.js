// Seeded placement of the repeated props (shared by the painted shadows and the instanced meshes).
import { rng } from './paint.js';
import { blocked, stageDist, POND, ISLET } from './layout.js';

export function scatter() {
  const r = rng(4242), out = { oaks: [], pines: [], bushes: [], rocks: [], rim: [], lilies: [], blooms: [], reeds: [], flowers: [], tufts: [] };
  const rr = (a, b) => a + (b - a) * r();
  const tooClose = (list, x, z, d) => list.some((t) => Math.hypot(t.x - x, t.z - z) < d);
  const all = () => [...out.oaks, ...out.pines];

  // near forest: behind the pond and on the two flanks, never between the default camera and the stage
  const near = (x, z) => z < -11 || (Math.abs(x) > 8 && z < -3) || (Math.abs(x) > 10.5 && z < 7) || Math.abs(x) > 13;
  for (let i = 0; i < 900 && out.oaks.length + out.pines.length < 44; i++) {
    const x = rr(-17, 17), z = rr(-17, 8);
    if (!near(x, z) || blocked(x, z, 0.3) || tooClose(all(), x, z, 2.6)) continue;
    const s = rr(0.9, 1.35);
    (r() < 0.55 ? out.oaks : out.pines).push({ x, z, s, rot: r() * 6.28, tint: r() });
  }
  // far ring: fills the horizon, mostly pines, under the fog
  for (let i = 0; i < 700 && out.oaks.length + out.pines.length < 110; i++) {
    const a = rr(Math.PI * 0.05, Math.PI * 0.95), d = rr(19, 34), x = Math.cos(a) * d * 1.2 * (r() < 0.5 ? -1 : 1), z = -Math.sin(a) * d + 4;
    if (z > 9 || tooClose(all(), x, z, 3.4)) continue;
    const s = rr(0.9, 1.4);
    (r() < 0.65 ? out.pines : out.oaks).push({ x, z, s, rot: r() * 6.28, tint: r() });
  }
  // bushes near the edges of the clearing
  for (let i = 0; i < 400 && out.bushes.length < 22; i++) {
    const x = rr(-12, 12), z = rr(-11, 11);
    if (blocked(x, z, 0.1) || Math.hypot(x, z - 1) < 6.5 || (z > 1.5 && Math.abs(x) < 10.5) || (z > -4 && Math.abs(x) > 6.2 && Math.abs(x) < 11) || tooClose(all(), x, z, 1.2) || tooClose(out.bushes, x, z, 1.6)) continue;
    out.bushes.push({ x, z, s: rr(0.7, 1.1), rot: r() * 6.28, flowering: r() < 0.45 });
  }
  // rim stones round the pond (leave the bridge gap at the front)
  for (let i = 0; i < 34; i++) {
    const a = (i / 34) * Math.PI * 2 + 0.1;
    out.rim.push({ x: POND.x + Math.cos(a) * (POND.r + 0.05), z: POND.z + Math.sin(a) * (POND.r + 0.05), a, s: rr(0.75, 1.15) });
  }
  for (let i = 0; i < 200 && out.rocks.length < 7; i++) {
    const x = rr(-6.5, 6.5), z = rr(-9, 9);
    if (blocked(x, z, 0.2) || Math.hypot(x, z) < 5.5 || z > -1 || tooClose(out.rocks, x, z, 2)) continue;
    out.rocks.push({ x, z, s: rr(0.45, 0.9), rot: r() * 6.28 });
  }
  // lily pads on the water ring, clear of the islet and the bridge
  for (let i = 0; i < 300 && out.lilies.length + out.blooms.length < 12; i++) {
    const a = rr(0, 6.28), d = rr(ISLET.r + 0.5, POND.r - 0.4), x = POND.x + Math.cos(a) * d, z = POND.z + Math.sin(a) * d;
    if (tooClose([...out.lilies, ...out.blooms], x, z, 1.0)) continue;
    (out.lilies.length < 8 ? out.lilies : out.blooms).push({ x, z, s: rr(0.8, 1.2), rot: r() * 6.28 });
  }
  // a few reeds just outside the rim, on the two flanks only (nothing behind or in front of the boss)
  for (const [a, d] of [[Math.PI * 0.12, 0.55], [Math.PI * 0.2, 0.8], [Math.PI * 0.05, 0.9], [Math.PI * 0.88, 0.6], [Math.PI * 0.8, 0.85], [Math.PI * 0.95, 0.9], [Math.PI * 1.08, 0.7], [Math.PI * 1.92, 0.7]]) {
    out.reeds.push({ x: POND.x + Math.cos(a) * (POND.r + d), z: POND.z + Math.sin(a) * (POND.r + d), s: rr(0.65, 0.95) });
  }
  // 3D flowers and grass tufts (swaying), anywhere in the clearing but off the stage and the path
  const spot = (x, z) => !blocked(x, z, -0.6) && stageDist(x, z) > 0.3;
  for (let c = 0; c < 26; c++) { // clusters
    const cx = rr(-11, 11), cz = rr(-8, 12);
    if (!spot(cx, cz)) continue;
    const kind = Math.floor(r() * 5), n = 3 + Math.floor(r() * 4);
    for (let k = 0; k < n; k++) { const x = cx + rr(-0.7, 0.7), z = cz + rr(-0.7, 0.7); if (spot(x, z)) out.flowers.push({ x, z, kind, s: rr(0.85, 1.2) }); }
  }
  for (let i = 0; i < 700 && out.tufts.length < 160; i++) {
    const x = rr(-12, 12), z = rr(-9, 13);
    if (spot(x, z)) out.tufts.push({ x, z, s: rr(0.8, 1.3), rot: r() * 3.14 });
  }
  return out;
}
