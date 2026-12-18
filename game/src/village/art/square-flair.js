// Village square flair: cheap static props for the Swallow Fountain plaza and its lanes (benches, flower pots, stone urns,
// bunting posts, barrels, and the bunting garland strung between two posts). Up to 500 players share the square, so each
// prop is one small batched mesh: chunky courses and bands, no single-voxel noise over flat areas.
//
// Contract (every builder):
// - returns a sculpt volume { grid, min } in VOXEL scale (1/32 world unit, 32 voxels per cell); bake it like the fountain:
//   toGeometry(THREE, grid, { scale: VOXEL, origin: min.map((n) => -n), outline: false, ao: false }).
// - origin at the centre of the footprint in x and z, ground at y = 0, front (+Z) toward the walk / the fountain.
// - footprints (cells, x by z; FLAIR_FOOTPRINTS) and measured voxel bounds [min, max):
//     bench   2 x 1  x [-31, 31], z [-15, 16], y [0, 32]; seat top y = 13 (BENCH_SEAT_TOP), backrest on -Z, sitters
//                    face +Z (BENCH_SEATS: two hips anchors, home seatAnchor convention).
//     pot     1 x 1  x, z [-11, 11], y [0, 26] (0.81 cell).
//     urn     1 x 1  x [-16, 16] (side handles), z [-14, 14], y [0, 38] (1.19 cells); plinth 28 x 28 voxels.
//     post    1 x 1  stone foot 16 x 16 voxels (x, z [-8, 8]), pole 4 x 4, y [0, 113] (3.53 cells). Overhead only
//                    (y >= 54): the lantern on the +Z side to z = 14, the pennant flying to +X to x = 23.
//     barrels 1 x 1  x [-16, 16], z [-15, 16], y [0, 20].
// - buntingPost() returns { body, light }: `light` is the lantern's glass core alone (emissive at night, like a hall's
//   `lights` volume); bake both with the same origin. Every other builder returns one volume.
// - buntingRun(cells): a garland in the POST's frame. Place it at the first post's origin (ground level, y = 0), with
//   +X pointing at the second post `cells` cells away (any positive length, not only whole cells). The cord ends sit
//   on the posts' axis at y = BUNTING_HANG_Y = 88 voxels (2.75 units) and sag 2..8 voxels in the middle; pennant tips
//   stay above y = 68 (2.1 units, well over a 44-voxel player). Spans of 2+ cells (posts stand >= 2 cells apart).
//   The volume's own min.y is above the ground: bake it with origin -min like the others.
// Seats (BENCH_SEATS) and footprints are visual metadata; placement, collision and sitting belong to the runtime.
import { sculpt, hash } from '../../home/art/lib/furniture-b.js';

// Ranked village palette (BRIEF), plus the Swallow Fountain's stones and enamel so the plaza reads as one set.
const P = {
  plum: '#442637', dark: '#582e31', oak: '#a35434', cider: '#c2743b', biscuit: '#e69a51', cream: '#fff1c7',
  brass: '#c77621', gold: '#ffb739', shine: '#ffec8f', glow: '#ffbb55',
  shale: '#886364', ash: '#cc9b83', chalk: '#ffe2bc',
  // fountain stone and enamel
  fBiscuit: '#c68e68', sand: '#dfb783', fCream: '#f5d69a', ivory: '#fff0c5',
  deep: '#17344a', teal: '#14606a', glaze: '#17868a', jade: '#45b4a9', fGold: '#e99b34', red: '#cc3d32', ember: '#fa6741',
  // liveries
  tavern: '#c64434', tavernDk: '#862d33', guild: '#16757a', guildDk: '#115366', guildLt: '#55b4a3',
  leafDk: '#176044', leaf: '#27a264', leafLt: '#8cd058', berry: '#be383d', scarlet: '#f85d37', violet: '#9865ba',
};

