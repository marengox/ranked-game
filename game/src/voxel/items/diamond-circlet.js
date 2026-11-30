// Diamond Circlet (head, epic): a thin platinum band set on the brow with one tall blue-white diamond (the Diamond rank's blue) that
// carries a four-point glint, and two small side points with a sapphire at their foot. It sits over the hair (nothing is hidden;
// Ben's spikes poke through above it). The 3D version of src/assets/items/diamond-circlet.js.
//   worn.head   the band round the skull, the two side points, the stud and the point behind
//   attached    (crown anchor) the cut diamond, standing out of the band in front, and a glint that twinkles on it
import { boneFrame, sdBox, grow, inter } from '../body/space.js';
import { skull } from '../body/anatomy.js';
import { PLATINUM, SAPPHIRE, DIAMOND } from './lib/vox-art-ranks.js';

// the band: the skull grown by 3 (one voxel proud of the hair), two rows tall, over the brow (the brows are at y 37)
const BAND_Y0 = 38, BAND_Y1 = 40;
const bandShape = grow(skull, 3);

function headGrid() {
  const f = boneFrame('head'), g = f.grid();
  f.fillWhere(g, 'band', (x, y, z) => y >= BAND_Y0 && y < BAND_Y1 && bandShape(x, y, z) <= 0);
  f.fillWhere(g, 'bandLo', (x, y, z) => y >= BAND_Y0 && y < BAND_Y0 + 1 && bandShape(x, y, z) <= 0);
  // the side points: two small pyramids on the front corners of the band, a sapphire in the band at their foot
  for (const s of [-1, 1]) {
    const cx = s * 6;
    f.fillWhere(g, 'band', (x, y, z) => z >= 10 && z < 12 && y >= BAND_Y1 && y < BAND_Y1 + 2 && Math.abs(x - cx) <= (y < BAND_Y1 + 1 ? 1.2 : 0.2));
    f.fillWhere(g, 'sapph', (x, y, z) => z >= 11 && z < 12 && y >= BAND_Y0 && y < BAND_Y1 && Math.abs(x - cx) < 0.6);
  }
  // behind: a stud on the band and a small point above it
  f.fillWhere(g, 'sapph', (x, y, z) => z >= -12 && z < -11 && y >= BAND_Y0 && y < BAND_Y1 && Math.abs(x) < 0.6);
  f.fillWhere(g, 'band', (x, y, z) => z >= -12 && z < -10 && y >= BAND_Y1 && y < BAND_Y1 + 2 && Math.abs(x) <= (y < BAND_Y1 + 1 ? 1.2 : 0.2));
  return g;
}

// the diamond, 9 wide x 12 tall, two layers deep (a big table facet in front of the body of the stone), on a small platinum foot
const W = 9, H = 12;
function diamond(kit) {
  const g = kit.grid(W, H, 2), { Ext, fill, get, set } = kit;
  fill(g, 'dia', Ext([[4.5, 1], [9, 5.5], [4.5, 12], [0, 5.5]], 0, 1));
  fill(g, 'dia', Ext([[4.5, 3], [7, 6], [4.5, 10.5], [2, 6]], 1, 2));
  for (let z = 0; z < 2; z++) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!get(g, x, y, z)) continue;
    const u = x + 0.5 - 4.5;
    let c;
    if (z === 1) c = u < 0 ? '#ffffff' : y < 6 ? '#9ad4f4' : '#d4f0ff';            // the table: white, then pale ice
    else if (u < 0) c = y > 7 ? '#ffffff' : '#d4f0ff';                              // the left facets catch the light
    else c = y < 4 ? '#2e62d9' : '#6fb3ff';                                         // the right facets go blue, deep at the point
    set(g, x, y, z, c);
  }
  fill(g, 'band', kit.Box(2, 0, 0, 7, 1, 2));                       // the setting: a platinum foot on the band
  return g;
}
const sparkle = (kit) => {
  const g = kit.grid(7, 7, 1), mid = 3, list = [[mid, mid, '#ffffff']];
  for (let i = 1; i <= 3; i++) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) list.push([mid + dx * i, mid + dy * i, i === 3 ? '#d4f0ff' : '#ffffff']);
  return kit.paint(g, list.map(([x, y, c]) => [x, y, 0, c]));
};

export default {
  id: 'diamond-circlet',
  ramps: { band: PLATINUM, bandLo: ['#dfe9f4', '#b4c6dc', '#8499b6', '#6a7e9c', '#1c2838'], sapph: SAPPHIRE, dia: DIAMOND },
  worn: { head: headGrid },
  attached: {
    anchor: 'crown',
    at: [0, 0, 0],
    // parts sit relative to the crown anchor (model y 44): the diamond's foot on the band (y 38) at the front of it (z 11)
    model: (kit) => ({
      parts: {
        stone: { grid: diamond(kit), pivot: [4.5, 5, 0], at: [0, -1, 11] },
        glint: { grid: sparkle(kit), pivot: [3.5, 3.5, 0.5], at: [-4, 3.5, 13.5] },
      },
    }),
  },
  // the glint twinkles on the stone: it swells and fades on its own beat (rest pose: full size)
  animate(parts, { time }) {
    const s = 0.2 + 0.8 * Math.max(0, Math.sin(time * 2.3)) ** 2;
    parts.glint.scale.setScalar(s);
  },
};
