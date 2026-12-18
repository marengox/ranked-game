// A Home grows by appending one choice per promotion, never by trusting a rank or size
// in the save. The space ids are the construction history; no second progression state.
import { ITEMS } from './catalog.js';
import { furnitureById } from './furniture.js';
import { trophyById } from './trophies.js';
import { normalizeStair, cellsOfStair, landingCells } from './stairs.js';

function room(id, name, level, origin, size, floor, walls, kind = 'room') {
  return { id, kind, name, level, origin, size, style: { floor, walls }, openings: [] };
}
export function starterRoom() {
  const main = room('main', 'Home', 0, [0, 0], [10, 8], 'oak-planks', 'plaster');
  main.openings.push({ wall: 's', at: 4, width: 2, kind: 'door', to: null });
  return main;
}

const plan = (description, ...rooms) => ({ id: rooms[0].id, name: rooms[0].name, description, rooms });
const stages = [
  ['Iron',
    plan('A cosy west room for a bed and books.', room('study', 'Oak study', 0, [-6, 0], [6, 8], 'oak-planks', 'wood-panel')),
    plan('A wide west room for a long workbench.', room('workshop', 'Brick workshop', 0, [-9, 0], [9, 8], 'stone-tiles', 'brick'))],
  ['Bronze',
    plan('An open garden behind the west room.', room('orchard', 'Orchard garden', 0, [-8, -9], [8, 9], 'straw', 'logs', 'garden')),
    plan('A paved outdoor court for gatherings.', room('court', 'Stone courtyard', 0, [-12, -6], [12, 6], 'stone-tiles', 'stone', 'yard'))],
  ['Silver',
    plan('Stairs to a quiet suite over the house.', room('suite', 'Velvet suite', 1, [0, 0], [10, 8], 'plum-carpet', 'striped-paper')),
    plan('Stairs to a bright loft with parquet.', room('loft', 'Birch loft', 1, [1, 0], [9, 7], 'birch-parquet', 'logs'))],
  ['Gold',
    plan('A long east wing for feasts and visitors.', room('banquet', 'Banquet wing', 0, [10, 0], [14, 8], 'oak-planks', 'brick')),
    plan('A square east wing for trophies and stands.', room('vault', 'Trophy vault', 0, [10, 0], [10, 10], 'checker-marble', 'stone'))],
  ['Platinum',
    plan('An upstairs library over the east wing.', room('library', 'Grand library', 1, [10, 0], [10, 8], 'plum-carpet', 'wood-panel')),
    plan('An airy east gallery for collections.', room('gallery', 'Sky gallery', 1, [10, 0], [12, 6], 'birch-parquet', 'plaster'))],
  ['Diamond',
    plan('Climb to a marble hall above the loft.', room('hall', 'Marble hall', 2, [0, 0], [10, 8], 'checker-marble', 'stone')),
    plan('Climb to a tall keep with a deep floor.', room('keep', 'High keep', 2, [0, -2], [10, 10], 'stone-tiles', 'brick'))],
  ['Challenger',
    plan('Crown the castle with a tower and twin ballrooms.',
      room('crown', 'Crown tower', 3, [0, 0], [10, 8], 'plum-carpet', 'stone'),
      room('west-ballroom', 'West ballroom', 2, [-9, 0], [9, 8], 'checker-marble', 'plaster'),
      room('east-ballroom', 'East ballroom', 2, [10, 0], [9, 8], 'checker-marble', 'plaster')),
    plan('Raise a lookout above a pair of long ramparts.',
      room('watch', 'Watchtower', 3, [1, 0], [8, 8], 'stone-tiles', 'brick'),
      room('west-rampart', 'West rampart', 2, [-12, 0], [12, 6], 'stone-tiles', 'stone'),
      room('east-rampart', 'East rampart', 2, [10, 0], [12, 6], 'stone-tiles', 'stone'))],
];
const plans = stages.flatMap(([rank, ...choices], i) => choices.map((c) => ({ ...c, rank, stage: i + 1 })));
const byId = new Map(plans.map((p) => [p.id, p]));
const promotions = ITEMS.filter((i) => i.source.kind === 'rank');

function unlockedStage(owned) {
  let best = 0;
  for (const { id, source } of promotions) {
    if (owned?.has(id)) best = Math.max(best, stages.findIndex(([rank]) => rank === source.rank) + 1);
  }
  return best;
}

// A shared wall has two local offsets but only one world interval.
function connect(a, b, wall, at) {
  const axis = wall === 'n' ? 0 : 1;
  const other = { w: 'e', e: 'w', n: 's' }[wall];
  a.openings.push({ wall, at: at - a.origin[axis], width: 2, kind: 'door', to: b.id });
  b.openings.push({ wall: other, at: at - b.origin[axis], width: 2, kind: 'door', to: a.id });
}

