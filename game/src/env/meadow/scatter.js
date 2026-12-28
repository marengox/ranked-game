// Seeded placement of the repeated props (shared by the baked shadows and the instanced meshes).
import { rng } from './paint.js';
import { blocked, DAIS, LAMPS, POND, ISLET } from './layout.js';

export function scatter() {
  const r = rng(4242), out = { oaks: [], rowans: [], pines: [], bushes: [], rocks: [], rim: [], lilies: [], blooms: [], reeds: [], flowers: [], tufts: [] };
  const rr = (a, b) => a + (b - a) * r();
  const tooClose = (list, x, z, d) => list.some((t) => Math.hypot(t.x - x, t.z - z) < d);
  const trees = [];
  function tree(x, z, s, pineChance) {
    const pine = r() >= 1 - pineChance;
    const t = { x, z, s, rot: r() * 6.28 };
    trees.push(t);
    const deciduous = r() < 1 / 3 ? out.rowans : out.oaks;
    (pine ? out.pines : deciduous).push(t);
  }

  // near forest: behind the pond and on the two flanks, never between the default camera and the stage
  const near = (x, z) => z < -11 || (Math.abs(x) > 8 && z < -3) || (Math.abs(x) > 10.5 && z < 7) || Math.abs(x) > 13;
  for (let i = 0; i < 900 && trees.length < 44; i++) {
    const x = rr(-17, 17), z = rr(-17, 8);
    if (!near(x, z) || blocked(x, z, 0.3) || tooClose(trees, x, z, 2.6)) continue;
    tree(x, z, rr(0.9, 1.35), 0.45);
  }
  // far ring: fills the horizon, mostly pines, under the fog
  for (let i = 0; i < 700 && trees.length < 110; i++) {
    const a = rr(Math.PI * 0.05, Math.PI * 0.95), d = rr(19, 34), x = Math.cos(a) * d * 1.2 * (r() < 0.5 ? -1 : 1), z = -Math.sin(a) * d + 4;
    if (z > 9 || tooClose(trees, x, z, 3.4)) continue;
    tree(x, z, rr(0.9, 1.4), 0.65);
  }
  // bushes near the edges of the clearing
  for (let i = 0; i < 400 && out.bushes.length < 22; i++) {
    const x = rr(-12, 12), z = rr(-11, 11);
    if (blocked(x, z, 0.1) || Math.hypot(x, z - 1) < 6.5 || (z > 1.5 && Math.abs(x) < 10.5) || (z > -4 && Math.abs(x) > 6.2 && Math.abs(x) < 11) || tooClose(trees, x, z, 1.2) || tooClose(out.bushes, x, z, 1.6)) continue;
    out.bushes.push({ x, z, s: rr(0.7, 1.1), rot: r() * 6.28, flowering: r() < 0.45 });
  }
  // Stones rise only within the protected pond margin.
  for (let i = 0; i < 30; i++) {
    const a = i * 2 * Math.PI / 30 + 0.1;
    if (i % 7 < 2) continue;
    const x = POND.x + Math.cos(a) * (POND.r + 0.18), z = POND.z + Math.sin(a) * (POND.r + 0.18);
    const stone = { x, z, rot: -a, s: rr(0.43, 0.97), y: 0.12 };
    out.rim.push(stone);
    out.rocks.push(stone);
  }
  for (const b of out.bushes) {
    if (b.flowering) continue;
    out.rocks.push({ x: b.x + 0.48, z: b.z + 0.28, s: 0.54, rot: b.rot });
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
  // Clusters in the existing planting beds and at the foot of the dais.
  // Keep the entire flat raid floor free, even when all seats are taken.
  function posy(x, y, z, kind, scale) {
    for (const [dx, dz, size] of [[-0.19, 0, 0.86], [0, -0.12, 1.17], [0.14, 0.09, 0.7]]) {
      out.flowers.push({ x: x + dx * scale, y, z: z + dz * scale, kind, s: size * scale, rot: r() * 3 });
    }
  }
  for (const [i, b] of out.bushes.entries()) {
    if (b.flowering) posy(b.x - 0.08, 0.52 * b.s, b.z + 0.26, i % 5, 1.1);
    posy(b.x - 0.28, 0, b.z + 0.57, (i + 2) % 5, 1.08);
  }
  for (const l of LAMPS) posy(l.x, 0, l.z + 0.37, 1, 0.95);
  for (const [x, z, kind] of [[-1.35, 0.59, 0], [1.32, 0.69, 2], [1.53, 0.35, 1], [-1.52, -0.5, 4]]) {
    posy(DAIS.x + x, 0, DAIS.z + z, kind, 0.72);
  }
  for (const [x, z, kind] of [[-0.88, -0.43, 2], [-0.65, -0.13, 0], [0.84, 0.55, 1], [0.72, 0.18, 4]]) {
    posy(ISLET.x + x, ISLET.h, ISLET.z + z, kind, 1.05);
  }
  for (let i = 0; i < 700 && out.tufts.length < 160; i++) {
    const x = rr(-12, 12), z = rr(-9, 13);
    if (!blocked(x, z, -0.35)) out.tufts.push({ x, z, s: rr(0.8, 1.3), rot: r() * 3.14 });
  }
  // The two pond trees share placement, contact shadows and raid clearance
  // with the rest of the forest.
  out.oaks.push({ x: 5.98, z: -7.4, s: 1 });
  out.rowans.push({ x: -5.27, z: -10.07, s: 1 });
  return out;
}
