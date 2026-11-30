// The twelve hairstyles of src/game/appearance.js STYLES.hair, drawn on the head grid.
//   buildHair(style, shades) -> { hair: Grid3, hairTop: Grid3 }   (head-sized grids; both empty for 'bald')
//   hair     the low hair (y < HAT_LINE): sideburns, the back, the nape, side locks, the lower ponytail. Painted unless an item hides all hair.
//   hairTop  the crown (y >= HAT_LINE) plus EVERY spike voxel wherever it sits. Disjoint from hair; together they are the style.
//            A cap with hides 'top' leaves hair and never lets a spike or a bun poke through.
// Every style is: a hair mass (a rounded box round the skull, minus the skull: a clean 1-3 voxel shell) cut by a blocky
// HAIRLINE (the lowest y the hair reaches at (x, z); teeth are whole voxels, 3 wide), minus the ears when they show,
// plus optional added volumes (a ponytail, a bun, a crest), spikes (stacked square pillars tapering to one voxel) and
// paint (darker bands and part lines: a flat colour, never speckle). Every voxel connects to the skull.
// Long, ponytail and wavy hair hang BEHIND the head down to the bottom of the head grid (y = 23: the shoulder line), so
// they are part of the head bone (they turn with it) and never fight a tunic, a cape (anchored at y ~ 23, z -4) or a hood.
//
// Each style has its OWN silhouette (front, side and back), which is what tells them apart at game distance:
//   spiky      a ring of spikes round the crown, one tall (Ben)
//   mop        a low crown over a skirt that flares out to the grid edge, a heavy ragged fringe down to the lids (Cleo)
//   bowl       a tall smooth dome over a flat rim one voxel proud, cut dead straight all round, a straight fringe (Ada)
//   buzz       one dark voxel on the skull, a high front line and high sides: a lot of bare skin below the cap
//   side-part  tight sides, a high swept wave on his left over a dark part line, the wave pushed forward
//   long       sleek: two thin curtains hugging the head and a straight back curtain to the shoulder line, in vertical strands
//   ponytail   swept back with a high hairline, two thin locks framing the face, the nape bare, a thick tail from a tie
//   curly      an irregular cloud: a core with a ring of fat rounded-cube lumps, a high fringe
//   bun        a sleek scalp and a big round bun high on the crown, with a tie band at its base
//   mohawk     a tall five-wide crest narrowing to three, the shaved sides a thin dark stubble
//   wavy       a bell: the sides and back swing in and out (a 6-voxel zigzag outline), flaring to a scalloped hem
import { merge, get, set } from '../../engine.js';
import { sdBox, sdEll, grow, union } from '../space.js';
import { skull, ears, FACE } from '../anatomy.js';
import { f, az, spikeShape, keepConnected, copy, DEG } from './surface.js';

export const HAT_LINE = FACE.hatLine;
const teeth = (x, w = 3) => (Math.floor((x + 30) / w) & 1);
const clamp01 = (v) => Math.max(0, Math.min(1, v));

// The hair mass before the hairline: the skull grown by 2 as a chamfered box (skull x -9.5..9.5, y 26..44, z -8..9).
export const HAIR_BOX = sdBox(0, 35.5, 0.5, 11.5, 10.5, 10.5, 4.5);
const SNUG_BOX = grow(skull, 1);                                   // a buzz cut: 1 voxel
const BUZZ_LINE = (x, z) => { const A = Math.abs(az(x, z)); return A < 60 ? 40 + (Math.abs(x) < 4 ? 3 : 0) : A < 100 ? 38 : 36; };