const WEST_ENTRY = 5, EAST_ENTRY = 2;
function append(spaces, choice) {
  // Only openings change during construction. The returned draft is deep-cloned.
  spaces.push(...choice.rooms.map((s) => ({ ...s, openings: [] })));
  switch (choice.stage) {
    case 1: connect(spaces[0], spaces[1], 'w', WEST_ENTRY); break;
    case 2: connect(spaces[1], spaces[2], 'n', -4); break;
    case 4: connect(spaces[0], spaces[4], 'e', EAST_ENTRY); break;
    case 5: connect(spaces[3], spaces[5], 'e', 3); break;
    case 7:
      connect(spaces[6], spaces[8], 'w', 2);
      connect(spaces[6], spaces[9], 'e', 2);
      break;
  }
}

// The first room of each addition is at its stage index. Challenger adds two
// more rooms. Exterior reads can project just the ordered space ids.
function planStage(spaces, idsOnly = false) {
  if (spaces?.[0]?.id !== 'main') return -1;
  const n = Math.min(spaces.length - 1, stages.length);
  for (let i = 1; i <= n; i++) {
    const p = byId.get(spaces[i]?.id);
    if (p?.stage !== i || !p.rooms.every((s, j) => spaces[i + j]?.id === s.id)) return -1;
  }
  if (n && spaces.length !== n + byId.get(spaces[n].id).rooms.length) return -1;
  if (!idsOnly) {
    // A custom legacy Home could use a plan id by coincidence.
    const expected = [starterRoom()];
    for (let i = 1; i <= n; i++) append(expected, byId.get(spaces[i].id));
    if (structure(spaces) !== structure(expected)) return -1;
  }
  return n;
}

export function estateStage(home) {
  const spaces = home?.spaces;
  if (!spaces || spaces.length < 2) return 0;
  return Math.max(0, planStage(spaces, !spaces[0]?.size));
}

const flights = [[0, 3, 2.5, 4.5], [3, 6, 7.5, 2.5], [6, 7, 3.5, 3.5]];
export function stairsOf(home) {
  if (Array.isArray(home?.stairs) && home.stairs.length) {
    return home.stairs.filter((s) => s?.from && s?.to).map((s) => normalizeStair(s));
  }
  return stairPairs(home, estateStage(home));
}

function stairPairs(home, built) {
  const endpoint = (s, x, z) => ({ space: s.id, level: s.level, x, z });
  return flights.filter(([, upper]) => upper <= built).map(([lower, upper, x, z]) => normalizeStair({
    from: endpoint(home.spaces[lower], x, z), to: endpoint(home.spaces[upper], x, z),
  }));
}

export function estatePlans(home, owned) {
  const built = estateStage(home), unlocked = unlockedStage(owned);
  return plans.map(({ id, name, description, rank, stage, rooms }) => ({
    id, name, description, rank, stage, level: rooms[0].level,
    area: rooms.reduce((sum, s) => sum + s.size[0] * s.size[1], 0),
    rooms: rooms.map(({ id, name, style }) => ({ id, name, style: { ...style } })),
    built: stage <= built && home.spaces[stage].id === id,
    unlocked: stage <= unlocked, available: stage <= unlocked && stage === built + 1,
  }));
}

// Only names and finishes are user-editable. Compare selected fields in a
// stable order (JSONB can reorder keys), including BOTH sides of every door.
function structure(spaces) {
  return JSON.stringify(spaces.map((s) => [s.id, s.kind, s.level, s.origin, s.size,
    (s.openings ?? []).map((o) => [o.wall, o.at, o.width, o.kind, o.to ?? null])]));
}

export function estateError(home, owned, previous) {
  const built = planStage(home.spaces);
  if (built < 0) {
    // Old v1 saves could have arbitrary shapes. Only the exact structure
    // already persisted for this owner can be redecorated without a plan.
    if (previous && structure(previous.spaces) === structure(home.spaces)) return null;
    return 'Use a building plan to add rooms or change doorways.';
  }
  const unlocked = unlockedStage(owned);
  if (built > unlocked) return `Reach ${stages[built - 1][0]} to build this plan.`;
  const saved = estateStage(previous);
  for (let i = 1; i <= saved; i++) {
    if (previous.spaces[i].id !== home.spaces[i]?.id) return 'Keep your saved rooms and add to them instead.';
  }
  return null;
}

export function buildEstate(home, planId, owned) {
  const choice = byId.get(planId), built = planStage(home.spaces);
  if (built < 0) return { ok: false, error: 'This custom layout cannot be extended. You can still decorate it.' };
  if (!choice || choice.stage !== built + 1) return { ok: false, error: 'Choose the next building plan.' };
  if (choice.stage > unlockedStage(owned)) return { ok: false, error: `Reach ${choice.rank} to build this plan.` };
  const spaces = home.spaces.map((s) => ({ ...s, openings: [...(s.openings ?? [])] }));
  append(spaces, choice);
  const next = { ...home, spaces };
  const error = passageError(next);
  return error ? { ok: false, error: error.message } : { ok: true, home: structuredClone(next) };
}