export const FLAIR_FOOTPRINTS = Object.freeze({ bench: [2, 1], pot: [1, 1], urn: [1, 1], post: [1, 1], barrels: [1, 1] });
export const BENCH_SEAT_TOP = 13;
// Hips joint 4 voxels above the seat (home seatAnchor convention), voxels from the bench origin, facing +Z.
export const BENCH_SEATS = Object.freeze([-13, 13].map((x) => Object.freeze({ at: [x, BENCH_SEAT_TOP + 4, -2], facing: 0 })));
// Height (voxels) where the bunting cord meets a post: brass rings on the pole's +X and -X faces. 88 / 32 = 2.75 units.
export const BUNTING_HANG_Y = 88;

// Columns within a rounded square of half-width r about (cx, cz), filled from y0 to y1. The corner radius is r * ROUND:
// a full circle has twice the stair steps around it (each step is two more wall quads), and at plaza distance the
// squircle still reads round. paint may be a function (x, y, z, angle, dist) -> colour.
const ROUND = 0.62;
function disc(s, cx, cz, r, y0, y1, paint) {
  const R = Math.ceil(r) + 1, rc = r * ROUND, k = r - rc;
  for (let z = Math.floor(cz) - R; z <= Math.floor(cz) + R; z++) for (let x = Math.floor(cx) - R; x <= Math.floor(cx) + R; x++) {
    const dx = x + 0.5 - cx, dz = z + 0.5 - cz, d = Math.hypot(dx, dz);
    if (Math.hypot(Math.max(Math.abs(dx) - k, 0), Math.max(Math.abs(dz) - k, 0)) > rc) continue;
    for (let y = y0; y < y1; y++) {
      const c = typeof paint === 'function' ? paint(x, y, z, Math.atan2(dz, dx), d) : paint;
      if (c) s.dot(x, y, z, c);
    }
  }
}
// Mossy patches on the top layer of a box region, in 3 x 3 clumps (never single voxels).
function moss(s, x0, z0, x1, z1, y, seed, k = 0.45) {
  for (let z = z0; z < z1; z += 3) for (let x = x0; x < x1; x += 3) {
    const h = hash(x, z, seed);
    if (h < k) s.paint(h < k * 0.5 ? P.leafDk : P.leaf, (px, py, pz) => py > y && py < y + 1 && px > x && px < x + 3 && pz > z && pz < z + 3);
  }
}

// A bloom crown: a dark leaf skirt and a low leaf cushion, almost hidden under chunky 3 x 3 flower heads (berry,
// scarlet, gold, cream) packed edge to edge in rings that step up toward a raised centre, plus lavender spikes. The props are the square's colour accents, so the crown reads as a spot of colour at arrival distance.
// rings: [[count, radius, lift], ...] from the skirt top (y + 2); seed turns the colour order; cushion = the leaf layer
// under the inner rings (the urn skips it to stay in budget, its heads cover it anyway).
const BLOOMS = [P.berry, P.gold, P.scarlet, P.cream];
function bloomCrown(s, r, y, rings, lavender, seed = 0, cushion = true) {
  disc(s, 0.5, 0.5, r, y, y + 2, P.leafDk);
  if (cushion) disc(s, 0.5, 0.5, r * 0.6, y + 2, y + 3, P.leaf);
  let k = seed;
  for (const [n, rad, lift] of rings) for (let i = 0; i < n; i++) {
    const a = (i + 0.5 * (k % 2)) * 2 * Math.PI / n + seed;
    const x = Math.round(Math.cos(a) * rad), z = Math.round(Math.sin(a) * rad), h = y + 2 + lift;
    s.box(x - 1, h, z - 1, x + 2, h + 2, z + 2, BLOOMS[k++ % BLOOMS.length]);
  }
  for (const [x, z] of lavender) {
    s.box(x, y + 4, z, x + 1, y + 6, z + 1, P.leaf);
    s.box(x, y + 6, z, x + 2, y + 10, z + 2, P.violet);
  }
}

