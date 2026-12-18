// Guild crest banner (hall, wall 1x2: 32 wide, 64 tall): a heraldic banner hanging from a gold rod on two wall
// brackets. A field of the livery colour with soft vertical folds, a trim border, a heater shield in the middle with a
// raised emblem, and a swallow-tail bottom finished with a hanging fringe. The cloth sways a little (still under
// reduced motion). OWNER: hall-art-fittings.
// build({ THREE, tint, trim, emblem }): tint = field colour (default guild teal), trim = metal (default gold),
// emblem in BANNER_EMBLEMS (default 'swallow'), so the runtime can show season / rank / venue banners.
// Parts: rod (static: brackets, rod, finials), cloth (pivot at the rod: field, shield, emblem, fringe).
import { sculpt, assemble, Cyl, Ell, Star, lighten, darken } from '../../home/art/lib/furniture-b.js';

export const BANNER_EMBLEMS = Object.freeze(['swallow', 'crown', 'star', 'tower']);
export const BANNER_DEFAULTS = Object.freeze({ tint: '#16757a', trim: '#ffb739', emblem: 'swallow' });
const HEX = /^#[0-9a-f]{6}$/i;
const EMBLEM_FIT = { swallow: [8, 9, 36], crown: [8, 8, 35], star: [8.6, 8.6, 35], tower: [8, 8.6, 35] };   // voxels per emblem unit (u, v), centre y
const IRON = '#3d4768';

// distance from (u, v) to the segment a-b, with the radius tapering r0 -> r1 along it
const seg = (u, v, ax, ay, bx, by, r0, r1 = r0) => {
  const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((u - ax) * dx + (v - ay) * dy) / L));
  return Math.hypot(u - ax - t * dx, v - ay - t * dy) <= r0 + (r1 - r0) * t;
};
const inPoly = (u, v, P) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [xi, yi] = P[i], [xj, yj] = P[j]; if ((yi > v) !== (yj > v) && u < ((xj - xi) * (v - yi)) / (yj - yi) + xi) c = !c; } return c; };
const WING = [[0.08, 0.32], [0.32, 0.48], [0.58, 0.42], [0.82, 0.18], [1.0, -0.3], [0.74, -0.06], [0.44, 0.02], [0.1, -0.1]];   // one wing, |u|
const ell = (u, v, cx, cy, rx, ry) => ((u - cx) / rx) ** 2 + ((v - cy) / ry) ** 2 <= 1;
const star = Star(0, 0.06, 1, 0.42, 5);
// An emblem in unit space (u right, v up, both about -1..1): 0 = none, 1 = metal, 2 = a hole showing the field (door,
// eye, jewel), 3 = metal in shade.
// bold (swallow only) thickens the strokes for small sizes. Shared with the grand hearth's swallow plaque.
export function emblemMask(kind, u, v, bold = 1) {
  const a = Math.abs(u);
  if (kind === 'crown') {
    if (v < -0.62 || v > 0.86) return 0;
    if (v < -0.22) return a <= 0.78 ? (v > -0.5 && v < -0.34 && Math.abs(((u + 0.78) % 0.39) - 0.19) < 0.07 ? 2 : 1) : 0;   // band with jewels
    if (ell(u, v, 0, 0.76, 0.14, 0.14) || ell(u, v, 0.66, 0.56, 0.13, 0.13) || ell(u, v, -0.66, 0.56, 0.13, 0.13)) return 1;
    const point = (c, w, top) => Math.abs(u - c) <= w * (1 - (v + 0.22) / (top + 0.22));
    return point(0, 0.34, 0.66) || point(0.64, 0.26, 0.46) || point(-0.64, 0.26, 0.46) || (v < 0.02 && a <= 0.74) ? 1 : 0;
  }
  if (kind === 'star') return star(u, v) ? (u > 0.08 && v < 0.06 ? 3 : 1) : 0;
  if (kind === 'tower') {
    if (v < -0.92 || v > 0.86) return 0;
    if (v < -0.74) return a <= 0.62 ? 1 : 0;                                           // plinth
    if (v > 0.5) return a <= 0.58 && Math.floor((u + 0.58) / 0.232) % 2 === 0 ? 1 : 0; // merlons
    if (a > 0.5) return 0;
    if ((a <= 0.2 && v < -0.36) || ell(u, v, 0, -0.36, 0.2, 0.2)) return 2;              // arched door
    if (a <= 0.07 && v > 0.04 && v < 0.34) return 2;                                   // arrow slit
    return 1;
  }
  // swallow, side-on and flying up-left: head and beak, a slim body, the near wing raised as a sickle, the far wing
  // down, a long forked tail. Front-on (as on the Guild Hall facade) it read as an anchor or pickaxe at 16-20 voxels;
  // the profile keeps the bird readable at banner and plaque size. bold thickens the strokes.
  const k = bold;
  if (ell(u, v, -0.6, 0.2, 0.2 * k, 0.18 * k) || seg(u, v, -0.72, 0.22, -0.95, 0.26, 0.06 * k, 0.03 * k)) return 1;        // head, beak
  if (seg(u, v, -0.5, 0.14, 0.28, -0.08, 0.17 * k, 0.09 * k)) return 1;                                                    // body
  if (seg(u, v, -0.3, 0.2, 0.08, 0.72, 0.15 * k, 0.1 * k) || seg(u, v, 0.08, 0.72, 0.9, 1.0, 0.1 * k, 0.035 * k)) return 1;   // near wing
  if (seg(u, v, -0.28, 0.02, -0.4, -0.42, 0.11 * k, 0.07 * k) || seg(u, v, -0.4, -0.42, -0.2, -0.8, 0.07 * k, 0.03 * k)) return 1; // far wing
  if (seg(u, v, 0.22, -0.04, 0.98, -0.16, 0.08 * k, 0.035 * k) || seg(u, v, 0.2, -0.1, 0.78, -0.62, 0.08 * k, 0.035 * k)) return 1; // forked tail
  return 0;
}