// New trophies prefer the usual edges, but leave future doorways until last.
// The caller still excludes occupied cells, existing doors and blocked paths.
export function trophyEdge(room) {
  const [w, d] = room.size, edge = [], last = [];
  const side = (x, z, entry) => {
    const future = room.id === 'main' && z >= entry && z < entry + 2;
    (future ? last : edge).push([x, z]);
  };
  for (let x = 0; x < w; x++) edge.push([x, 0]);
  for (let z = 1; z < d; z++) side(w - 1, z, EAST_ENTRY);
  for (let z = 1; z < d; z++) side(0, z, WEST_ENTRY);
  for (let x = 1; x < w - 1; x++) edge.push([x, d - 1]);
  return edge.concat(last);
}

// Shared with v1 object validation. A construction preview must see exactly
// the same rotated footprints and walkable rugs as the stored Home.
export function footprintOf(obj) {
  if (obj.kind === 'stand' || obj.kind === 'trophy') return [1, 1];
  const fp = furnitureById(obj.ref)?.footprint ?? [1, 1];
  return obj.rot % 2 ? [fp[1], fp[0]] : fp;
}
export const mountOf = (obj) => (obj.kind === 'furniture' ? furnitureById(obj.ref)?.mount ?? 'floor' : 'floor');

// All plans are trees of rectangular rooms. A clear path inside each room
// between its exits suffices; crossing a door or flight is then guaranteed.
// Stair footprints are solid; each flight end exposes its rotated walkable landing.
export function passageError(home) {
  if (home.spaces.length < 2) return null;
  const flights = stairsOf(home);
  const built = estateStage(home);
  if (!built && !flights.length) return null;
  const stairEnds = flights.flatMap((f) => [
    { endpoint: f.from, landing: f.landingFrom, spec: f },
    { endpoint: f.to, landing: f.landingTo, spec: f },
  ]);
  for (const s of home.spaces) {
    const [w, d] = s.size;
    const [ox, oz] = s.origin;
    const exits = new Map(), blocked = new Set();
    for (const op of s.openings ?? []) {
      for (let i = op.at; i < op.at + op.width; i++) {
        const cell = op.wall === 'n' ? i : op.wall === 's' ? (d - 1) * w + i : i * w + (op.wall === 'w' ? 0 : w - 1);
        exits.set(cell, 'doorway');
      }
    }
    for (const { endpoint, landing, spec } of stairEnds) {
      if (endpoint.space !== s.id) continue;
      for (const [cx, cz] of cellsOfStair(endpoint, spec)) {
        const lx = cx - ox, lz = cz - oz;
        if (lx < 0 || lx >= w || lz < 0 || lz >= d) {
          return { code: 'blocked_access', path: 'stairs', message: `Stairs in ${s.name} extend outside the room.` };
        }
        blocked.add(lx + lz * w);
      }
      for (const [cx, cz] of landingCells(landing)) {
        const lx = cx - ox, lz = cz - oz;
        if (lx < 0 || lx >= w || lz < 0 || lz >= d) {
          return { code: 'blocked_access', path: 'stairs', message: `Stair landing in ${s.name} extends outside the room.` };
        }
        exits.set(lx + lz * w, 'stairs');
      }
    }
    function collision(o, index, where) {
      const piece = furnitureById(o.ref)?.name ?? trophyById(o.ref)?.name ?? o.kind;
      return { code: 'blocked_access', path: `objects[${index}]`, message: `Move the ${piece} in ${s.name} to clear the ${where}.` };
    }
    for (const [index, o] of home.objects.entries()) {
      if (o.space !== s.id) continue;
      const mount = mountOf(o), [x, z] = o.at;
      if (mount === 'wall') {
        if (s.kind !== 'room') return { path: `objects[${index}]`, message: 'Outdoor spaces have no walls for this piece.' };
        const width = furnitureById(o.ref).footprint[0];
        if (s.openings?.some((op) => op.wall === o.wall && x < op.at + op.width && op.at < x + width)) return collision(o, index, 'doorway');
      } else if (mount === 'floor') {
        const [width, depth] = footprintOf(o);
        for (let i = x; i < x + width; i++) for (let j = z; j < z + depth; j++) {
          const cell = i + j * w;
          if (exits.has(cell)) return collision(o, index, exits.get(cell));
          if (blocked.has(cell)) return collision(o, index, 'stairs');
          blocked.add(cell);
        }
      }
    }
    const queue = [exits.keys().next().value];
    const seen = new Set(queue);
    let inside = false;
    function visit(cell) {
      if (blocked.has(cell) || seen.has(cell)) return;
      seen.add(cell);
      queue.push(cell);
    }
    for (const cell of queue) {
      const x = cell % w;
      if (!exits.has(cell) && x > 0 && x < w - 1 && cell >= w && cell < w * (d - 1)) inside = true;
      if (x > 0) visit(cell - 1);
      if (x < w - 1) visit(cell + 1);
      if (cell >= w) visit(cell - w);
      if (cell < w * (d - 1)) visit(cell + w);
    }
    if (!inside || [...exits.keys()].some((cell) => !seen.has(cell))) {
      return { code: 'blocked_access', path: 'objects', message: `Clear a path through ${s.name} to all doors and stairs.` };
    }
  }
  return null;
}
