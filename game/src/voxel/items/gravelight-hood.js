// Gravelight Hood (head, rare): a deep moth-grey cowl, its face opening lined in candle-lit amber, a short mantle over the shoulders, and a
// candle that never burns down on the crown (a flickering flame). Hides all hair. The candle stands on the character's right, so it is never
// dead centre; the back has a lantern-yellow seam and a moth embroidered in thread.
import { boneFrame, grow, sdBox } from '../body/space.js';
import { skull } from '../body/anatomy.js';
import { GRAVE_RAMPS, inside, stamp, MOTH, MOTH_MAP, teeth } from './lib/vox-art-sets-cold.js';

// the face opening: a rounded box from under the chin to the brow, cut through the front of the hood
const opening = sdBox(0, 33, 10.5, 6.9, 7.4, 6, 3);
// the cowl: the skull grown by 2 (a rounded block: flat planes mesh cheaply and stay clean at game distance)
const hood = grow(skull, 2);
// a short mantle: over the shoulders, longer behind than in front, ending in blocky scallops
const mantle = (x, y, z) => Math.max(sdBox(0, 24.6, 0.5, 9, 3.3, 6.5, 2.2)(x, y, z), (z > 1 ? 23.4 : 22.2 + teeth(x, 3)) - y);

function headGrid() {
  const f = boneFrame('head'), g = f.grid(), open = grow(opening, 0), rim = grow(opening, 1.25);
  f.fillWhere(g, 'moth', (x, y, z) => hood(x, y, z) <= 0 && open(x, y, z) > 0);
  // the amber lining round the opening, and a darker band of wool at the bottom of the cowl
  f.fillWhere(g, 'lining', (x, y, z) => hood(x, y, z) <= 0 && open(x, y, z) > 0 && rim(x, y, z) <= 0);
  f.fillWhere(g, 'mothD', (x, y, z) => hood(x, y, z) <= 0 && open(x, y, z) > 0 && y < 25.9 && rim(x, y, z) > 0);
  // the thread: a yellow line round the outside of the face opening (front only)
  const thread = grow(opening, 2.25);
  f.fillWhere(g, 'thread', (x, y, z) => z > 9.6 && hood(x, y, z) <= 0 && thread(x, y, z) <= 0 && rim(x, y, z) > 0 && y > 25.9);
  // the back: a seam up the middle and a moth embroidered on the cowl
  f.fillWhere(g, 'thread', (x, y, z) => z < -9 && Math.abs(x) < 0.6 && hood(x, y, z) <= 0 && (y > 40.5 || y < 31));
  stamp(f, g, MOTH, MOTH_MAP, 3.5, 40, -11, true);
  return g;
}
function torsoGrid() {
  const f = boneFrame('torso'), g = f.grid();
  f.fillWhere(g, 'moth', (x, y, z) => mantle(x, y, z) <= 0);
  f.fillWhere(g, 'mothD', (x, y, z) => mantle(x, y, z) <= 0 && y < 22.2 + (z > 1 ? 1.2 : 0.8));
  return g;
}

// the candle: a wax stub (sunk into the crown) and a flame that flickers
const candle = (kit) => {
  const wax = kit.grid(4, 7, 4);
  kit.fill(wax, 'candle', kit.Box(0, 0, 0, 4, 6, 4));
  kit.paint(wax, [[3, 6, 1, 'candle'], [0, 5, 1, 0], [0, 4, 2, 'candle']]);          // a stub with a drip
  kit.fill(wax, 'thread', kit.Box(1, 6, 1, 3, 7, 3));                                   // the wick
  const flame = kit.grid(2, 4, 2);
  kit.fill(flame, 'flame', kit.Box(0, 0, 0, 2, 2, 2));
  kit.fill(flame, 'thread', kit.Box(0, 1, 0, 2, 3, 2));
  kit.fill(flame, 'flame', kit.Box(0, 3, 0, 1, 4, 1));
  return { parts: { wax: { grid: wax, pivot: [2, 0, 2], at: [0, 0, 0] }, flame: { grid: flame, pivot: [1, 0, 1], at: [0, 7, 0], parent: 'wax' } } };
};

export default {
  id: 'gravelight-hood',
  hides: { hair: 'all' },
  ramps: { ...GRAVE_RAMPS, candle: ['#fffaec', '#ecdfc2', '#c4b490', '#988862', '#34281a'], flame: ['#ffffff', '#fff8d0', '#ffe888', '#ffd04a', '#f0a020'] },
  worn: { head: headGrid, torso: torsoGrid },
  attached: { anchor: 'crown', model: candle, at: [5, 0, 3.5] },
  animate(parts, { time, reduced }) {
    if (reduced || !parts.flame) return;
    const t = time * 9;
    parts.flame.rotation.z = Math.sin(t) * 0.12 + Math.sin(t * 2.3) * 0.06;
    parts.flame.scale.y = 1 + Math.sin(t * 1.7) * 0.12;
  },
};