// ---- mop: three voxels of volume, and a hem that flares one voxel at the sides (the flicked ends)
const MOP_BOX = union(sdBox(0, 36.5, 0.5, 10.9, 9.5, 11, 6), sdBox(0, 32, 0.5, 13.5, 6, 12.2, 3));   // a low crown over a skirt that flares
// ---- bowl: a smooth dome and a rim round the lower edge
// a high round dome (3 voxels thick on top) over a rim: a flat flange one voxel proud of the dome, cut dead straight all round
const BOWL_BOX = union(sdBox(0, 37.5, 0.5, 12.2, 10.5, 11.2, 5.5), sdBox(0, 35, 0.5, 12.8, 2.2, 11.8, 0.8));
// ---- side part: tight on the sides, and a swept wave on his left (+x) that rises and juts forward
const sweep = union(sdBox(6.5, 42, 2.5, 6.5, 6, 10.5, 3.5), sdBox(3, 44, 6, 5, 4.5, 6, 2.5));
const SIDE_BOX = union(sdBox(0, 35.5, 0.5, 10.8, 9.8, 10.2, 4.5), sweep);
// ---- long: the back curtain and the two side curtains (x +-12.5 at most, from y 26 up: clear of the shoulders)
const backCurtain = union(sdBox(0, 32.5, -8.5, 11, 4, 2.7, 1), sdBox(0, 26.5, -8.5, 11, 4, 2.7, 0.5)); // y 22.5..36.5, z -11.2..-5.8
const sideCurtain = (s) => sdBox(s * 10.5, 31.5, -2, 1.5, 5.5, 6.5, 0.4);                           // x 8.6..13, y 26..37, z -8.5..4.5
const LONG_BOX = union(sdBox(0, 35.5, 0.5, 11, 10, 10.3, 4.5), backCurtain, sideCurtain(-1), sideCurtain(1));
// ---- ponytail: sleek (about two voxels) and a tail behind the head, [y0, y1, half width, z0, z1] from the tip up to the gather
const PONY_BOX = sdBox(0, 35.5, 0.5, 11, 10, 10.3, 4.5);
const tailParts = [[23, 26, 1.5, -11, -8], [26, 30, 2.5, -12, -8], [30, 37, 3.5, -12, -8], [37, 41, 3, -12, -8]];
const tail = (x, y, z) => tailParts.some(([y0, y1, hx, z0, z1]) => y >= y0 && y < y1 && Math.abs(x) <= hx && z > z0 && z < z1);
// two thin locks escape the tie and frame the face, in front of the ears down to the jaw (the front read of a ponytail)
const lock = (x, y, z) => Math.abs(x) >= 9 && Math.abs(x) < 13.4 - (y > 36 ? 1.4 : 0) && z > 1 && z < 8 && y >= 26 && y < 43;
const ponyAdd = (x, y, z) => tail(x, y, z) || lock(x, y, z);
const TIE = [36, 39];                                              // the tie's rows
// ---- bun: a big sphere on the crown, a little back; its base is tied
const BUN = { x: 0, y: 47, z: -2, r: 5 };
const bun = (x, y, z) => Math.hypot(x - BUN.x, y - BUN.y, z - BUN.z) <= BUN.r;
const BUN_BOX = sdBox(0, 35.5, 0.5, 10.8, 9.8, 10.2, 4.5);
// ---- mohawk: a crest from the brow to the nape, in steps [z0, z1, top y]: 5 wide below y 47, 3 wide above
const crestSteps = [[7, 11, 46], [4, 7, 48], [1, 4, 50], [-2, 1, 51], [-5, -2, 51], [-8, -5, 50], [-11, -8, 47]];
const crest = (x, y, z) => y >= 40 && crestSteps.some(([z0, z1, top]) => z >= z0 && z < z1 && y < top && Math.abs(x) <= (y < 47 ? 2 : 1));
const crestBox = (x, y, z) => Math.max(HAIR_BOX(x, y, z), Math.abs(x) - 2.5);
// ---- curly: an irregular CLOUD: a modest core with a ring of fat round lumps (radius 4-5.5, each sticking out of the core) round
// the crown, the sides and the back. Lumps are big spheres, not single-voxel noise: that keeps the outline bumpy at game distance
// without speckle or bullseyes. [x, y, z, r]
const sph = (cx, cy, cz, r) => sdBox(cx, cy, cz, r, r, r, r * 0.55);                              // a fat rounded cube: flat faces, soft corners
const LUMPS = [[0, 46, 0, 6.2], [-6.5, 44.5, 1, 5], [6.5, 44, -1, 5.2], [-4, 43, -7, 5], [5, 43.5, -7.4, 4.8],
  [-10, 41, 1, 3.3], [10, 40.5, -2, 3.3], [-10, 34.2, -3.5, 3.3], [10, 34, 1, 3.3], [-9.6, 28.6, -4, 3], [9.6, 28.2, -3, 3],
  [-6, 38.5, -9.8, 4.6], [6.5, 37, -9.6, 4.8], [-3, 33, -10.2, 4.4], [4, 31.5, -10, 4]];