// ---- bench: carved stone scroll ends, oak slats, backrest on -Z ----
export function squareBench() {
  const s = sculpt(-32, 0, -16, 32, 32, 16);
  // Side profile of a stone end (z across, y up): two feet under an arch, a scroll at each end, a coping lip on top.
  const scroll = (z, y, cz) => {
    const d = Math.hypot(z - cz, y - 5);
    if (d > 4.3) return null;
    return d < 1.6 ? P.glaze : d < 2.6 ? P.fBiscuit : y > 6 ? P.fCream : P.sand;
  };
  const profile = (z, y) => {
    if (y > 8) return z > -13 && z < 15 ? (y > 9 ? P.fCream : P.sand) : null;
    const front = scroll(z, y, 11.5), back = scroll(z, y, -10.5);
    if (front || back) return front || back;
    if (y < 2) return (z > -14 && z < -5) || (z > 6 && z < 15) ? (y < 1 ? P.ash : P.sand) : null;
    if (z > -10 && z < 11) {
      if (y < 4.5 && Math.abs(z - 0.5) < 4) return null; // the arch
      return y < 3 ? P.ash : P.sand;
    }
    return null;
  };
  for (const side of [-1, 1]) {
    const xa = side > 0 ? 23 : -30;
    for (let y = 0; y < 10; y++) for (let z = -16; z < 16; z++) {
      const c = profile(z + 0.5, y + 0.5);
      if (c) s.box(xa, y, z, xa + 7, y + 1, z + 1, c);
    }
    // A red-and-gold lozenge over the arch on the outer face, like the fountain's frieze.
    const ox = side > 0 ? 29 : -30;
    for (let y = 5; y < 9; y++) for (let z = -3; z < 4; z++) {
      const u = Math.abs(z) / 3 + Math.abs(y - 6.5) / 1.6;
      if (u <= 1) s.dot(ox, y, z, u < 0.45 ? P.fGold : P.red);
    }
  }
  // Four oak slats, front nose in biscuit; top layer cider.
  const slats = [[-12, -7], [-6, -1], [0, 5], [6, 13]];
  for (const [z0, z1] of slats) {
    s.box(-31, 10, z0, 31, 12, z1, P.oak);
    s.box(-31, 12, z0, 31, 13, z1, P.cider);
  }
  s.box(-31, 11, 12, 31, 13, 13, P.biscuit);
  // Backrest: dark posts on the stone ends, two oak rails, a capped top rail with a teal-and-gold plaque.
  for (const side of [-1, 1]) {
    const xa = side > 0 ? 24 : -28;
    s.box(xa, 8, -15, xa + 4, 30, -11, P.dark);
    s.box(xa, 30, -15, xa + 4, 31, -11, P.brass);
    s.box(xa + 1, 31, -14, xa + 3, 32, -12, P.gold);
  }
  s.box(-24, 15, -13, 24, 18, -11, P.oak);
  s.box(-24, 20, -14, 24, 23, -12, P.oak);
  s.box(-31, 25, -15, 31, 29, -12, P.cider);
  s.box(-31, 29, -15, 31, 30, -12, P.biscuit);
  s.box(-6, 25, -12, 6, 29, -11, P.fGold);
  s.box(-5, 26, -12, 5, 28, -10, P.glaze);
  s.box(-1, 26, -11, 1, 28, -10, P.ivory);
  return { grid: s.grid, min: s.min };
}

// ---- flower pot: glazed terracotta with a teal band, blooming herbs ----
// Round forms are stacked constant-radius tiers, so each wall merges into a few tall quads (the budget is triangles).
export function flowerPot() {
  const s = sculpt(-16, 0, -16, 16, 28, 16);
  disc(s, 0, 0, 7.5, 0, 2, P.dark);
  disc(s, 0, 0, 8.6, 2, 6, P.oak);
  disc(s, 0, 0, 9.1, 6, 10, P.glaze);
  disc(s, 0, 0, 9.1, 9, 10, P.jade);
  disc(s, 0, 0, 8.6, 10, 14, P.cider);
  // Gold studs on the glaze band, one per quarter.
  for (const [x, z] of [[0, 9], [0, -10], [9, 0], [-10, 0]]) s.box(x - (z ? 1 : 0), 7, z - (x ? 1 : 0), x + 1, 9, z + 1, P.fGold);
  disc(s, 0, 0, 11, 14, 15, P.cider);
  disc(s, 0, 0, 11, 15, 16, P.biscuit);
  disc(s, 0, 0, 8.6, 15, 16, P.plum); // soil inside the rim
  // A full crown of blooms spilling over the rim.
  bloomCrown(s, 9.2, 16, [[14, 8.2, 0], [8, 4.8, 1], [3, 1.6, 2]], [[-1, -4], [3, 3]]);
  return { grid: s.grid, min: s.min };
}