const tailEdge = (x) => 3 + Math.round(9 * (1 - Math.min(1, Math.abs(x - 15.5) / 12.5)));   // lowest at the sides, notch in the middle
// a heater shield: flat top, straight sides, curving to a point at the bottom
const shield = (x, y, inset = 0) => {
  const dx = Math.abs(x - 16), top = 48 - inset, mid = 34, bot = 20 + inset * 1.4, half = 10 - inset;
  if (y >= top || y < bot) return false;
  if (y >= mid) return dx < half;
  const t = (mid - y) / (mid - bot);
  return dx < half * Math.pow(Math.max(0, 1 - t * t), 0.7);
};

function build(opts = {}) {
  const tint = HEX.test(opts.tint ?? '') ? opts.tint : BANNER_DEFAULTS.tint;
  const trim = HEX.test(opts.trim ?? '') ? opts.trim : BANNER_DEFAULTS.trim;
  const emblem = BANNER_EMBLEMS.includes(opts.emblem) ? opts.emblem : BANNER_DEFAULTS.emblem;
  const deep = darken(tint, 0.34), lite = lighten(tint, 0.16), trimD = darken(trim, 0.32), trimL = lighten(trim, 0.5);

  // the rod: two wall brackets, a gold rod, ball finials
  const rod = sculpt(0, 0, 0, 32, 64, 10);
  for (const x of [5, 26]) { rod.box(x, 58, 0, x + 2, 62, 2, IRON); rod.box(x, 60, 2, x + 2, 62, 6, IRON); }
  rod.fill(trimD, Cyl('x', 60, 5, 1.6, 1, 31));
  rod.fill(trim, Cyl('x', 60.6, 5.3, 1.1, 1, 31));
  for (const x of [1.5, 30.5]) { rod.fill(trim, Ell(x, 60, 5, 1.9, 2.4, 1.9)); rod.dot(x < 16 ? 1 : 30, 62, 5, trimL); }

  // the cloth: field 2 deep (z 2..4), loops over the rod, trim border raised to z 5
  const c = sculpt(0, 0, 0, 32, 64, 10);
  for (let x = 3; x < 29; x++) c.box(x, tailEdge(x), 2, x + 1, 58, 4, (x % 6 === 4) ? deep : (x % 6 === 5 ? lite : tint));
  for (let x = 4; x < 28; x += 5) { c.box(x, 56, 3, x + 3, 62, 4, deep); c.box(x, 62, 4, x + 3, 63, 5, deep); c.box(x, 57, 6, x + 3, 62, 7, tint); }
  c.box(3, 54, 2, 29, 56, 5, trim); c.box(3, 55, 4, 29, 56, 5, trimL);                       // top band
  c.box(3, 6, 4, 5, 54, 5, trim); c.box(27, 6, 4, 29, 54, 5, trimD);                         // side borders (lit left, shaded right)
  for (let x = 3; x < 29; x++) { const e = tailEdge(x); c.box(x, e, 4, x + 1, e + 2, 5, x < 16 ? trim : trimD); }
  // fringe under the tail edge: threads every other column, gold and shadow alternating
  for (let x = 3; x < 29; x++) { const e = tailEdge(x), len = x % 2 ? 2 : 3; c.box(x, e - len, 3, x + 1, e, 4, x % 4 < 2 ? trim : trimD); }
  // the shield: a trim rim, a deep field, the emblem raised in the trim metal
  c.fill(trim, (x, y, z) => z >= 4 && z < 5 && shield(x, y));
  c.fill(trimL, (x, y, z) => z >= 4 && z < 5 && shield(x, y) && !shield(x - 1.2, y + 1.2));    // rim lit on the upper left
  c.fill(trimD, (x, y, z) => z >= 4 && z < 5 && shield(x, y) && !shield(x + 1.2, y - 1.2));    // rim shadow on the lower right
  c.fill(deep, (x, y, z) => z >= 4 && z < 5 && shield(x, y, 2));
  // emblem in voxel centres (x + 0.5, y + 0.5), one uniform scale; lit where the upper-left neighbour is empty, shaded lower right
  const [su, sv, cy] = EMBLEM_FIT[emblem], E = (x, y) => emblemMask(emblem, (x - 16) / su, (y - cy) / sv, 1.3), metal = (x, y) => { const m = E(x, y); return m === 1 || m === 3; };   // swallow strokes bold at banner size
  c.fill(trim, (x, y, z) => z >= 5 && z < 6 && shield(x, y, 2) && metal(x, y));
  c.paint((x, y, z, cur) => (cur !== trim ? null : E(x + 0.5, y + 0.5) === 3 || !metal(x + 1.5, y - 0.5) ? trimD : !metal(x - 0.5, y + 1.5) ? trimL : null), (x, y, z) => z >= 5);
  return assemble([16, 0], { rod: { s: rod }, cloth: { s: c, pivot: [16, 60, 5], parent: 'rod' } }, { animate });
}
function animate(p, { t, reduced }) {
  if (!p.cloth) return;
  if (reduced) { p.cloth.rotation.x = 0; p.cloth.rotation.z = 0; return; }
  p.cloth.rotation.x = Math.sin(t * 1.05) * 0.025;
  p.cloth.rotation.z = Math.sin(t * 0.63 + 1) * 0.008;
}

export default { id: 'guild-crest-banner', build, animate };