const CURLY_BOX = union(sdBox(0, 37, 0.5, 10.9, 9.6, 10.2, 5), ...LUMPS.map((l) => sph(...l)));
// ---- wavy: the low hair is a bell: a triangle wave (period 8 rows, 4 voxels wide: clean diagonals, no single-voxel noise) swings the
// curtains in and out, they flare toward the hem and the ends flick outward. Shorter than long hair (the back reaches y 25, the sides
// y 28), much wider, over a round dome. The strand colour bands follow the same wave.
const tri = (y) => { const u = (((Math.floor(y) + 100) % 8) / 4); return u < 1 ? u : 2 - u; };       // 0..1, period 8
const edge = (y) => 10.6 + 2.9 * tri(y);                                                          // the outer edge: x 10.4..13.5 (the grid's edge)
const flare = (y) => Math.max(0, 31 - y) * 0.3;
const wavyCurtains = (x, y, z) => Math.max(Math.abs(x) - Math.min(13.5, edge(y) + flare(y)), Math.abs(y - 31.5) - 6.5, Math.max(-z - (8.6 + 2.8 * tri(y + 4)), z - 6.3), 8 - Math.abs(x));   // the back swings in and out too
const wavyBox = union(sdBox(0, 37, 0.5, 10.7, 10.7, 10.8, 6), wavyCurtains);
// strands: clean 14-degree vertical bands of the mid shade on the low hair (long hair)
const strands = ['mid', (x, y, z) => y < 35 && (Math.floor((az(x, z) + 180) / 14) & 1) === 0];

