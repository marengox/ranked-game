// Swallow Guild Hall: the capital square's landmark exterior. OWNER: guild hall art (task 3911).
// Contract (halls/index.js): guildHall() -> { frame, roof, lights, scale, footprint, doorZ, door, cutawayBoxes }.
// Volumes are sculpt grids at scale 2 * VOXEL (16 voxels per cell), origin = footprint centre on the ground,
// x in [-96, 96], z in [-80, 80], +Z is the facade. A stone basilica in the guild teal livery: a tall nave
// (ridge along Z) with lower aisles under lean-to roofs, a row of clerestory lights between them, a crow-stepped
// front gable with a rose window, a recessed pointed portal with oak-and-gold double doors under the gold swallow
// crest, two long banners, corner buttress pinnacles with lanterns, and a fleche with a swallow weathervane.
// frame = everything below the nave eaves (y < 98 voxels); roof = the nave and aisle roofs, the gables, crest,
// pinnacles and fleche (fades on its own); lights = emissive panes only.
import { sculpt, hash, pick, mix, Taper } from '../../../home/art/lib/furniture-b.js';
import { VOXEL } from '../../../voxel/contract.js';

// Palette (Ranked village).
const plum = '#442637', dark = '#582e31', oak = '#a35434', cider = '#c2743b';
const brass = '#c77621', gold = '#ffb739', shine = '#ffec8f', glow = '#ffbb55', cream = '#fff1c7';
const shale = '#886364', rock = '#a77b72', ash = '#cc9b83', stone = '#c3b9b0', chalk = '#ffe2bc', slate = '#3d4768';
const deep = '#115366', teal = '#16757a', jade = '#55b4a3';
const course = mix(stone, rock, 0.45); // mortar course line
const stoneLt = mix(stone, chalk, 0.45); // sunlit quoin

const EAVE = 98; // nave eaves (voxels): frame below, roof above
const NAVE = 48, AISLE = 84; // half widths of the nave and the aisles' outer walls
const BAYS = [-60, -40, -20, 0, 20, 40]; // aisle buttress / clerestory bay centres (z)
const DOOR = { half: 26, spring: 60, r: 36, cx: 10 }; // inner order of the portal: clear 52 x 60, pointed head
const LEAF = 51; // back of the door leaves; their straps face z = 55 (the approach starts there)

// pointed (two-centred) arch: inside if |x| < half below the spring, or inside both arcs above it
const arch = (half, spring, r, cx) => (x, y) => {
  if (Math.abs(x) >= half || y < 0) return false;
  if (y < spring) return true;
  const ax = Math.abs(x);
  return (ax + cx) ** 2 + (y - spring) ** 2 <= r * r;
};

