// Survey the gaps left by houses and lanes, not a second street grid. The
// counter faces the nearest verge. All dimensions are in Village cells.
const trades = [
  ['guild', 'Swallow Guild Hall', 7, 2],
  ['market', 'Orchard Market', -5, 6],
  ['stable', 'Bramble Stables', 14, 6],
  ['tavern', 'The Amber Bell', -9, -6],
  ['library', 'The Map Room', -6, 16],
  ['forge', 'Brooksmith Forge', 13, -11],
];
const faces = [{ x: 0, z: 1 }, { x: -1, z: 0 }, { x: 1, z: 0 }, { x: 0, z: -1 }];
const lane = s => s === 'path' || s === 'cobble';
const bank = s => s === 'grass' || s === 'rock';

export function surveyVenues({ villages, lots, site, reserved }) {
  const venues = [], courts = new Set(), grades = new Map();
  const key = (x, z) => Math.floor(x) + ',' + Math.floor(z);
  const courtyard = (x, z) => courts.has(key(x, z));

  // Keep the full approach on both sides of each Gate, not just the two
  // cobbled cells. Players can arrive from either side of a front walk.
  const approaches = new Set();
  for (const { gate: { x, z }, front } of lots) {
    for (let side = -2; side <= 2; side++) {
      for (let i = -1; i <= 0; i++) for (let j = -1; j <= 0; j++) {
        approaches.add(key(x + front.z * side + i, z - front.x * side + j));
      }
    }
  }

  function survey(x, z, hub) {
    // Leave two arms of the great square open to the saddle and the port.
    if (Math.abs(x) < 5 && z > -6 && z < 18 || Math.abs(x - 7.5) < 2.5 && z >= -22 && z < 1) return;
    let lo = Infinity, hi = -Infinity;
    for (let i = x - 2; i < x + 2; i++) for (let j = z - 2; j < z + 2; j++) {
      if (reserved(i, j) || courtyard(i, j) || approaches.has(key(i, j))) return;
      const s = site(i, j);
      if (!bank(s.surface)) return;
      lo = Math.min(lo, s.y);
      hi = Math.max(hi, s.y);
      if (hi - lo > 0.5) return;
    }
    const y = Math.round(2 * (lo + hi)) / 4;
    let best;
    for (const front of faces) {
      // A walk-in bay, enough room to talk on either side, then the lane.
      const a = x + 2.5 * front.x, b = z + 2.5 * front.z;
      if (![-1.5, -0.5, 0.5, 1.5].every(u => {
        const i = a + u * front.z, j = b - u * front.x, s = site(i, j);
        return !courtyard(i, j) && (lane(s.surface) || bank(s.surface) && !reserved(i, j)) && Math.abs(y - s.y) <= 0.5;
      })) continue;
      const verge = lane(site(a, b).surface) || lane(site(a + front.x, b + front.z).surface);
      const cost = (hi - lo) * 5 + (verge ? 0 : 4) + 0.3 * Math.hypot(a - hub.x, b - hub.z);
      if (!best || cost < best.cost) best = { front, center: { x, y, z }, cost };
    }
    return best;
  }

  function choose(hub, dx, dz, range) {
    let best;
    for (let r = 0; r <= range && (!best || r < best.cost); r++) {
      for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) {
        if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
        const choice = survey(hub.x + dx + i, hub.z + dz + j, hub);
        if (!choice) continue;
        choice.cost += Math.hypot(i, j);
        if (!best || choice.cost < best.cost) best = choice;
      }
    }
    return best;
  }

  for (const [village, hub] of villages.entries()) {
    for (const [kind, name, dx, dz] of trades) {
      if (village && (kind === 'guild' || kind === 'library')) continue;
      const plot = choose(hub, dx, dz, village ? 12 : 34);
      if (!plot) continue;
      const { center, front } = plot;
      const { x, y, z } = center;
      const id = village ? kind + '-' + village : kind;
      for (let i = x - 3; i < x + 3; i++) for (let j = z - 3; j < z + 3; j++) {
        courts.add(key(i, j));
        if (i >= x - 2 && i < x + 2 && j >= z - 2 && j < z + 2) {
          const cell = site(i, j);
          if (y !== cell.y) grades.set(key(i, j), { ...cell, y });
        }
      }
      venues.push({ id, kind, name, village, center, front, radius: 2.4,
        x: x + 1.5 * front.x, y, z: z + 1.5 * front.z });
    }
  }
  const pier = { x: -13.5, y: site(-13.5, 52).y, z: 52 };
  venues.push({ id: 'harbour', kind: 'harbour', name: 'Gullhaven Pier', village: 0,
    ...pier, center: pier, front: { x: 0, z: -1 }, radius: 2.9 });
  return { venues, courtyard, grade: (x, z) => grades.get(key(x, z)) ?? site(x, z) };
}
