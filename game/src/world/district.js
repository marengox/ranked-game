// World cells (32 voxels), +Z south. The same graded sites feed the
// renderer, woodland, picking and the walking surface.
import { PLAYER_RADIUS } from '../home/grid.js';
import { hash } from '../env/meadow/paint.js';
import { createLandscape } from './landscape.js';
import { planSettlements } from './settlements.js';
import { createWoodland } from './woodland.js';
import { surveyVenues } from './venues.js';
import { discoverySites } from './discoveries.js';

function hitsCircle(x, z, radius) {
  return x * x + z * z < (radius + PLAYER_RADIUS) ** 2;
}

function hitsBox(x, z, left, right, back, front) {
  const dx = Math.max(0, left - x, x - right), dz = Math.max(0, back - z, z - front);
  return dx * dx + dz * dz < PLAYER_RADIUS ** 2;
}

// Wood facade details in house-local cells. Keep the centre of the porch open to the door.
function hitsPorch(x, z) {
  return hitsBox(Math.abs(x), z, 1.82, 2.3, 4.22, 5.47) // rails
    || hitsBox(Math.abs(x), z, 2.47, 4.03, 4, 4.82) // window boxes
    || hitsCircle(x + 3.75, z - 5.5, 0.41) || hitsCircle(x - 3.625, z - 5.5, 0.41);
}

// Only objects overlapping this 16-cell tile can stop a step. Frontages
// on either bank may now share the same X or Z coordinate.
function obstacles() {
  const tiles = new Map();
  const tile = n => Math.floor(n / 16);
  function add({ x, z }, size, hit) {
    for (let i = tile(x - size); i <= tile(x + size); i++) {
      for (let j = tile(z - size); j <= tile(z + size); j++) {
        const k = i + ',' + j;
        if (!tiles.has(k)) tiles.set(k, []);
        tiles.get(k).push(hit);
      }
    }
  }
  const clear = (x, z) => !tiles.get(tile(x) + ',' + tile(z))?.some(hit => hit(x, z));
  return { add, clear };
}

