// World cells, +Z south. The seed and world coordinates are the only inputs:
// no chunk order, camera position, or active roster is part of the geography.
import { hash, smooth } from '../env/meadow/paint.js';

const mix = (a, b, t) => a + (b - a) * t;
const step = y => Math.round(4 * y) * 0.25;
const clamp = n => Math.min(1, Math.max(0, n));
const SEA = -0.5, BROOK = -0.25;

function noise(x, z, key) {
  const i = Math.floor(x), j = Math.floor(z);
  const u = smooth(0, 1, x - i), v = smooth(0, 1, z - j);
  const a = mix(hash(i, j, key), hash(i + 1, j, key), u);
  const b = mix(hash(i, j + 1, key), hash(i + 1, j + 1, key), u);
  return mix(a, b, v) * 2 - 1;
}

// Nitocris's Blue Pass. Interpolate the trail first, then grow the folded
// slopes away from it. A changing seed can never close the saddle.
const trail = [
  // north, east, height
  [18, 7, 0], [30, 4, 1], [43, -4, 3], [56, 5, 5.5], [68, 8, 8],
  [78, 4, 6.5], [91, 9, 4], [104, 18, 2],
];
function onTrail(north, axis) {
  for (let i = 1; i < trail.length; i++) {
    const a = trail[i - 1], b = trail[i];
    if (north <= b[0]) {
      // Allow a short rest on bends without stepping up more than 1/4 cell.
      const run = b[0] - a[0], rise = Math.abs(b[2] - a[2]);
      const rest = axis === 2 ? Math.max(0, run - 4 * rise) : 0;
      return mix(a[axis], b[axis], clamp((north - a[0] - rest / 2) / (run - rest)));
    }
  }
  return trail.at(-1)[axis];
}

function portRoad(z) {
  return -13.5 * smooth(15, 34, z);
}

// Long, fractured shoulders rather than radial mounds. The summit shifts
// sideways with depth, and the two faces have different grades.
function spur(x, z, width, depth, height, shear) {
  const u = Math.abs((x + shear * z) / width), v = Math.abs(z / depth);
  return height * Math.max(0, 1 - Math.max(u, v) * 0.74 - (u + v) * 0.26);
}

