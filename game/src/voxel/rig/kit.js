// The item kit: what every item builder receives as its argument, so artists draw garments from the body instead of
// from coordinates. Pure (no three.js, no DOM). The guide is docs/ranked-game-voxel-art.md; read it first.
//
//   worn: { torso: (kit) => Grid3 }       kit.bone / kit.size / kit.origin / kit.body / kit.below are set
//   held / attached: model: (kit) => ...   kit.grid(w, h, d) makes the canvas; no body, no bone
//
// Coordinates are always GRID coordinates (voxel space of the grid being drawn, x right = the model's left, y up,
// z forward); kit.origin is where the joint (pivot) sits in that grid, kit.rel(x, y, z) converts from joint-relative.
import { Grid3, fill, paint, merge, clone, mirrorX, get, set, count, Ell, Box, Cyl, Cap, Ext, AND, OR, NOT, RAMPS, meshData } from '../engine.js';
import { GRIDS } from '../body/skeleton.js';

export const PAIRS = Object.freeze({ armR: 'armL', armL: 'armR', handR: 'handL', handL: 'handR', legR: 'legL', legL: 'legR' });

const inGrid = (g, x, y, z) => x >= 0 && y >= 0 && z >= 0 && x < g.w && y < g.h && z < g.d;

// Occupied bounding box of a grid: { x0, x1, y0, y1, z0, z1 } (x1 etc. exclusive), or null when empty.
export function bbox(g) {
  let b = null;
  for (let z = 0; z < g.d; z++) for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
    if (!g.v[(z * g.h + y) * g.w + x]) continue;
    if (!b) b = { x0: x, x1: x + 1, y0: y, y1: y + 1, z0: z, z1: z + 1 };
    else { b.x0 = Math.min(b.x0, x); b.x1 = Math.max(b.x1, x + 1); b.y0 = Math.min(b.y0, y); b.y1 = Math.max(b.y1, y + 1); b.z0 = Math.min(b.z0, z); b.z1 = Math.max(b.z1, z + 1); }
  }
  return b;
}
// Front-most / back-most occupied z at column (x, y) (the voxel index), the highest occupied y at (x, z); -1 when none.
export function frontZ(g, x, y) { for (let z = g.d - 1; z >= 0; z--) if (get(g, x, y, z)) return z; return -1; }
export function backZ(g, x, y) { for (let z = 0; z < g.d; z++) if (get(g, x, y, z)) return z; return -1; }
export function topY(g, x, z) { for (let y = g.h - 1; y >= 0; y--) if (get(g, x, y, z)) return y; return -1; }

// shell(source, region, n, mat, { inner }) -> a new grid (same size as source): the source's surface grown outward
// by n voxels (Euclidean distance, so n = 1 is the 6 face neighbours, 1.5 adds edges, 2 is a round 2-voxel skin),
// limited to where region(x, y, z) is true (centres, like fill). With inner (default true) the source voxels inside
// the region are painted too, so the garment covers the skin there; inner: false paints only the new outer layer.
// mat is a material, or a function (x, y, z) => material | 0 for patterns (stripes, trim, checks).
export function shell(source, region, n, mat, { inner = true } = {}) {
  const out = Grid3(source.w, source.h, source.d), r = Math.ceil(n), offs = [];
  for (let dz = -r; dz <= r; dz++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++)
    if ((dx || dy || dz) && dx * dx + dy * dy + dz * dz <= n * n + 1e-6) offs.push([dx, dy, dz]);
  const pick = typeof mat === 'function' ? mat : () => mat;
  for (let z = 0; z < source.d; z++) for (let y = 0; y < source.h; y++) for (let x = 0; x < source.w; x++) {
    if (!region(x + 0.5, y + 0.5, z + 0.5)) continue;
    let on = !!get(source, x, y, z);
    if (on) { if (!inner) continue; }
    else on = offs.some(([dx, dy, dz]) => get(source, x + dx, y + dy, z + dz));
    if (on) { const m = pick(x + 0.5, y + 0.5, z + 0.5); if (m) set(out, x, y, z, m); }
  }
  return out;
}
export const triangles = (g, ramps = RAMPS) => meshData(g, { ramps }).indices.length / 3;

// makeKit({ bone, slot, kind, body, below, hand }) -> kit
//   bone, size, origin   the bone being drawn (worn only), and GRIDS[bone]
//   body                 Grid3 copy of the base body for this bone (skin and plain underclothes, no hair or face)
//   below                Grid3 copy of everything already painted into this bone (base, hair, face, items in lower
//                        slots), honouring every equipped item's hides. Wrap THIS to hug what is really there.
//   slot, hand           the catalog slot, and 'R' | 'L' for held items (mainHand = R, offHand = L)
export function makeKit({ bone = null, slot = null, kind = 'worn', body = null, below = null, hand = null } = {}) {
  const size = bone ? GRIDS[bone].size.slice() : null, origin = bone ? GRIDS[bone].origin.slice() : null;
  const kit = {
    kind, bone, slot, hand, size, origin, body, below: below ?? body,
    // canvases and engine tools
    grid: (w, h, d) => (w === undefined ? (size ? Grid3(...size) : (() => { throw new Error('kit.grid(w, h, d): give a size'); })()) : Grid3(w, h, d ?? w)),
    fill, paint, merge, clone, mirrorX, get, set, count,
    Ell, Box, Cyl, Cap, Ext, AND, OR, NOT, RAMPS,
    // body-aware helpers
    shell: (region, n, mat, opts) => shell(opts?.from ?? kit.below ?? kit.body, region, n, mat, opts),
    cover: (region, mat) => shell(kit.below ?? kit.body, region, 0, mat),
    bbox: (g = kit.below ?? kit.body) => bbox(g),
    frontZ: (x, y, g = kit.below ?? kit.body) => frontZ(g, x, y),
    backZ: (x, y, g = kit.below ?? kit.body) => backZ(g, x, y),
    topY: (x, z, g = kit.below ?? kit.body) => topY(g, x, z),
    rel: (x, y, z) => [x + (origin?.[0] ?? 0), y + (origin?.[1] ?? 0), z + (origin?.[2] ?? 0)],
    mirror: mirrorX,
    // the same kit seen from the paired bone, mirrored (used by mirrored()); null for unpaired bones
    flip: () => (PAIRS[bone] ? makeKit({ bone: PAIRS[bone], slot, kind, body: body && mirrorX(body), below: below && mirrorX(below), hand }) : null),
  };
  return kit;
}

// mirrored(build): the builder for the paired bone, from the one for this bone. Draw armR; get armL for free.
export const mirrored = (build) => (kit) => {
  const flipped = kit.flip();
  if (!flipped) throw new Error('mirrored(): ' + kit.bone + ' has no left/right pair');
  return mirrorX(build(flipped));
};
// sides('arm', build) -> { armR: build, armL: mirrored(build) }; also 'hand' and 'leg'.
export const sides = (prefix, build) => ({ [prefix + 'R']: build, [prefix + 'L']: mirrored(build) });