// Style table. ears: whether the ears show (hair is cut round them); box: the hair mass; hairline(x, z, a): lowest y at (x, z)
// where a is the azimuth round the head in degrees (0 = straight ahead, +-180 = behind); spikes: [azimuth, elevation, length,
// half width]; add: volume added to the mass (must touch it); top: voxels that always belong to hairTop; paint: [[colour key,
// test]], recolouring voxels of the hair (colour keys: base, dark, mid, hi, edge = whichever of dark and hi contrasts with the hair);
// under: a thin stubble shell painted first, { hairline, key } (the mass and the added volumes paint over it).
const STYLES = {
  // Ben: short spiky hair, a jagged fringe, sideburns to the ears, a ring of spikes round the crown and one tall one
  spiky: {
    ears: true,
    hairline: (x, z, a) => { const A = Math.abs(a); return A < 55 ? 38 + teeth(x) : A < 100 ? 34 : A < 140 ? 32 : 30; },
    spikes: [[-26, 60, 10, 1.8], [24, 62, 11, 1.8], [0, 84, 12, 1.9], [-62, 52, 10, 1.8], [62, 50, 10, 1.8], [-105, 38, 8, 1.7], [105, 40, 8, 1.7], [-135, 48, 9, 1.8], [135, 46, 9, 1.8], [180, 62, 9, 1.8]],
  },
  // Cleo: a mop, chin-length at the sides and back with flicked ends, a long fringe swept to his left, a quiff
  mop: {
    ears: false, box: MOP_BOX,
    hairline: (x, z, a) => {
      const A = Math.abs(a);
      if (A < 55) return 36 + 2 * teeth(x, 3) + (x < -5 ? 1 : 0);          // a heavy ragged fringe down to the lids (the eyes stay clear), longer toward his left (+x)
      return A < 100 ? 29 + 2 * teeth(z) : 27 + 3 * teeth(x);                  // sides to the jaw, back: ragged hems
    },
    spikes: [[22, 70, 4, 1.7], [-8, 80, 4, 1.5], [-38, 68, 3, 1.5]],
    paint: [['mid', (x, y, z) => y < 39 && (Math.floor((az(x, z) + 180) / 18) & 1) === 0]],   // wide vertical locks below the crown
  },
  // Ada: a bowl cut: a smooth dome, a straight fringe, one flat edge all round (the rim), ears showing, one small cowlick
  bowl: {
    ears: true, box: BOWL_BOX,
    hairline: (x, z, a) => (Math.abs(a) < 62 ? 37 : 33),
    spikes: [[30, 76, 4, 1.5]],
  },
  // a buzz cut: one voxel on the skull, a high front line, short temples, the sides and nape faded darker
  buzz: {
    ears: true, box: SNUG_BOX,
    hairline: (x, z, a) => BUZZ_LINE(x, z),
    paint: [['mid', () => true], ['base', (x, y, z) => y >= 44 && Math.abs(az(x, z)) < 150]],   // a shadow of hair: dark all over, the crown a shade lighter
  },
  // a side part: tight on the sides, a dark part line, a high swept wave on his left jutting over the brow
  'side-part': {
    ears: true, box: SIDE_BOX,
    hairline: (x, z, a) => { const A = Math.abs(a); return A < 55 ? (x > 6 ? 35 : x > 3 ? 37 : x > -3 ? 39 : 41) : A < 105 ? 36 : 33; },
    paint: [['mid', (x, y, z) => x > -3 && y >= 41 && ((Math.floor(x + 30 + y + z * 0.5) % 4) === 0)],   // the sweep's strands
      ['dark', (x, y, z) => x === -3 && z > -3 && y > 42]],                                                 // the part
  },
  // long: shoulder-length: curtains past the ears down to the shoulder line, a long back curtain, a centre-parted fringe
  long: {
    ears: false, box: LONG_BOX,
    hairline: (x, z, a) => { const A = Math.abs(a); return A < 55 ? (Math.abs(x) < 2 ? 41 : 38) : A < 105 ? 26 : 23 + 2 * teeth(x, 4); },
    paint: [strands, ['dark', (x, y, z) => Math.abs(x) <= 0 && z > 0 && y > 40]],
  },
  // ponytail: swept back and tight, ears showing, the nape bare, a thick tail from a tie at the back of the crown
  ponytail: {
    ears: true, box: PONY_BOX, add: ponyAdd,
    hairline: (x, z, a) => { const A = Math.abs(a); return A < 70 ? 42 + (Math.abs(x) < 3 ? 1 : 0) : 39; },
    paint: [['mid', (x, y, z) => (z < -9 && y < 36 && x === 0) || (Math.abs(x) > 11 && y < 36)],
      ['edge', (x, y, z) => z < -8 && y >= TIE[0] && y < TIE[1] && Math.abs(x) <= 3.6]],
  },
  // curly: a big round puff of curls, a low fringe
  curly: {
    ears: false, box: CURLY_BOX,
    hairline: (x, z, a) => { const A = Math.abs(a); return A < 55 ? 39 : A < 105 ? 31 : 30; },
    paint: [['mid', (x, y, z) => y < 36 && y > 31 && z < 0]],   // the lower back in the shade
  },
  // bun: a sleek scalp and a big round bun high on the crown, a tie band at its base
  bun: {
    ears: true, box: BUN_BOX, add: bun, top: bun,
    hairline: (x, z, a) => { const A = Math.abs(a); return A < 55 ? 40 : A < 105 ? 37 : 34; },
    paint: [['edge', (x, y, z) => y >= 44 && y < 46 && Math.hypot(x - BUN.x, z - BUN.z) > 3.3 && Math.hypot(x - BUN.x, z - BUN.z) <= 5.2]],
  },
  // mohawk: shaved sides (a thin dark stubble), a tall crest from the brow to the nape
  mohawk: {
    ears: true, box: crestBox, add: crest, top: crest,
    hairline: (x, z, a) => { const A = Math.abs(a); return A < 30 ? 40 : A < 150 ? 38 : 31; },
    under: { hairline: (x, z, a) => (Math.abs(a) < 60 ? 38 : 34), key: 'mid' },
  },
  // wavy: waves to the shoulders at the sides and the back, a centre-parted fringe, rippling bands
  wavy: {
    ears: false, box: wavyBox,
    hairline: (x, z, a) => { const A = Math.abs(a); return A < 55 ? (Math.abs(x) < 3 ? 40 : 38) : A < 105 ? 28 : 25 + 2 * teeth(x, 4); },
    paint: [['mid', (x, y, z) => y < 36 && (Math.floor((az(x, z) + 180) / 30) & 1) === 0]],
  },
  bald: null,
};
export const HAIR_IDS = Object.freeze(Object.keys(STYLES));

