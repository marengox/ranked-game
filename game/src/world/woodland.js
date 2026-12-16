import { hash } from '../env/meadow/paint.js';
import { PLAYER_RADIUS } from '../home/grid.js';

// Interpolate neighbouring seed values so both clearings and the pockets of
// light-leaved aspen continue unbroken across chunk seams.
function patch(x, z, seed) {
  const i = Math.floor(x), j = Math.floor(z), u = x - i, v = z - j;
  const a = hash(i, j, seed) * (1 - u) + hash(i + 1, j, seed) * u;
  const b = hash(i, j + 1, seed) * (1 - u) + hash(i + 1, j + 1, seed) * u;
  return a * (1 - v) + b * v;
}

// Heights in cells of Nitocris's grove and upland sculpts.
const sizes = {
  spire: 10, larch: 7.625, fork: 6.75, blue: 8.875, rime: 6.125,
  rowan: 4.875, aspen: 7.75, oak: 6.125, alder: 5.5, beech: 6.75,
};

function canopy(site, grove, roll) {
  const { temperature, moisture, soil } = site;
  if (temperature < 3.5) return 'rime';
  if (moisture > 0.71 && temperature > 7) return 'alder';
  if (temperature < 8 || soil === 'scree') return roll < 0.56 ? 'larch' : 'blue';
  if (grove < 0.33) return roll < 0.33 ? 'oak' : 'rowan';
  if (grove > 0.67) return roll < 0.13 ? 'beech' : 'aspen';
  if (roll < 0.08) return 'rowan';
  if (roll < 0.32) return moisture > 0.46 ? 'blue' : 'fork';
  return roll < 0.76 ? 'spire' : 'larch';
}

export function createWoodland({ seed, site, ground, clearing, canPlant }) {
  let key = 2166136261;
  for (const c of String(seed)) key = Math.imul(key ^ c.charCodeAt(0), 16777619);

  // One candidate per 4x4 plot. Stagger and jitter the rows. Shared
  // suitability gives groves soft edges rather than independent dice rolls.
  function grow(i, j) {
    const x = 4 * i + (j & 1) * 2 + Math.floor(hash(i, j, key) * 2) + 0.5;
    const z = 4 * j + Math.floor(hash(i, j, key + 1) * 2) + 1.5;
    if (clearing?.(x, z) || ground(x, z) !== 'grass') return;
    const land = site(x, z);
    if (land.depth <= 0.2 || land.temperature <= -3 || land.slope > 0.75) return;
    const cover = patch(x / 19, z / 21, key + 2);
    const shelter = 0.14 * Math.min(1, land.depth) + 0.34 * land.moisture - 0.16 * land.slope;
    if (hash(i, j, key + 3) > 2.1 * cover - 0.85 + shelter) return;
    const grove = patch(x / 13, z / 14, key + 4);
    const species = canopy(land, grove, hash(i, j, key + 5));
    const kind = species === 'blue' || species === 'fork' ? 'spruce'
      : species === 'spire' || species === 'larch' || species === 'rime' ? 'fir' : 'aspen';
    const size = hash(i, j, key + 6);
    return {
      x, y: land.y, z, kind, species, height: Math.max(5, sizes[species] * (0.86 + 0.32 * size)),
      radius: 0.19 + 0.06 * size, variation: hash(i, j, key + 7),
    };
  }

  // The ground layer has a shorter draw distance. Generate it lazily only
  // in visited chunks, keeping the unsown spaces between groups of tufts.
  function undergrowth(cx, cz) {
    const plants = [];
    for (let z = cz * 16 + 0.5; z < (cz + 1) * 16; z++) {
      for (let x = cx * 16 + 0.5; x < (cx + 1) * 16; x++) {
        const i = Math.floor(x), j = Math.floor(z);
        const pocket = patch(x / 4.5, z / 5, key + 9);
        if (pocket < 0.35 || hash(i, j, key + 10) > (pocket - 0.35) * 1.27) continue;
        if (ground(x, z) !== 'grass' || !clear(x, z) || (canPlant && !canPlant(x, z))) continue;
        const land = site(x, z);
        if (land.depth < 0.18 || land.temperature < 0) continue;
        const roll = hash(i, j, key + 11);
        let kind = 'bent';
        if (roll < 0.15 && land.depth > 0.4) {
          kind = land.soil === 'sand' || land.moisture < 0.45 || land.y < 1 && land.soil !== 'peat' && land.geology === 'slate' ? 'gorse' : 'berry';
        } else if (roll < 0.23 && land.temperature > 6 && land.green < 0.66) kind = 'daisy';
        else if (land.green < 0.38 && roll < 0.56) kind = 'oat';
        plants.push({ x, y: land.y, z, kind, variation: hash(i, j, key + 12) });
      }
    }
    return plants;
  }

  // A rolling 16x16 window of 16-cell chunks. Slots wrap, coordinates do
  // not. Chunk regeneration never depends on the direction of travel.
  const cache = new Array(256);
  function chunk(cx, cz) {
    const slot = (cx & 15) + (cz & 15) * 16, old = cache[slot];
    if (old && old.cx === cx && old.cz === cz) return old;
    const plots = [];
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
      plots.push(grow(4 * cx + i, 4 * cz + j));
    }
    return cache[slot] = { cx, cz, plots };
  }

  function inWindow(x0, z0, x1, z1, low) {
    const items = [];
    for (let cz = Math.floor(z0 / 16); cz * 16 < z1; cz++) {
      for (let cx = Math.floor(x0 / 16); cx * 16 < x1; cx++) {
        const tile = chunk(cx, cz);
        const plants = low ? tile.plants ??= undergrowth(cx, cz) : tile.plots;
        for (const t of plants) {
          if (t && t.x >= x0 && t.x < x1 && t.z >= z0 && t.z < z1) items.push(t);
        }
      }
    }
    return items;
  }

  function clear(x, z) {
    // Trunks are centred in their cell; even with the player's disc the
    // largest radius is 0.49. Only this plot can obstruct a step.
    const { plots } = chunk(Math.floor(x / 16), Math.floor(z / 16));
    const t = plots[(Math.floor(x / 4) & 3) + (Math.floor(z / 4) & 3) * 4];
    return !t || (x - t.x) ** 2 + (z - t.z) ** 2 >= (t.radius + PLAYER_RADIUS) ** 2;
  }

  return {
    treesIn: (x0, z0, x1, z1) => inWindow(x0, z0, x1, z1, false),
    plantsIn: (x0, z0, x1, z1) => inWindow(x0, z0, x1, z1, true),
    clear,
  };
}