// ---- stone urn: carved planter on a plinth, moss and trailing ivy ----
export function stoneUrn() {
  const s = sculpt(-16, 0, -16, 16, 38, 16);
  s.box(-14, 0, -14, 14, 2, 14, P.ash);
  s.box(-12, 2, -12, 12, 9, 12, P.sand);
  // A teal tile on the front and back of the plinth.
  for (const z of [12, -13]) s.box(-6, 4, z, 6, 7, z + 1, P.glaze);
  s.box(-13, 9, -13, 13, 11, 13, P.fCream);
  moss(s, -13, -13, 13, 13, 10, 7, 0.2);
  // Urn: foot, stem, a stepped bowl with a gold ring, neck and a broad lip (constant-radius tiers).
  disc(s, 0, 0, 7.5, 11, 13, P.sand);
  disc(s, 0, 0, 4.6, 13, 16, P.fBiscuit);
  disc(s, 0, 0, 7.5, 16, 18, P.sand);
  disc(s, 0, 0, 10.2, 18, 22, P.fCream);
  disc(s, 0, 0, 11.8, 22, 23, P.fGold);
  disc(s, 0, 0, 11.2, 23, 27, P.fCream);
  disc(s, 0, 0, 10.4, 27, 29, P.sand);
  // Teal enamel tiles on the belly, front and back.
  for (const [x, z] of [[0, 11], [0, -12]]) {
    s.box(x - 2, 23, z, x + 2, 26, z + 1, P.glaze);
  }
  // Square loop handles on the sides.
  for (const side of [-1, 1]) {
    const a = side > 0 ? 11 : -16, b = side > 0 ? 16 : -11, o = side > 0 ? 14 : -16;
    s.box(a, 27, -1, b, 29, 2, P.fCream);
    s.box(o, 21, -1, o + 2, 27, 2, P.sand);
    s.box(a, 20, -1, b, 22, 2, P.sand);
  }
  // A full crown of blooms.
  bloomCrown(s, 10, 30, [[14, 8.8, 0], [9, 5.4, 1], [3, 1.8, 2]], [[-2, 1], [3, -4]], 1, false);
  // Ivy drapes over the lip at two corners: a leafy pad on the lip, a strand that steps out over the bowl, a leaf tip.
  for (const [a, len] of [[0.8, 9], [2.35, 13]]) {
    const ux = Math.cos(a), uz = Math.sin(a), at = (r) => [Math.round(ux * r), Math.round(uz * r)];
    const [X, Z] = at(10.5), [x2, z2] = at(11.8);
    s.box(X - 2, 28, Z - 2, X + 2, 31, Z + 2, P.leaf);
    s.box(x2 - 1, 31 - len, z2 - 1, x2 + 1, 28, z2 + 1, P.leafDk);
    s.box(x2 - 1, 31 - len - 2, z2 - 1, x2 + 1, 31 - len, z2 + 1, P.leafLt);
    s.box(x2 - 2, 31 - Math.ceil(len / 2) - 1, z2 - 1, x2, 31 - Math.ceil(len / 2) + 1, z2 + 1, P.leaf);
  }
  return { grid: s.grid, min: s.min };
}