export function guildHall() {
  const frame = sculpt(-96, 0, -80, 96, EAVE, 80);
  const roof = sculpt(-96, 48, -80, 96, 217, 80);
  const lights = sculpt(-96, 12, -80, 96, 192, 80);

  // Boxes and regions route to the frame below the eaves and to the roof above them.
  const box = (ax, ay, az, bx, by, bz, c) => {
    if (ay < EAVE) frame.box(ax, ay, az, bx, Math.min(by, EAVE), bz, c);
    if (by > EAVE) roof.box(ax, Math.max(ay, EAVE), az, bx, by, bz, c);
  };
  const region = (s, c, x0, y0, z0, x1, y1, z1, test) => {
    for (let z = z0; z < z1; z++) for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      if (test && !test(x + 0.5, y + 0.5, z + 0.5)) continue;
      s.dot(x, y, z, typeof c === 'function' ? c(x, y, z) : c);
    }
  };
  const fill = (c, x0, y0, z0, x1, y1, z1, test) => {
    if (y0 < EAVE) region(frame, c, x0, y0, z0, x1, Math.min(y1, EAVE), z1, test);
    if (y1 > EAVE) region(roof, c, x0, Math.max(y0, EAVE), z0, x1, y1, z1, test);
  };
  const L = lights.box;
  const sym = (f) => { for (const s of [-1, 1]) f(s); };
  // x range for a mirrored pair: side s, from inner |x| a to outer |x| b
  const xs = (s, a, b) => (s > 0 ? [a, b] : [-b, -a]);

  // ---- masses ----
  box(-50, 0, -78, 50, 6, 62, rock); // plinth
  box(-50, 5, -78, 50, 6, 62, shale);
  box(-NAVE, 6, -76, NAVE, EAVE, 62, stone); // nave
  sym((s) => {
    const [a, b] = xs(s, NAVE, AISLE + 2), [c, d] = xs(s, NAVE, AISLE);
    box(a, 0, -74, b, 6, 58, rock);
    box(a, 5, -74, b, 6, 58, shale);
    box(c, 6, -72, d, 54, 56, stone); // aisle
  });

  // ---- nave walls: string course over the aisle roofs, clerestory, cornice ----
  sym((s) => {
    const [a, b] = xs(s, NAVE, NAVE + 1), [c, d] = xs(s, NAVE, NAVE + 2);
    box(a, 69, -76, b, 72, 62, deep);
    box(a, 71, -76, b, 72, 62, jade);
    box(a, 95, -76, b, 96, 62, chalk);
    box(c, 96, -76, d, 98, 62, deep);
    box(c, 97, -76, d, 98, 62, gold);
    for (const z of BAYS) {
      // a tall paired lancet standing clear of the aisle roofs: carved 2 deep (the glass shows at a raking
      // angle), two glowing lights split by a stone mullion, bright heads, chalk sill
      const head = arch(7, 87, 8, 1);
      const [p, q] = xs(s, NAVE - 2, NAVE), [l0, l1] = xs(s, NAVE - 2, NAVE - 1);
      const [m0, m1] = xs(s, NAVE, NAVE + 2), [u0, u1] = xs(s, NAVE - 1, NAVE);
      fill(0, p, 73, z - 7, q, 95, z + 7, (x, y, zz) => head(zz - z, y));
      region(lights, (x, y) => (y >= 86 ? shine : glow), l0, 73, z - 7, l1, 95, z + 7, (x, y, zz) => head(zz - z, y) && Math.abs(zz - z) >= 1);
      box(u0, 73, z - 1, u1, 95, z + 1, stone); // mullion
      box(m0, 72, z - 8, m1, 73, z + 8, chalk);
    }
  });

  // ---- aisles: buttresses with stepped caps, lancet windows, front faces ----
  sym((s) => {
    const X = (a, b) => xs(s, a, b);
    for (const z of BAYS) {
      let [a, b] = X(AISLE, 94); box(a, 0, z - 4, b, 30, z + 4, stone);
      [a, b] = X(AISLE, 94); box(a, 28, z - 4, b, 30, z + 4, chalk);
      [a, b] = X(AISLE, 91); box(a, 30, z - 4, b, 42, z + 4, stone);
      [a, b] = X(AISLE, 91); box(a, 40, z - 4, b, 42, z + 4, chalk);
      [a, b] = X(AISLE, 88); box(a, 42, z - 4, b, 56, z + 4, stone);
      [a, b] = X(AISLE, 88); box(a, 54, z - 4, b, 56, z + 4, chalk);
      [a, b] = X(AISLE, 95); box(a, 0, z - 5, b, 5, z + 5, rock);
    }
    for (const z of BAYS.slice(0, -1).map((c) => c + 10)) {
      const head = arch(4, 32, 6, 2);
      const [p, q] = X(AISLE - 3, AISLE), [l0, l1] = X(AISLE - 3, AISLE - 2), [m0, m1] = X(AISLE, AISLE + 1);
      fill(0, p, 14, z - 4, q, 42, z + 4, (x, y, zz) => head(zz - z, y - 0) && y > 14);
      region(lights, (x, y) => (y >= 36 ? shine : glow), l0, 15, z - 4, l1, 42, z + 4, (x, y, zz) => head(zz - z, y));
      box(m0, 13, z - 5, m1, 15, z + 5, chalk);
    }
    // aisle front: one lancet each, and a corner buttress
    const head = arch(4, 32, 6, 2), cx = s * 70;
    fill(0, cx - 4, 15, 53, cx + 4, 42, 56, (x, y) => head(x - cx, y));
    region(lights, (x, y) => (y >= 36 ? shine : glow), cx - 4, 15, 53, cx + 4, 42, 54, (x, y) => head(x - cx, y));
    box(cx - 5, 13, 56, cx + 5, 15, 57, chalk);
    let [a, b] = X(AISLE - 4, 94); box(a, 0, 50, b, 30, 62, stone);
    [a, b] = X(AISLE - 4, 94); box(a, 28, 50, b, 30, 62, chalk);
    [a, b] = X(AISLE - 3, 92); box(a, 30, 50, b, 44, 60, stone);
    [a, b] = X(AISLE - 3, 92); box(a, 42, 50, b, 44, 60, chalk);
    [a, b] = X(AISLE - 2, 89); box(a, 44, 50, b, 56, 58, stone);
    [a, b] = X(AISLE - 2, 89); box(a, 54, 50, b, 56, 58, chalk);
  });

  // ---- facade buttresses: three stages stepping back, a lantern on the first ledge, a pinnacle above ----
  sym((s) => {
    const X = (a, b) => xs(s, a, b);
    let [a, b] = X(48, 60); box(a, 0, 56, b, 40, 76, stone);
    [a, b] = X(48, 60); box(a, 38, 56, b, 40, 76, chalk);
    [a, b] = X(48, 60); box(a, 0, 56, b, 5, 77, rock);
    [a, b] = X(49, 59); box(a, 40, 56, b, 72, 72, stone);
    [a, b] = X(49, 59); box(a, 70, 56, b, 72, 72, chalk);
    [a, b] = X(50, 58); box(a, 72, 56, b, 104, 68, stone);
    [a, b] = X(49, 59); box(a, 102, 56, b, 106, 69, chalk);
    [a, b] = X(51, 57); box(a, 106, 58, b, 124, 66, stone);
    [a, b] = X(50, 58); box(a, 122, 57, b, 125, 67, deep);
    for (let k = 0; k < 4; k++) { [a, b] = X(51 + k, 57 - k); box(a, 125 + 3 * k, 59 + k, b, 128 + 3 * k, 65 - k, k % 2 ? jade : teal); }
    [a, b] = X(53, 55); box(a, 137, 61, b, 141, 63, gold);
    // lantern on the ledge
    const cx = s * 54;
    box(cx - 1, 40, 73, cx + 1, 41, 75, dark);
    box(cx - 3, 41, 72, cx + 3, 43, 76, brass);
    box(cx - 3, 51, 72, cx + 3, 53, 76, brass);
    box(cx - 2, 53, 73, cx + 2, 55, 75, gold);
    for (const [u, w] of [[-3, 72], [2, 72], [-3, 75], [2, 75]]) box(cx + u, 43, w, cx + u + 1, 51, w + 1, plum);
    L(cx - 2, 43, 73, cx + 2, 51, 75, glow);
    L(cx - 1, 47, 73, cx + 1, 51, 75, shine);
  });

  // ---- portal: projecting frame, two receding orders, hood, closed double doors ----
  box(-36, 0, 62, 36, 100, 72, stone);
  for (let k = 0; k < 8; k++) box(-36 + k * 2, 100 + k * 2, 62, 36 - k * 2, 102 + k * 2, 71, k % 2 ? stone : stoneLt); // stepped hood
  box(-37, 98, 62, 37, 100, 73, chalk);
  box(-37, 0, 62, 37, 6, 73, rock);
  // archivolt moulding (chalk ring around the front order), then the openings
  const outer = arch(34, DOOR.spring, DOOR.r + 8, DOOR.cx), front = arch(30, DOOR.spring, DOOR.r + 4, DOOR.cx);
  const inner = arch(DOOR.half, DOOR.spring, DOOR.r, DOOR.cx);
  fill((x, y) => ((Math.floor(y / 6) + (x > 0 ? 1 : 0)) % 2 ? chalk : stoneLt), -34, 6, 70, 34, 104, 73, (x, y) => outer(x, y) && !front(x, y));
  fill(0, -30, 1, 64, 30, 104, 74, (x, y) => front(x, y));
  fill(deep, -30, 6, 64, 30, 104, 65, (x, y) => front(x, y) && !inner(x, y)); // teal soffit of the second order
  fill(0, -DOOR.half, 1, LEAF, DOOR.half, 100, 64, (x, y) => inner(x, y));
  // door leaves fill the arch: vertical oak planks, plum seams, gold studs, brass straps and ring pulls
  fill((x, y) => {
    const u = Math.abs(x + 0.5);
    if (u < 1) return plum;
    return Math.floor(u / 4) % 2 ? oak : cider;
  }, -DOOR.half, 1, LEAF, DOOR.half, 100, LEAF + 3, (x, y) => inner(x, y));
  for (const y of [12, 34, 52]) fill(brass, -DOOR.half + 2, y, LEAF + 3, DOOR.half - 2, y + 2, LEAF + 4, (x) => Math.abs(x) > 1.5);
  for (let y = 18; y < 88; y += 8) for (let x = -22; x <= 22; x += 6) if (inner(x, y + 2) && Math.abs(x) > 3) box(x - 1, y, LEAF + 3, x + 1, y + 2, LEAF + 4, gold);
  for (const x of [-4, 3]) { box(x, 28, LEAF + 3, x + 1, 33, LEAF + 4, gold); }
  // two small barred grilles in the leaves let the lit hall show through at night
  for (const s of [-1, 1]) {
    const gx = s * 12;
    box(gx - 4, 66, LEAF, gx + 4, 76, LEAF + 4, 0);
    L(gx - 4, 66, LEAF, gx + 4, 76, LEAF + 1, glow);
    L(gx - 2, 68, LEAF, gx + 2, 75, LEAF + 1, shine); // bright core
    box(gx - 5, 65, LEAF + 3, gx + 5, 66, LEAF + 4, gold);
    box(gx - 5, 76, LEAF + 3, gx + 5, 77, LEAF + 4, gold);
    for (const u of [-3, 0, 2]) box(gx + u, 66, LEAF + 2, gx + u + 1, 76, LEAF + 3, brass);
  }
  sym((s) => {
    // back wall: a pair of tall lancets
    const cx = s * 14, head = arch(5, 58, 7, 2);
    fill(0, cx - 5, 26, -76, cx + 5, 70, -73, (x, y) => head(x - cx, y) && y > 26);
    region(lights, (x, y) => (y >= 60 ? shine : glow), cx - 5, 27, -74, cx + 5, 70, -73, (x, y) => head(x - cx, y));
    box(cx - 6, 24, -77, cx + 6, 26, -76, chalk);
  });
  // threshold landing: one voxel, flush (the approach stays clear above y = 1)
  box(-40, 0, 62, 40, 1, 80, chalk);
  box(-DOOR.half, 0, LEAF, DOOR.half, 1, 64, ash);
  sym((s) => { const [a, b] = xs(s, 27, 40); box(a, 0, 72, b, 3, 80, stone); box(a, 0, 74, b, 2, 80, chalk); });

  // ---- banners either side of the portal ----
  sym((s) => {
    const [a, b] = xs(s, 37, 47), c = s * 42;
    box(...xs(s, 35, 49).slice(0, 1), 92, 62, xs(s, 35, 49)[1], 94, 67, brass);
    box(c - 1, 94, 63, c + 1, 96, 66, dark);
    for (const e of [s * 35, s * 48]) box(Math.min(e, e - s), 91, 63, Math.max(e, e - s) + (s > 0 ? 0 : 0) + 1, 95, 67, gold);
    fill((x, y) => {
      const u = s > 0 ? x - 37 : 46 - x; // 0 inner edge .. 9 outer edge
      if (y >= 84 && y < 87) return gold;
      if (y >= 30 && y < 32) return gold;
      if (u < 1 || u >= 9) return deep;
      return u < 3 ? jade : teal;
    }, a, 20, 63, b, 92, 65, (x, y) => {
      const u = Math.abs(x - c); // swallow-tail notch at the foot
      return y >= 20 + Math.max(0, 10 - u * 2);
    });
    // gold swallow chevrons on the banner
    for (const y0 of [50, 62]) for (let k = 0; k < 4; k++) { box(c - 4 + k, y0 + k, 65, c - 3 + k, y0 + k + 2, 66, gold); box(c + 3 - k, y0 + k, 65, c + 4 - k, y0 + k + 2, 66, gold); }
    for (let k = 0; k < 3; k++) box(c - 1 - k + (k ? 0 : 0), 70 + k, 65, c + 1 + k, 71 + k, 66, shine), box(c - 1 - k, 76 - k, 65, c + 1 + k, 77 - k, 66, shine);
    box(c - 3, 73, 65, c + 3, 74, 66, shine);
  });

  // ---- crest: the gold swallow on a teal heater shield, keystone of the portal ----
  const shield = (x, y) => {
    const ax = Math.abs(x); if (ax >= 16 || y < 104 || y >= 138) return false;
    if (y >= 122) return true;
    return ax < 16 * Math.sqrt(Math.max(0, 1 - ((122 - y) / 18) ** 2));
  };
  const inset = (x, y) => shield(x * 16 / 13.5, 122 - (122 - y) * 16 / 13.5) && y < 135.5 && y >= 106;
  fill((x, y) => (inset(x, y) ? deep : gold), -16, 104, 70, 16, 138, 75, shield);
  fill(jade, -15, 105, 75, 15, 137, 76, (x, y) => shield(x, y) && !inset(x, y) && shield(x * 1.1, 122 - (122 - y) * 1.1));
  const S = (x, y) => [x, 121 + y, 76.5];
  // heraldic swallow, head up: small head, sickle wings (rise to the wrist, tips drooping), long forked tail
  const bird = [
    Taper(S(0, 5), S(0, -4), 2.3, 1.2), Taper(S(0, 7.6), S(0, 8), 2.1, 2.1), Taper(S(0, 9.8), S(0, 11), 0.8, 0.3),
    ...[-1, 1].flatMap((s) => [
      Taper(S(s * 1, 3.5), S(s * 6.5, 7.5), 1.9, 1.5), Taper(S(s * 6.5, 7.5), S(s * 12.4, 3), 1.5, 0.4),
      Taper(S(s * 1, 2), S(s * 6, 5), 1.6, 0.8),
      Taper(S(s * 0.6, -3), S(s * 3.2, -9), 1.2, 0.7), Taper(S(s * 3.2, -9), S(s * 5.4, -12.4), 0.7, 0.3),
    ]),
  ];
  const isBird = (x, y) => bird.some((t) => t(x, y, 76.5));
  fill((x, y) => (isBird(x, y + 1.5) ? gold : shine), -15, 104, 76, 15, 137, 78, (x, y) => isBird(x, y) && inset(x, y + 0.01));

  // ---- nave roof: stepped teal slate courses, ridge cap with gold cresting ----
  const R = roof.box;
  for (let i = 0; i < 13; i++) {
    const w = 52 - 4 * i, y = EAVE + 5 * i;
    R(-w, y, -74, w, y + 5, 58, teal);
    for (let z = -74; z < 58; z += 8) for (const s of [-1, 1]) {
      const [a, b] = xs(s, w - 4, w), ze = Math.min(58, z + 8);
      R(a, y, z, b, y + 4, ze, pick([teal, teal, deep, mix(teal, slate, 0.4)], hash(z, i, s)));
      R(a, y + 4, z, b, y + 5, ze, i % 2 ? jade : mix(jade, teal, 0.3));
    }
  }
  R(-3, 163, -74, 3, 167, 58, deep);
  R(-2, 166, -74, 2, 167, 58, jade);
  for (let z = -70; z < 56; z += 12) R(-1, 167, z, 1, 169, z + 2, gold);

  // ---- aisle lean-to roofs ----
  sym((s) => {
    for (let j = 0; j < 8; j++) {
      const [a, b] = xs(s, NAVE, 88 - 5 * j), y = 52 + 2 * j;
      R(a, y, -74, b, y + 3, 58, j % 3 === 2 ? deep : teal);
      const [c, d] = xs(s, 83 - 5 * j, 88 - 5 * j);
      R(c, y + 2, -74, d, y + 3, 58, jade);
    }
  });

  // ---- crow-stepped gables (front with the rose window, back plain) ----
  for (const [z0, z1, front] of [[56, 62, true], [-78, -72, false]]) {
    for (let k = 0; k < 6; k++) {
      const w = 48 - 8 * k, top = 126 + 11 * k;
      R(-w, EAVE, z0, w, top, z1, stone);
      R(-w - 1, top - 2, z0 - 1, w + 1, top, z1 + 2, chalk);
      R(-w - 1, top - 4, z0 - 1, w + 1, top - 2, z1 + 2, k % 2 ? ash : stoneLt);
    }
    R(-4, 181, z0, 4, 189, z1, stone);
    R(-5, 187, z0 - 1, 5, 189, z1 + 2, chalk);
    R(-2, 189, z0 + 1, 2, 193, z1 - 1, brass);
    R(-1, 193, z0 + 2, 1, 196, z1 - 2, gold);
    if (!front) {
      // back gable oculus and a pair of tall lancets in the nave's back wall
      const oc = 150, d = (x, y) => Math.hypot(x, y - oc);
      region(roof, 0, -8, oc - 8, z0, 8, oc + 8, z0 + 3, (x, y) => d(x, y) < 6.6);
      region(lights, (x, y) => (d(x, y) > 3.5 ? glow : shine), -8, oc - 8, z0 + 2, 8, oc + 8, z0 + 3, (x, y) => d(x, y) < 6.6);
      region(roof, chalk, -10, oc - 10, z0 - 1, 10, oc + 10, z0, (x, y) => d(x, y) >= 6.6 && d(x, y) < 9);
      continue;
    }
    // rose window: chalk ring, glowing petals, tracery spokes, gold boss
    const rc = 152, RO = 10.2, d = (x, y) => Math.hypot(x, y - rc);
    region(roof, 0, -12, rc - 12, 58, 12, rc + 12, 64, (x, y) => d(x, y) < RO);
    region(lights, (x, y) => (d(x, y) > 6 ? glow : shine), -12, rc - 12, 58, 12, rc + 12, 59, (x, y) => d(x, y) < RO);
    region(roof, (x, y) => (y > rc ? chalk : stoneLt), -15, rc - 15, 62, 15, rc + 15, 64, (x, y) => d(x, y) >= RO && d(x, y) < 13.2);
    region(roof, deep, -12, rc - 12, 59, 12, rc + 12, 61, (x, y) => {
      const r = d(x, y), a = Math.atan2(y - rc, x);
      if (r > RO) return false;
      if (Math.abs(r - 5.6) < 0.7) return true;
      return Math.abs(Math.sin(4 * a)) * r < 0.9 && r > 2;
    });
    region(roof, gold, -3, rc - 3, 59, 3, rc + 3, 62, (x, y) => d(x, y) < 2.6);
  }

  // ---- fleche: teal base, glowing lantern stage, stepped spire, gold ball, swallow weathervane ----
  const fz = -8;
  R(-10, 148, fz - 10, 10, 174, fz + 10, deep);
  for (const [u, w] of [[-10, -10], [7, -10], [-10, 7], [7, 7]]) R(u, 150, fz + w, u + 3, 174, fz + w + 3, jade);
  R(-11, 172, fz - 11, 11, 175, fz + 11, gold);
  for (const [u, w] of [[-9, -9], [6, -9], [-9, 6], [6, 6]]) R(u, 175, fz + w, u + 3, 187, fz + w + 3, chalk);
  L(-6, 175, fz - 6, 6, 187, fz + 6, glow);
  L(-6, 183, fz - 6, 6, 187, fz + 6, shine);
  R(-10, 187, fz - 10, 10, 189, fz + 10, brass);
  for (let k = 0; k < 8; k++) {
    const w = 9 - k;
    R(-w, 189 + 2 * k, fz - w, w, 191 + 2 * k, fz + w, k % 2 ? teal : deep);
    R(-w, 190 + 2 * k, fz - w, w, 191 + 2 * k, fz + w, k % 2 ? jade : teal);
  }
  R(-2, 205, fz - 2, 2, 208, fz + 2, gold);
  R(-1, 208, fz - 1, 1, 211, fz + 1, brass);
  // the vane: a swallow in profile flying east (forked tail west, raised swept wing, beak east), on the rod
  const vane = ['.........#.........', '........##.........', '#......###.........', '.##...####.....##..', '...################', '.##......#####.....'];
  vane.forEach((row, i) => { for (let j = 0; j < row.length; j++) if (row[j] === '#') R(j - 9, 216 - i - 1, fz - 1, j - 8, 216 - i, fz + 1, i < 3 ? gold : i === 4 ? gold : brass); });

  // ---- walls: mortar courses and sunlit quoins on plain stone ----
  frame.paint((x, y, z, cur) => (cur === stone && y % 12 === 11 ? course : null), () => true);
  frame.paint((x, y, z, cur) => (cur === stone && (Math.floor(y / 6) % 2) && (Math.abs(Math.abs(x + 0.5) - NAVE) < 4 || Math.abs(Math.abs(x + 0.5) - AISLE) < 4) && (z >= 54 || z <= -71) ? stoneLt : null), () => true);
  roof.paint((x, y, z, cur) => (cur === stone && y % 12 === 11 ? course : null), () => true);

  return {
    frame, roof, lights,
    scale: 2 * VOXEL,
    footprint: [12, 10],
    doorZ: 5,
    door: { x: 0, z: 5, width: 3, height: 3.75, leafZ: (LEAF + 4) / 16, arch: 94 / 16 },
    cutawayBoxes: [
      [-3, 0, -4.75, 3, EAVE / 16, 3.875], // nave
      [-5.25, 0, -4.5, -3, 3.5, 3.5], // west aisle
      [3, 0, -4.5, 5.25, 3.5, 3.5], // east aisle
      [-3.75, 0, 3.5, 3.75, 6.5, 4.75], // facade buttresses and portal
    ],
  };
}