export function createLandscape(seed) {
  let key = 2166136261;
  for (const c of String(seed)) key = Math.imul(key ^ c.charCodeAt(0), 16777619);
  const bend = hash(1, 0, key) * 40, ripple = hash(2, 0, key) * 18;
  function bank(x) {
    return Math.round(11 + 1.4 * Math.sin((x + bend) / 6) + 0.6 * Math.sin((x + ripple) / 2)
      + 9 * smooth(26, 52, -x) - 7 * smooth(28, 48, x));
  }

  // The port road is four cells wide. The channel can turn beneath it,
  // so both rails must span the full distance between the dry landings.
  const banks = [-2, -1, 0, 1].map(bank);
  const near = Math.min(...banks), far = Math.max(...banks) + 3;
  const brookBridge = { x: 0, y: 0, z: (near + far) / 2, axis: 'z', width: 4, length: far - near };
  const brook = { y: BROOK, surface: 'water' };

  function clearing(x, z) {
    if (z < 0) return z >= -104 && Math.abs(x - onTrail(-z, 1)) < 3.7;
    return z <= 40 && (Math.abs(x - portRoad(z)) < 3.5 || (x > -21 && x < 9 && z >= 26));
  }

  // A low-frequency watershed decides where the shore and highlands can
  // form. Bending the ridge field makes branching ranges with lower passes.
  function backcountry(x, z, grain, hardness) {
    const u = x + 24 * noise(x / 62, z / 62, key + 1);
    const v = z + 19 * noise(x / 51, z / 51, key + 2);
    const land = noise(u / 178, v / 178, key + 3);
    const fold = 1 - Math.abs(noise(u / 58, v / 76, key + 4));
    const hills = noise(u / 32, v / 32, key + 5);
    const range = smooth(-0.15, 0.65, land);
    // Hard rock holds narrower, broken ridges. Blend strength before
    // classifying the material, so the geology never makes a vertical seam.
    const ridge = fold * mix(1, fold * fold, hardness);
    return 2.5 + 14 * land + 3.8 * hills + grain * (0.42 + 2.1 * range * hardness)
      + (12 + 11 * hardness) * range * ridge;
  }

  function highlands(x, n, grain, wild) {
    const d = Math.abs(x - onTrail(n, 1)), bed = onTrail(n, 2);
    const edge = smooth(0.65, 1, Math.hypot((x + 5 * grain) / 91, Math.max(0, n - 69) / 65));
    if (edge >= 1) return wild;
    const u = x + 2.5 * noise(x / 13, n / 13, key + 9);
    const v = n + 2 * noise(x / 9, n / 9, key + 10);
    const mass = Math.max(
      spur(u + 15, v - 37, 23, 21, 6, 0.52),
      spur(u + 24, v - 62, 22, 29, 19, -0.33),
      spur(u + 15, v - 66, 15, 22, 16, 0.18),
      spur(u - 22, v - 43, 19, 24, 7, -0.46),
      spur(u - 29, v - 69, 24, 39, 14, -0.36),
      spur(u + 47, v - 78, 30, 41, 17, 0.28),
      spur(u - 49, v - 48, 32, 33, 9, 0.4),
    );
    const base = smooth(17, 64, n) * 3.5;
    const wedge = smooth(-16, 0, u) * smooth(0, 16, v - 24) * (1 - smooth(42, 57, v));
    const ledge = Math.max(spur(u - 16, v - 38, 6, 8, 2.8, -0.55),
      spur(u - 23, v - 47, 7, 11, 4, 0.23), spur(u - 13, v - 30, 4, 6, 1.9, 0.41));
    const rock = Math.max(base, mass + base * 0.32) + grain * (0.55 + mass * 0.065)
      + (x > 0 ? Math.floor(ledge * 1.5) * 0.65 : -wedge);
    const local = mix(bed, rock, smooth(2, 14, d));
    return mix(local, wild, edge);
  }

  // Gullhaven's slate arms leave a clear entrance. Two short ledges and
  // a detached tooth break up the eastern side of the bay.
  function harbour(x, z, grain, wild) {
    const edge = smooth(0.59, 1, Math.hypot((x + 4 * grain) / 83, Math.max(0, z - 55) / 94));
    if (edge >= 1) return wild;
    const shore = 34 + 0.019 * (x + 4) ** 2 + 1.2 * grain - z;
    const beach = Math.min(0.63, 0.093 * shore - 0.36);
    const u = x + grain * 1.4;
    const west = spur(u + 30, z - 51, 14, 27, 8, 0.32);
    const east = Math.max(spur(u - 23, z - 49, 14, 28, 7, -0.15),
      spur(u - 17, z - 60, 9, 8, 4.7, 0.7));
    const toes = Math.max(spur(u - 13, z - 48, 6, 9, 3.4, -0.3),
      spur(u - 10, z - 56, 5, 7, 3.1, 0.5), spur(x - 6, z - 52, 2.8, 3, 2.5, -0.35));
    const arms = Math.max(east, west, Math.floor(toes * 1.4) * 0.72);
    const flank = Math.max(0, Math.abs(x) - 23) * (0.13 + 0.035 * grain);
    let coast = Math.max(beach, arms - 0.85) + flank;
    if (z < 40) coast *= smooth(1.5, 8, Math.abs(x + 0.5 - portRoad(z)));
    return mix(coast, wild, edge);
  }

  // The stream starts at a spring and feeds a western pool. Outside this
  // valley the terrain continues uninterrupted, even along the equator.
  function landform(x, z) {
    const grain = noise(x / 7, z / 7, key + 6) + 0.36 * noise(x / 3, z / 3, key + 7);
    const stratum = noise((x + 0.36 * z) / 113, z / 79, key + 11) + grain * 0.09;
    const wild = backcountry(x, z, grain, smooth(-0.65, 0.65, stratum));
    const arm = Math.hypot((Math.abs(x) - 23 + 5 * grain) / 23, (z - 52) / 24);
    const geology = arm < 1 ? 'slate' : stratum > 0.26 ? 'granite' : stratum < -0.24 ? 'sandstone' : 'slate';
    let elevation = wild;
    if (Math.abs(x) < 100 && Math.abs(z) < 150) {
      const lowland = (0.55 + grain * 0.62 + 0.32 * noise(x / 18, z / 13, key + 8))
        * smooth(12, 37, Math.abs(x));
      const valley = mix(lowland, wild, smooth(47, 86, Math.abs(x + grain * 4)));
      const flank = z < 0 ? highlands(x, -z, grain, wild) : harbour(x, z, grain, wild);
      elevation = mix(valley, flank, smooth(15, 29, Math.abs(z) + grain * 1.5));
    }
    let surface;
    if (Math.abs(x) < 57 && z >= -3 && z < 30) {
      const spring = Math.hypot((x - 48) / 6, (z - 5) / 4);
      const pool = Math.hypot((x + 50) / 7, (z - 21) / 5);
      const channel = Math.abs(z - bank(x) - 1);
      const margin = Math.min((Math.min(pool, spring) - 1) * 4,
        x >= -50 && x <= 48 ? channel - 1 : Infinity);
      if (margin <= 0) {
        const crossing = x >= -2 && x < 2;
        elevation = crossing ? 0 : BROOK;
        surface = crossing ? 'plank' : 'water';
      } else elevation *= smooth(0, 5, margin);
    }
    if (z < -17 && z > -100 && Math.abs(x - onTrail(-z, 1)) <= 2) {
      elevation = onTrail(-z, 2);
      surface = 'path';
    }
    if (z >= 36 && z < 40 && x >= -19 && x < -7) { elevation = 0; surface = 'cobble'; }
    if ((x >= -15 && x < -12 && z >= 40 && z < 51)
      || (x >= -17 && x < -10 && z >= 51 && z < 54)) { elevation = 0; surface = 'plank'; }
    if (!surface && ((x >= 7 && x < 9 && z < -2 && z >= -17)
      || (z >= 6 && z < 36 && Math.abs(x + 0.5 - portRoad(z)) <= 1.5))) {
      elevation = 0;
      surface = 'path';
    }
    const y = Math.max(SEA, step(elevation)) || 0;
    if (y === SEA) surface = 'water';
    if (!surface && arm < 0.86 && y > 0 && Math.abs(x) < 28 + 3 * grain
      && (y > 1.25 || Math.abs(x) < 17 || grain < -0.15)) surface = 'rock';
    if (!surface && z >= 28 && z <= 39 && Math.abs(x) < 20 && elevation < 0.18) surface = 'sand';
    return { y, surface, geology, grain };
  }

  // Cache relief before its interpretation. A site can read a neighbour
  // across a chunk edge without recursively generating its ecology.
  const cache = new Array(256);
  function raw(x, z) {
    const cx = Math.floor(x / 16), cz = Math.floor(z / 16);
    const slot = (cx & 15) + (cz & 15) * 16;
    let tile = cache[slot];
    if (!tile || tile.cx !== cx || tile.cz !== cz) {
      tile = cache[slot] = { cx, cz, cells: new Array(256) };
    }
    const index = (x & 15) + (z & 15) * 16;
    return tile.cells[index] ??= landform(x, z);
  }

  // Growing-season climate, not today's office weather. Temperature is
  // Celsius at a compressed altitude scale. Humidity and root moisture
  // are separate indices; exposed soil depth is measured in world cells.
  function column(x, z) {
    x = Math.floor(x); z = Math.floor(z);
    const cell = raw(x, z);
    if (cell.site) return cell.site;
    const { y, geology, grain } = cell;
    const w = raw(x - 1, z), e = raw(x + 1, z), n = raw(x, z - 1), s = raw(x, z + 1);
    const slope = Math.max(Math.abs(w.y - y), Math.abs(e.y - y), Math.abs(n.y - y), Math.abs(s.y - y));
    const hollow = clamp(0.5 + (n.y + s.y + w.y + e.y - y * 4) * 0.46) - 0.5;
    const sun = Math.max(-1, Math.min(1, (n.y - s.y) * 0.5));
    let water = 0;
    if (y <= 1.5) {
      const adjacent = w.surface === 'water' || e.surface === 'water' || n.surface === 'water' || s.surface === 'water';
      if (cell.surface === 'water' || adjacent) water = 1;
      else if (raw(x - 3, z).surface === 'water' || raw(x + 3, z).surface === 'water'
        || raw(x, z - 3).surface === 'water' || raw(x, z + 3).surface === 'water') water = 0.52;
    }
    const temperature = 15 + 7.5 * noise(x / 219, z / 196, key + 12) - 1.08 * Math.max(0, y) + sun * 1.8;
    const humidity = clamp(0.54 + 0.31 * noise(x / 141, z / 157, key + 13)
      + 0.14 * noise(x / 39, z / 44, key + 14) + 0.14 * water);
    const drainage = geology === 'sandstone' ? 0.13 : geology === 'slate' ? -0.05 : 0;
    const moisture = clamp(0.16 + 0.77 * humidity + 0.39 * water + 0.24 * hollow - drainage
      - 0.26 * slope - 0.011 * Math.max(0, temperature - 9));
    const depth = Math.max(0, 0.82 + 0.86 * moisture + 0.38 * grain + 0.46 * hollow
      - 1.36 * slope - 0.031 * Math.max(0, y) - (geology === 'granite' ? 0.18 : 0));
    const beach = y <= 0 && water > 0 && (y < 0 || Math.abs(x) > 57 || z > 28);
    let surface = cell.surface;
    if (!surface) {
      if (beach) surface = 'sand';
      else if (temperature < 0.5 + grain * 1.4 && slope < 1.5) surface = 'snow';
      else if (depth < 0.17 || (temperature < 2 && slope >= 0.5)) surface = 'rock';
      else surface = 'grass';
    }
    const soil = surface === 'rock' || surface === 'water' || depth === 0 ? 'bare'
      : surface === 'sand' ? 'sand' : depth < 0.37 ? 'scree'
      : moisture > 0.78 && slope <= 0.25 ? 'peat'
      : geology === 'sandstone' && moisture < 0.46 ? 'sand'
      : geology === 'slate' && moisture > 0.55 ? 'clay' : 'loam';
    const green = clamp(0.44 + (moisture - 0.5) * 0.91 + grain * 0.19
      + 0.26 * noise(x / 17, z / 20, key + 15) - 0.11 * sun);
    const site = { y, surface, geology, soil, depth: soil === 'bare' ? 0 : depth,
      temperature, humidity, moisture, slope, green };
    if (surface === 'plank' && z < 30) {
      site.below = brook;
      site.bridge = brookBridge;
    }
    return cell.site = site;
  }
  // Junctions on the two existing trade routes. Keep these with the
  // geography: the town may branch off them, never relocate them.
  const approaches = [];
  for (let z = 6; z <= 34; z += 3) approaches.push({ x: Math.round(portRoad(z)), z });
  for (let n = 4; n <= 42; n += 3) approaches.push({ x: n < 18 ? 8 : Math.round(onTrail(n, 1)), z: -n });
  return { key, column, bank, clearing, approaches, brookBridge };
}