// ---- bunting post: stone foot, painted pole, lantern on a bracket, swallow-tail pennant ----
export function buntingPost() {
  const s = sculpt(-16, 0, -16, 26, 113, 16);
  // Stone foot: ash plinth, sand die with a teal tile on each face, cream coping, brass collar.
  s.box(-8, 0, -8, 8, 3, 8, P.ash);
  s.box(-6, 3, -6, 6, 9, 6, P.sand);
  for (const [fx, fz] of [[0, 6], [0, -7], [6, 0], [-7, 0]]) {
    if (fz) s.box(-3, 4, fz, 3, 8, fz + 1, P.glaze);
    else s.box(fx, 4, -3, fx + 1, 8, 3, P.glaze);
  }
  s.box(-7, 9, -7, 7, 11, 7, P.fCream);
  s.box(-3, 11, -3, 3, 13, 3, P.brass);
  // Pole: guild teal, gold collars, red-and-cream festive top, gold ball.
  s.box(-2, 13, -2, 2, 104, 2, P.guild);
  s.box(-2, 13, -2, 2, 40, 2, P.guildDk);
  for (const y of [40, 70]) s.box(-3, y, -3, 3, y + 2, 3, P.fGold);
  for (let y = 80; y < 104; y += 8) s.box(-2, y, -2, 2, y + 4, 2, P.tavern);
  for (let y = 84; y < 104; y += 8) s.box(-2, y, -2, 2, y + 4, 2, P.cream);
  s.box(-3, 104, -3, 3, 106, 3, P.brass);
  s.box(-2, 106, -2, 2, 111, 2, P.gold);
  s.box(-1, 111, -1, 1, 113, 1, P.shine);
  // Bunting rings on both sides at the hang height.
  s.box(-4, BUNTING_HANG_Y - 2, -1, 4, BUNTING_HANG_Y, 1, P.brass);
  // Swallow-tail pennant flying to +X: cream hoist, tavern red field, gold stripe, forked tail.
  for (let x = 2; x < 25; x++) {
    const u = x - 2, half = 5.5 - u * 0.06;
    for (let y = 92; y < 105; y++) {
      const v = y + 0.5 - 98.5;
      if (Math.abs(v) > half) continue;
      if (u > 14 && Math.abs(v) < (u - 14) * 0.62) continue;
      const c = u < 3 ? P.cream : Math.abs(v) < 1 ? P.fGold : v > 0 ? P.tavern : P.tavernDk;
      s.box(x, y, -1, x + 1, y + 1, 1, c);
    }
  }
  // Lantern bracket on the +Z face: arm, scroll brace, drop rod.
  s.box(-1, 74, 2, 1, 76, 12, P.dark);
  for (let i = 0; i < 6; i++) s.box(-1, 68 + i, 2 + i, 1, 70 + i, 3 + i, P.dark);
  s.box(-1, 70, 9, 1, 74, 11, P.brass);
  // Lantern frame around the glass core (core in `light`): brass corners, base, teal glaze roof, gold finial.
  s.box(-3, 56, 7, 3, 58, 13, P.brass);
  for (const [x, z] of [[-3, 7], [2, 7], [-3, 12], [2, 12]]) s.box(x, 58, z, x + 1, 64, z + 1, P.brass);
  s.box(-4, 64, 6, 4, 66, 14, P.glaze);
  s.box(-3, 66, 7, 3, 68, 13, P.jade);
  s.box(-1, 68, 9, 1, 70, 11, P.gold);
  s.box(-1, 54, 9, 1, 56, 11, P.gold);
  const l = sculpt(-2, 58, 8, 2, 64, 12);
  l.box(-2, 58, 8, 2, 64, 12, P.glow);
  l.box(-1, 59, 8, 1, 63, 12, P.shine);
  l.box(-2, 59, 9, 2, 63, 11, P.shine);
  return { body: { grid: s.grid, min: s.min }, light: { grid: l.grid, min: l.min } };
}

