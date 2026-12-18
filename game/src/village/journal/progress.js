import { JOURNAL_CELL_SIZE } from '../../world/journal.js';

const activities = new Set(['race', 'fishing', 'music', 'forge-work', 'market-order']);
const travel = new Set(['boat', 'mount', 'swim']);
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export function bearing(from, to) {
  const angle = Math.atan2(to.x - from.x, from.z - to.z);
  const direction = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(angle * 4 / Math.PI) & 7];
  return { direction, angle, steps: Math.round(distance(from, to)) };
}

// Private to one visit. The store outlives the scene. Until its initial read
// arrives, keep drawing/recording locally; reconcile before sending deltas.
export function createFieldbook({ district, me, store, notify = () => {} }) {
  const { discoveries, homes, spawn, villages, venues } = district;
  const cells = new Set(), records = Object.create(null);
  const centre = { id: 'centre', name: 'Village centre', point: spawn };
  const places = [
    ...villages.slice(1).map(({ x, z }, i) => ({
      id: 'square-' + (i + 1), name: 'Village ' + (i + 2), point: { x, z, yaw: Math.PI },
    })),
    ...venues.filter(v => v.kind !== 'fair').map(({ id, x, z, front, name, village, kind }) => ({
      id: 'place-' + id, kind, name: village ? name + ' · Village ' + (village + 1) : name,
      point: { x, z, yaw: Math.atan2(-front.x, -front.z) },
    })),
  ];
  const hidden = discoveries.map(({ id, name, landing }) => ({ id, name, point: landing }));
  let pose = spawn, lastX, lastZ, lastTravel, disposed = false, failed = false, loaded = false;
  let local = [], tileX, tileZ;

  function offline() {
    if (!disposed && !failed) notify('Journal sync interrupted. New notes may not be saved.');
    failed = true;
  }

  function save(id, detail) {
    return store.record(id, detail).then(snapshot => {
      const saved = snapshot.records[id];
      // Store operations are serialized. A retry can resolve to a lower
      // count than the optimistic total, without losing a completed game.
      if (saved) records[id] = saved;
    }).catch(offline);
  }

  const ready = store.get().then(snapshot => {
    const fresh = new Set(cells);
    for (const key of snapshot.cells) {
      cells.add(key);
      fresh.delete(key);
    }
    const found = Object.keys(records).filter(id => !activities.has(id) && !snapshot.records[id]);
    Object.assign(records, snapshot.records);
    loaded = true;
    if (fresh.size) store.reveal([...fresh]).catch(offline);
    for (const id of found) save(id);
  }).catch(() => {
    loaded = true;
    offline();
  });

  function remember(id) {
    if (records[id]) return;
    records[id] = { count: 1 };
    if (loaded) save(id);
  }

  function record(id, detail = {}) {
    if (!activities.has(id)) return false;
    records[id] = { ...records[id], count: (records[id]?.count ?? 0) + 1 };
    return loaded ? save(id, detail) : ready.then(() => save(id, detail));
  }

  // Reveal nearby tile centres only. No line is interpolated between frames:
  // a trip to a distant Gate must not chart the wilderness in between.
  function explore(x, z) {
    const size = JOURNAL_CELL_SIZE;
    const fresh = [];
    const u = Math.floor(x / size), v = Math.floor(z / size);
    for (let i = Math.max(-256, u - 1); i <= Math.min(255, u + 1); i++) {
      for (let j = Math.max(-256, v - 1); j <= Math.min(255, v + 1); j++) {
        if (Math.hypot(i + 0.5 - x / size, j + 0.5 - z / size) > 1.4) continue;
        const key = i + ',' + j;
        if (cells.has(key)) continue;
        cells.add(key);
        fresh.push(key);
      }
    }
    if (loaded && fresh.length) store.reveal(fresh).catch(offline);
    // Only revisit the list of distant settlements at tile crossings.
    if (u !== tileX || v !== tileZ) {
      tileX = u;
      tileZ = v;
      local = places.filter(({ point }) => Math.abs(point.x - (u + 0.5) * size) <= size / 2 + 3
        && Math.abs(point.z - (v + 0.5) * size) <= size / 2 + 3);
    }
  }

  function update(next) {
    pose = next;
    if (next.travel !== lastTravel && travel.has(next.travel)) remember(next.travel);
    lastTravel = next.travel;
    if (next.x === lastX && next.z === lastZ) return;
    lastX = next.x;
    lastZ = next.z;
    explore(lastX, lastZ);
    for (const { id, point } of local) {
      if (!records[id] && distance(next, point) < 3) remember(id);
    }
  }

  function nearby(at) {
    return discoveries.find(site => distance(at, site) <= site.radius) ?? null;
  }

  function inspect(site) {
    if (!site || nearby(pose) !== site) return false;
    remember(site.id);
    return true;
  }

  function nearest(kind) {
    let best, range = Infinity;
    for (const place of places) {
      if (place.kind !== kind) continue;
      const d = distance(place.point, pose);
      if (d < range) { best = place; range = d; }
    }
    return best;
  }

  function safe({ point: { x, z } }) {
    return district.clear(x, z) && district.ground(x, z) !== 'water';
  }

  function destinations() {
    const gate = homes.find(home => home.id === me)?.gate;
    const stops = gate ? [centre, { id: 'gate', name: 'Your Gate', point: gate }] : [centre];
    return [...stops, ...[...places, ...hidden].filter(({ id }) => records[id])].filter(safe);
  }

  return {
    cells, records, places, ready, update, nearby, nearest, inspect, record, destinations,
    destination: id => destinations().find(stop => stop.id === id),
    get pose() { return pose; },
    get failed() { return failed; },
    dispose() { disposed = true; },
  };
}