export function createDistrict({ seed = 'ranked', addresses = [], surveySize = 0 } = {}) {
  const spawn = { x: 0, z: 4, yaw: Math.PI }, fountain = { x: 0, z: 0, radius: 1.5 };
  const land = createLandscape(seed);
  const ordered = [...addresses].sort((a, b) => a.slot - b.slot);
  const plan = planSettlements(land, Math.max(surveySize, (ordered.at(-1)?.slot ?? -1) + 1));
  const { villages, lots, roads, bridges, reserved } = plan;
  const { venues, flair = [], courtyard, grade: site } = surveyVenues(plan);
  const homes = [], occupied = new Set();
  const height = (x, z) => site(x, z).y;
  const ground = (x, z) => site(x, z).surface;
  const objects = obstacles();
  objects.add(fountain, 2, (x, z) => hitsCircle(x, z, fountain.radius));
  // Ground-level footprints only: the pennant and sail can overhang the
  // deck. The two-cell centreline through the market and pier stays open.
  objects.add({ x: -13, z: 45 }, 9, (x, z) =>
    hitsBox(x, z, -16.5, -16.25, 52.375, 52.625)
    || hitsBox(x, z, -10.875, -10.125, 52.15625, 52.75)
    || hitsBox(x, z, -18.1875, -16.6875, 36.9375, 38.0625)
    || hitsBox(x, z, -10.4375, -7.5625, 36.6875, 38.3125));
  // The handrails sit outside the deck, not down its centre. Use the
  // same lip and run as the timber, including on east-west crossings.
  for (const b of bridges) {
    objects.add(b, Math.max(b.length, b.width) / 2 + 1, (x, z) => {
      const across = b.axis === 'x' ? z - b.z : x - b.x;
      const along = b.axis === 'x' ? x - b.x : z - b.z;
      return hitsBox(Math.abs(across), along, b.width / 2, b.width / 2 + 12 / 32, -b.length / 2, b.length / 2);
    });
  }
  // Lanes, grades, trees and establishments do not move on a plot choice.
  // Resolve the live occupancy of a parcel at collision time, not survey time.
  function syncHomes(addresses) {
    const byId = new Map(homes.map(h => [h.id, h]));
    const next = addresses.map(({ id, slot, stage = 0 }) => {
      const current = byId.get(id);
      if (current?.slot === slot && current.stage === stage) return current;
      return { id, slot, stage, ...lots[slot] };
    });
    if (next.length === homes.length && next.every((h, i) => h === homes[i])) return false;
    homes.splice(0, homes.length, ...next);
    occupied.clear();
    for (const h of homes) occupied.add(h.slot);
    return true;
  }
  syncHomes(ordered);
  for (const [slot, { center, front }] of lots.entries()) {
    objects.add(center, 7, (x, z) => {
      if (!occupied.has(slot)) return false;
      const dx = x - center.x, dz = z - center.z;
      const u = dx * front.z - dz * front.x, v = dx * front.x + dz * front.z;
      return hitsBox(u, v, -5.25, 5.25, -4.25, 4.25) || hitsPorch(u, v)
        || hitsBox(u, v, 5.45, 5.9, -2, 2); // side rail
    });
  }

  for (const { center, front, kind, enterable, footprint } of venues) {
    if (kind === 'harbour') {
      objects.add(center, 3, (x, z) => hitsBox(x, z, -11.875, -11.125, 53.125, 53.875));
      continue;
    }
    if (enterable && footprint) {
      const [w, d] = footprint;
      objects.add(center, Math.max(w, d) / 2 + 1, (x, z) => {
        const dx = x - center.x, dz = z - center.z;
        const u = dx * front.z - dz * front.x, v = dx * front.x + dz * front.z;
        if (kind === 'tavern') {
          // Leave the stone porch open to the recessed oak door (leafZ 1.75); block only the main hall, chimney and porch posts.
          return hitsBox(u, v, -4.5, 4.5, -3.25, 2.15)
            || hitsBox(u, v, 4.35, 5, -1.2, 0.45)
            || hitsBox(Math.abs(u), v, 1.19, 1.56, 3.44, 3.81);
        }
        if (kind === 'guild') {
          // Leave the pointed portal opening x in [-1.625, 1.625] clear up to the recessed doors (leafZ 3.4375).
          return hitsBox(u, v, -5.94, 5.94, -4.875, 3.45)
            || hitsBox(Math.abs(u), v, 1.625, 5.94, 3.45, 4.85);
        }
        if (kind === 'library') {
          // Leave the Map Room portico open between its two columns (x +-1.75, z 3.375..3.875) to the recessed doors.
          return hitsBox(u, v, -5, 5, -2.875, 2.5)
            || hitsBox(Math.abs(u), v, 1.5, 2.0, 3.375, 3.875);
        }
        return hitsBox(u, v, -w / 2, w / 2, -d / 2, d / 2);
      });
      continue;
    }
    if (kind === 'fair') {
      // 3x3 fair stall: counter + 4 corner posts, keeping customer strip z in [1.0, 1.5] clear.
      objects.add(center, 2.5, (x, z) => {
        const dx = x - center.x, dz = z - center.z;
        const u = dx * front.z - dz * front.x, v = dx * front.x + dz * front.z;
        return hitsBox(u, v, -0.875, 1.3125, -1.5, 1.0)
          || hitsBox(Math.abs(u), v, 1.15, 1.5, 1.15, 1.5)
          || hitsBox(Math.abs(u), v, 1.15, 1.5, -1.5, -1.15);
      });
      continue;
    }
    objects.add(center, 3, (x, z) => {
      const dx = x - center.x, dz = z - center.z;
      const u = dx * front.z - dz * front.x, v = dx * front.x + dz * front.z;
      return hitsBox(u, v, -2, 2, -2, 0) || hitsBox(Math.abs(u), v, 1.625, 2, 1.5, 1.875);
    });
  }
  for (const item of flair) {
    if (item.radius > 0) {
      objects.add(item, item.radius + PLAYER_RADIUS, (x, z) => hitsCircle(x - item.x, z - item.z, item.radius));
    }
  }

  const trees = [];
  function plant(x, z, kind, radius) {
    for (const u of [x - 1, x, x + 1]) for (const v of [z - 1, z, z + 1]) {
      if (reserved(u, v) || courtyard(u, v) || ground(u, v) !== 'grass' || !objects.clear(u, v)) return;
    }
    const tree = { x, z, y: height(x, z), kind, radius };
    trees.push(tree);
    objects.add(tree, radius + PLAYER_RADIUS, (u, v) => hitsCircle(u - x, v - z, radius));
  }
  for (const side of [-1, 1]) {
    plant(side * 8.5, -7.5, 'oak', 0.42);
    for (let i = 0; i < 4; i++) {
      const x = side * (9 + i * 10 + 4 * hash(side, i, land.key));
      plant(x, land.bank(Math.floor(x)) - 2.6, 'willow', 0.6);
    }
  }
  const woods = createWoodland({
    seed, site, ground,
    clearing: (x, z) => land.clearing(x, z) || reserved(x, z) || courtyard(x, z)
      || reserved(x + 1, z) || reserved(x - 1, z) || reserved(x, z + 1) || reserved(x, z - 1)
      || trees.some(t => (t.x - x) ** 2 + (t.z - z) ** 2 < 9),
    canPlant: clear,
  });
  function clear(x, z) {
    return Number.isFinite(x) && Number.isFinite(z) && objects.clear(x, z) && woods.clear(x, z);
  }

  const district = { seed, spawn, fountain, villages, roads, bridges, homes, lots, syncHomes, venues, flair, trees, woods, height, ground, site, clear };
  district.discoveries = discoverySites(district);
  for (const point of district.discoveries) {
    const radius = point.obstacle ?? 0.45;
    objects.add(point, radius + PLAYER_RADIUS, (x, z) => hitsCircle(x - point.x, z - point.z, radius));
  }
  return district;
}
