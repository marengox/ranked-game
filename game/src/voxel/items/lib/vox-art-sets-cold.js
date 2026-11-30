// Shared palettes, shapes and stamps of the two cold-season Rare sets in voxels: Gravelight (haunted) and Rimeguard (glacier).
// Not an item (the registry only reads top-level files of items/). Colours are the 2D art's true ramps (assets/items/lib/art-sets-cold.js),
// so the voxel sets keep the sprites' palettes; every item module declares the ramps it uses in its own `ramps`.
import { GRAVE, RIME, THREAD } from '../../../assets/items/lib/art-sets-cold.js';

export { GRAVE, RIME, THREAD };

// ---- Gravelight ramps (moth wool, dark wool, amber lining, boot leather, lantern thread) ----
export const GRAVE_RAMPS = Object.freeze({
  moth: GRAVE.moth,
  mothD: GRAVE.mothD,
  lining: GRAVE.lining,
  gboot: GRAVE.gboot,
  thread: GRAVE.thread,
  threadD: ['#f0a020', '#c27410', '#9a560a', '#6a3a06', '#301604'], // the shadowed wing of the stitched moth
});

// ---- Rimeguard ramps (ice-blue mail, steel, white fur, quilt, strap, frost) ----
export const RIME_RAMPS = Object.freeze({
  mail: RIME.mail,
  steel: RIME.steel,
  plate: RIME.plate,
  fur: RIME.fur,
  quilt: RIME.quilt,
  strap: RIME.strap,
  frost: RIME.frost,
  mailD: ['#5f93c4', '#4a78a8', '#365a86', '#2a4670', '#0c1c38'], // the same mail one step down: alternate bands read as links
  gem: ['#b8f2ff', '#68d0f0', '#3a96cc', '#2670a8', '#0c2a50'],   // the frost ramp one step down: a gem that reads against white fur
  bsteel: ['#d0e4f6', '#7ea0c6', '#6488b2', '#46689a', '#14243e'], // the boot plate: bluer than the helm so it parts from the white fur
});

// ---- shapes (model space, see body/space.js) ----
export const inside = (s) => (x, y, z) => s(x, y, z) <= 0;
// a polygon in the x-y plane, extruded through z0..z1 (a signed-distance-free test: use with fillWhere)
export const prism = (pts, z0, z1) => (x, y, z) => {
  if (z < z0 || z >= z1) return false;
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};
// blocky teeth along a hem: n voxels wide, one voxel deep, alternating (cheap to mesh, clean at game distance)
export const teeth = (x, n = 3) => (Math.floor((x + 24) / n) % 2 === 0 ? 0 : 1);

// ---- stamps ----
// Draw a picture on a vertical plane: rows[0] is the top row, x0 the left edge of the first column (model x, voxel edge),
// yTop the top edge of the first row, z the voxel index (the voxel z..z+1). back = seen from behind (columns run towards -x).
export function stamp(f, g, rows, map, x0, yTop, z, back = false) {
  rows.forEach((row, j) => [...row].forEach((ch, i) => {
    const m = map[ch];
    if (!m) return;
    f.dot(g, m, (back ? x0 - i : x0 + i) + 0.5, yTop - j - 0.5, z + 0.5);
  }));
}
// The Gravelight moth, 7 x 6: lit upper wings with an eye spot, a dark body, warmer lower wings.
export const MOTH = Object.freeze(['a.d.d.a', 'yyydyyy', 'yeydyey', 'yyydyyy', '.wwdww.', '..wdw..']);
export const MOTH_MAP = Object.freeze({ a: '#6a4410', d: '#5a3a0c', y: 'thread', e: '#6a4410', w: 'threadD' });

// Fill every voxel of a bone frame whose model-space centre passes test, with a material that may depend on the position
// ((x, y, z) => material | 0): one pass paints a coat with its hem, collar and placket. Later calls win.
export function paintBy(f, g, test, mat) {
  const [ox, oy, oz] = f.offset;
  for (let z = 0; z < g.d; z++) for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
    const mx = x + ox + 0.5, my = y + oy + 0.5, mz = z + oz + 0.5;
    if (!test(mx, my, mz)) continue;
    const m = typeof mat === 'function' ? mat(mx, my, mz) : mat;
    if (m) g.v[(z * g.h + y) * g.w + x] = m;
  }
  return g;
}

// The same in plain GRID coordinates, for held and attached models (kit.grid(w, h, d), no bone frame).
export function fillBy(g, test, mat) {
  for (let z = 0; z < g.d; z++) for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
    if (!test(x + 0.5, y + 0.5, z + 0.5)) continue;
    const m = typeof mat === 'function' ? mat(x + 0.5, y + 0.5, z + 0.5) : mat;
    if (m) g.v[(z * g.h + y) * g.w + x] = m;
  }
  return g;
}