export function buildHair(style, shades) {
  const st = STYLES[style];
  if (st === undefined) throw new Error('buildHair: unknown hairstyle ' + style);
  const hf = f(), g = hf.grid(), spikesG = hf.grid(), topG = hf.grid();
  if (st === null) return { hair: g, hairTop: topG };
  const mat = shades.mat, box = st.box ?? HAIR_BOX;
  const shade = (key) => (key === 'dark' ? shades.dark : key === 'hi' ? shades.hi : key === 'mid' ? shades.mid : key === 'edge' ? shades.edge : mat);
  const noEars = grow(ears, 0.7), okEars = (x, y, z) => (st.ears ? noEars(x, y, z) > 0 : true);
  if (st.under) hf.fillWhere(g, shade(st.under.key), (x, y, z) => skull(x, y, z) > 0 && SNUG_BOX(x, y, z) <= 0 && y >= st.under.hairline(x, z, az(x, z)) && okEars(x, y, z));
  hf.fillWhere(g, mat, (x, y, z) => skull(x, y, z) > 0 && box(x, y, z) <= 0 && y >= st.hairline(x, z, az(x, z)) && okEars(x, y, z));
  if (st.add) hf.fillWhere(g, mat, (x, y, z) => skull(x, y, z) > 0 && st.add(x, y, z) && okEars(x, y, z));
  for (const sp of st.spikes ?? []) {
    const s = spikeShape(sp);
    hf.fillWhere(spikesG, mat, (x, y, z) => s(x, y, z) && skull(x, y, z) > 0 && okEars(x, y, z));
  }
  merge(g, spikesG);
  keepConnected(g);
  for (const [key, test] of st.paint ?? []) {
    const m = shade(key);
    for (let z = 0; z < g.d; z++) for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
      if (!get(g, x, y, z)) continue;
      const [mx, my, mz] = hf.toModel(x + 0.5, y + 0.5, z + 0.5);
      if (test(mx, my, mz)) set(g, x, y, z, m);
    }
  }
  // split: hairTop = the crown (y >= HAT_LINE), every spike voxel and everything the style marks as top
  const hair = copy(g), hairTop = copy(g);
  for (let z = 0; z < g.d; z++) for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
    const i = (z * g.h + y) * g.w + x;
    if (!g.v[i]) continue;
    const [mx, my, mz] = hf.toModel(x + 0.5, y + 0.5, z + 0.5);
    const top = my >= HAT_LINE || !!spikesG.v[i] || !!st.top?.(mx, my, mz);
    if (top) hair.v[i] = 0; else hairTop.v[i] = 0;
  }
  return { hair, hairTop };
}