// ---- barrels: two oak barrels with brass hoops and a crate of apples ----
// A barrel is five tiers (chime, hoop, bulged belly, hoop, chime) plus a few dark stave grooves on the belly.
function barrel(s, cx, cz, r0, h) {
  disc(s, cx, cz, r0, 0, 2, P.oak);
  disc(s, cx, cz, r0 + 1, 2, 4, P.brass);
  disc(s, cx, cz, r0 + 1.4, 4, h - 4, P.oak);
  disc(s, cx, cz, r0 + 1, h - 4, h - 2, P.brass);
  disc(s, cx, cz, r0 + 1, h - 3, h - 2, P.gold);
  disc(s, cx, cz, r0, h - 2, h, P.cider);
  disc(s, cx, cz, r0 - 1.5, h - 1, h, P.dark);
  disc(s, cx, cz, r0 - 2.5, h - 1, h, P.oak);
  for (let k = 0; k < 6; k++) {
    const a = (k + 0.25) * Math.PI / 3, x = Math.round(cx + Math.cos(a) * (r0 + 1)), z = Math.round(cz + Math.sin(a) * (r0 + 1));
    s.paint(P.dark, (px, py, pz) => py > 4 && py < h - 4 && Math.abs(px - 0.5 - x) < 1.5 && Math.abs(pz - 0.5 - z) < 1.5 &&
      Math.hypot(px - cx, pz - cz) > r0 + 0.4);
  }
}
export function barrelCluster() {
  const s = sculpt(-16, 0, -16, 16, 23, 16);
  barrel(s, -7.5, -6.5, 7, 20);
  barrel(s, 8, -7, 6.3, 16);
  // Crate: dark corner posts, oak slats with a shadow gap, a cream tag; apples heaped above the rim.
  s.box(-11, 0, 3, 9, 10, 16, P.oak);
  s.box(-11, 4, 3, 9, 5, 16, P.dark);
  s.box(-11, 9, 3, 9, 10, 16, P.cider);
  for (const [x, z] of [[-11, 3], [7, 3], [-11, 14], [7, 14]]) s.box(x, 0, z, x + 2, 10, z + 2, P.dark);
  s.box(-4, 5, 15, 2, 8, 16, P.cream);
  s.box(-2, 6, 15, 0, 7, 16, P.red);
  s.box(-9, 9, 5, 7, 10, 14, P.plum);
  const apples = [P.red, P.berry, P.leafLt, P.red, P.scarlet, P.red];
  let i = 0;
  for (let z = 5; z < 13; z += 3) for (let x = -9; x < 6; x += 3) {
    const lift = (x === -3 || x === 0) && z === 8 ? 1 : 0;
    s.box(x, 10 + lift, z, x + 3, 13 + lift, z + 3, apples[i++ % apples.length]);
  }
  s.box(-3, 14, 8, -2, 15, 9, P.leafDk);
  // A few apples spilled on the short barrel's lid.
  s.box(6, 16, -8, 9, 19, -5, P.red);
  s.box(9, 16, -6, 12, 18, -3, P.leafLt);
  return { grid: s.grid, min: s.min };
}

// ---- bunting garland between two posts ----
const PENNANTS = [P.tavern, P.guild, P.gold, P.cream];
export function buntingRun(cells) {
  const L = Math.max(16, Math.round(cells * 32));
  const sag = Math.min(8, Math.round(1 + cells)); // every voxel of droop is one more cord step (triangles)
  const y0 = BUNTING_HANG_Y - sag - 11;
  const s = sculpt(0, y0, 0, L, BUNTING_HANG_Y, 1);
  const cordY = (x) => BUNTING_HANG_Y - 1 - Math.round(sag * 4 * ((x + 0.5) / L) * (1 - (x + 0.5) / L));
  for (let x = 0; x < L; x++) s.dot(x, cordY(x), 0, P.dark);
  // A pennant every ~22 voxels (~1.5 per cell): a stepped triangle 11 wide, 9 deep, hung from the cord. Each pennant
  // costs ~44 triangles whatever its size, so they are broad rather than many.
  const n = Math.max(1, Math.round(L / 22)), gap = L / n;
  for (let i = 0; i < n; i++) {
    const cx = Math.round(gap * (i + 0.5)), top = cordY(cx);
    const c = PENNANTS[i % PENNANTS.length];
    s.box(cx - 5, top - 3, 0, cx + 6, top, 1, c);
    s.box(cx - 3, top - 6, 0, cx + 4, top - 3, 1, c);
    s.box(cx - 1, top - 9, 0, cx + 2, top - 6, 1, c);
  }
  return { grid: s.grid, min: s.min };
}

// The static square kit. Every entry builds a { grid, min } volume, except `post`, which builds { body, light }.
export const SQUARE_FLAIR = Object.freeze({ bench: squareBench, pot: flowerPot, urn: stoneUrn, post: buntingPost, barrels: barrelCluster });
