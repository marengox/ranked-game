// Survey the gaps left by houses and lanes, not a second street grid. Large
// enterable halls, working booths, medieval fair stalls, and square flair share
// the same graded land without disturbing Home lots or Gate approaches.
const halls = [
  ['guild', 'Swallow Guild Hall', 12, 10, 14, 3, true],
  ['tavern', 'The Amber Bell', 10, 8, -13, -9, false],
  ['library', 'The Map Room', 10, 8, -9, 19, true],
];
const trades = [
  ['market', 'Orchard Market', -5, 7],
  ['stable', 'Bramble Stables', 14, 6],
  ['forge', 'Brooksmith Forge', 13, -11],
];
const fairCatalog = [
  ['bakery', 'bakery', 'Hearth Bakery', -6, 2],
  ['florist', 'florist', 'Meadow Florist', 6, 2],
  ['potter', 'potter', 'Clay & Kiln Potter', 0, 7],
  ['weaver', 'weaver', 'Loom & Ribbon Weaver', -6, 8],
  ['curios', 'curios', 'Brass & Curios', 6, 8],
  ['sweets', 'bakery', 'Honeybun Stall', -11, -3],
];
const faces = [{ x: 0, z: 1 }, { x: -1, z: 0 }, { x: 1, z: 0 }, { x: 0, z: -1 }];
const lane = s => s === 'path' || s === 'cobble';
const bank = s => s === 'grass' || s === 'rock';

export function surveyVenues({ villages, lots, site, reserved }) {
  const venues = [], flair = [], courts = new Set(), grades = new Map();
  const key = (x, z) => Math.floor(x) + ',' + Math.floor(z);
  const courtyard = (x, z) => courts.has(key(x, z));
  const grade = (x, z) => grades.get(key(x, z)) ?? site(x, z);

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

  // Leave the central square arms, 500-player plaza, Blue Pass gap, and port road open.
  function inCorridor(i, j, wide) {
    if (i >= -5 && i < 5 && j > -6 && j < 23) return true;
    if (i >= 5 && i < 10 && j >= -22 && j < 1) return true;
    if (i >= -16 && i < 2 && j >= 18 && j < 24) return true;
    if (i >= -17 && i < -9 && j >= 20 && j < 55) return true;
    if (wide && i >= -11 && i < 11 && j >= -6 && j < 8) return true;
    return false;
  }

  function surveyHall(x, z, hub, w, d, maxSlope) {
    const capital = hub.x === 0 && hub.z === 0;
    if ((capital && inCorridor(x, z, true)) || reserved(x, z) || courtyard(x, z) || approaches.has(key(x, z))) return;
    if (!bank(grade(x, z).surface)) return;
    const padCache = new Map();
    function padRange(hx, hz) {
      const ck = hx + ',' + hz;
      if (padCache.has(ck)) return padCache.get(ck);
      // Fast corner check before scanning the full footprint.
      for (const [cx, cz] of [[x - hx, z - hz], [x + hx - 1, z - hz], [x - hx, z + hz - 1], [x + hx - 1, z + hz - 1]]) {
        if ((capital && inCorridor(cx, cz, true)) || reserved(cx, cz) || courtyard(cx, cz) || approaches.has(key(cx, cz))
            || !bank(grade(cx, cz).surface)) {
          padCache.set(ck, null);
          return null;
        }
      }
      let lo = Infinity, hi = -Infinity;
      for (let i = x - hx; i < x + hx; i++) for (let j = z - hz; j < z + hz; j++) {
        if ((capital && inCorridor(i, j, true)) || reserved(i, j) || courtyard(i, j) || approaches.has(key(i, j))) {
          padCache.set(ck, null);
          return null;
        }
        const s = grade(i, j);
        if (!bank(s.surface)) { padCache.set(ck, null); return null; }
        if (s.y < lo) lo = s.y;
        if (s.y > hi) hi = s.y;
        if (hi - lo > maxSlope) { padCache.set(ck, null); return null; }
      }
      const res = { lo, hi };
      padCache.set(ck, res);
      return res;
    }
    let best;
    for (const front of faces) {
      const hx = front.z !== 0 ? w / 2 : d / 2;
      const hz = front.z !== 0 ? d / 2 : w / 2;
      const pad = padRange(hx, hz);
      if (!pad) continue;
      const { lo, hi } = pad;
      const y = Math.round(2 * (lo + hi)) / 4;

      // Clear front doorway steps and walk-in apron facing +front.
      const doorDist = d / 2 + 1.5;
      const doorX = x + doorDist * front.x;
      const doorZ = z + doorDist * front.z;
      const doorCell = grade(doorX, doorZ);
      if (courtyard(doorX, doorZ) || approaches.has(key(doorX, doorZ))) continue;
      if (lane(doorCell.surface)) {
        if (doorCell.y !== y) continue;
      } else if (!bank(doorCell.surface) || reserved(doorX, doorZ) || Math.abs(doorCell.y - y) > 0.5) {
        continue;
      }

      let bayOk = true;
      for (const dist of [d / 2 + 0.5, d / 2 + 1.5]) {
        for (const u of [-2.5, -1.5, -0.5, 0.5, 1.5, 2.5]) {
          const i = x + dist * front.x + u * front.z;
          const j = z + dist * front.z - u * front.x;
          if (courtyard(i, j) || approaches.has(key(i, j))) { bayOk = false; break; }
          const s = grade(i, j);
          if (!(lane(s.surface) || (bank(s.surface) && !reserved(i, j))) || Math.abs(y - s.y) > 0.5) {
            bayOk = false; break;
          }
        }
        if (!bayOk) break;
      }
      if (!bayOk) continue;

      // One extra clear step beyond the doorway landing so players/keepers can turn freely.
      const stepX = x + (d / 2 + 2.5) * front.x;
      const stepZ = z + (d / 2 + 2.5) * front.z;
      const stepCell = grade(stepX, stepZ);
      if (courtyard(stepX, stepZ) || !(lane(stepCell.surface) || (bank(stepCell.surface) && !reserved(stepX, stepZ)))
          || Math.abs(y - stepCell.y) > 0.5) continue;

      const verge = lane(grade(doorX, doorZ).surface)
        || lane(grade(doorX + front.x, doorZ + front.z).surface)
        || lane(grade(doorX + 2 * front.x, doorZ + 2 * front.z).surface);
      const cost = (hi - lo) * 4 + (verge ? 0 : 4) + 0.35 * Math.hypot(doorX - hub.x, doorZ - hub.z);
      if (!best || cost < best.cost) best = { front, center: { x, y, z }, cost };
    }
    return best;
  }

  function chooseHall(hub, dx, dz, w, d, range) {
    const targetX = hub.x + dx, targetZ = hub.z + dz;
    for (const [maxSlope, lim] of [[1.0, range], [1.5, range + 20], [2.0, range + 34]]) {
      let best;
      for (let r = 0; r <= lim && (!best || r < best.cost); r++) {
        for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) {
          if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
          const cx = hub.x + i, cz = hub.z + j;
          const choice = surveyHall(cx, cz, hub, w, d, maxSlope);
          if (!choice) continue;
          choice.cost += Math.hypot(i, j) + 0.35 * Math.hypot(cx - targetX, cz - targetZ);
          if (!best || choice.cost < best.cost) best = choice;
        }
      }
      if (best) return best;
    }
    return null;
  }

  function surveyBooth(x, z, hub, wideCorridor = false) {
    const capital = hub.x === 0 && hub.z === 0;
    if (Math.abs(x) < 5 && z > -6 && z < 18 || Math.abs(x - 7.5) < 2.5 && z >= -22 && z < 1) return;
    let lo = Infinity, hi = -Infinity;
    for (let i = x - 2; i < x + 2; i++) for (let j = z - 2; j < z + 2; j++) {
      if ((capital && wideCorridor && inCorridor(i, j, true))
          || reserved(i, j) || courtyard(i, j) || approaches.has(key(i, j))) return;
      const s = grade(i, j);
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
        const i = a + u * front.z, j = b - u * front.x, s = grade(i, j);
        return !courtyard(i, j) && (lane(s.surface) || bank(s.surface) && !reserved(i, j)) && Math.abs(y - s.y) <= 0.5;
      })) continue;
      const verge = lane(grade(a, b).surface) || lane(grade(a + front.x, b + front.z).surface);
      const cost = (hi - lo) * 5 + (verge ? 0 : 4) + 0.3 * Math.hypot(a - hub.x, b - hub.z);
      if (!best || cost < best.cost) best = { front, center: { x, y, z }, cost };
    }
    return best;
  }

  function chooseBooth(anchor, hub, dx, dz, range, wideCorridor = false) {
    let best;
    for (let r = 0; r <= range && (!best || r < best.cost); r++) {
      for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) {
        if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
        const choice = surveyBooth(anchor.x + dx + i, anchor.z + dz + j, hub, wideCorridor);
        if (!choice) continue;
        choice.cost += Math.hypot(i, j);
        if (!best || choice.cost < best.cost) best = choice;
      }
    }
    return best;
  }

  for (const [village, hub] of villages.entries()) {
    // 1. Survey large enterable shared halls first so they claim clean landmark pads.
    for (const [kind, name, w, d, dx, dz, capitalOnly] of halls) {
      if (village && capitalOnly) continue;
      const plot = chooseHall(hub, dx, dz, w, d, village ? 42 : 48);
      if (!plot) continue;
      const { center, front } = plot;
      const { x, y, z } = center;
      const hx = front.z !== 0 ? w / 2 : d / 2;
      const hz = front.z !== 0 ? d / 2 : w / 2;
      const id = village ? kind + '-' + village : kind;

      // Reserve hall pad + 1-cell margin, and grade hall pad to flat y.
      for (let i = x - hx - 1; i < x + hx + 1; i++) for (let j = z - hz - 1; j < z + hz + 1; j++) {
        courts.add(key(i, j));
        if (i >= x - hx && i < x + hx && j >= z - hz && j < z + hz) {
          const cell = site(i, j);
          if (y !== cell.y) grades.set(key(i, j), { ...cell, y });
        }
      }
      // Reserve and smoothly grade dry bank cells in the doorway apron.
      for (const dist of [d / 2 + 0.5, d / 2 + 1.5, d / 2 + 2.5]) {
        for (const u of [-2.5, -1.5, -0.5, 0.5, 1.5, 2.5]) {
          const i = x + dist * front.x + u * front.z;
          const j = z + dist * front.z - u * front.x;
          courts.add(key(i, j));
          if (!reserved(i, j)) {
            const cell = site(i, j);
            if (bank(cell.surface) && y !== cell.y) grades.set(key(i, j), { ...cell, y });
          }
        }
      }

      const doorOffset = d / 2 + 1.5;
      const door = {
        x: x + doorOffset * front.x,
        y,
        z: z + doorOffset * front.z,
        yaw: Math.atan2(front.x, front.z),
      };
      venues.push({
        id, kind, hallKind: kind, enterable: true, footprint: [w, d],
        name, hint: 'Enter ' + name, village, center, front, radius: 2.8,
        x: door.x, y: door.y, z: door.z, door,
      });
    }

    // 2. Survey existing 4x4 trade booths (market, stable, forge).
    let marketVenue = null;
    for (const [kind, name, dx, dz] of trades) {
      const plot = chooseBooth(hub, hub, dx, dz, village ? 18 : 34, false);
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
      const entry = {
        id, kind, name, village, center, front, radius: 2.4,
        x: x + 1.5 * front.x, y, z: z + 1.5 * front.z,
      };
      venues.push(entry);
      if (kind === 'market') marketVenue = entry;
    }

    // 3. Survey medieval fair booths clustered around Orchard Market / hub.
    const fairAnchor = marketVenue ? { x: marketVenue.center.x, z: marketVenue.center.z } : hub;
    const count = village ? 3 : fairCatalog.length;
    for (let idx = 0; idx < count; idx++) {
      const [slug, variant, name, dx, dz] = fairCatalog[(idx + village * 2) % fairCatalog.length];
      const plot = chooseBooth(fairAnchor, hub, dx, dz, village ? 22 : 28, true);
      if (!plot) continue;
      const { center, front } = plot;
      const { x, y, z } = center;
      const id = village ? `fair-${slug}-${village}` : `fair-${slug}`;
      for (let i = x - 3; i < x + 3; i++) for (let j = z - 3; j < z + 3; j++) {
        courts.add(key(i, j));
        if (i >= x - 2 && i < x + 2 && j >= z - 2 && j < z + 2) {
          const cell = site(i, j);
          if (y !== cell.y) grades.set(key(i, j), { ...cell, y });
        }
      }
      venues.push({
        id, kind: 'fair', variant, name, village, center, front, radius: 2.2,
        x: x + 1.5 * front.x, y, z: z + 1.5 * front.z,
      });
    }
  }

  const pier = { x: -13.5, y: site(-13.5, 52).y, z: 52 };
  venues.push({
    id: 'harbour', kind: 'harbour', name: 'Gullhaven Pier', village: 0,
    ...pier, center: pier, front: { x: 0, z: -1 }, radius: 2.9,
  });

  // 3b. Connect every enterable hall and medieval fair stall to the village road
  // network with a cobbled doorstep apron and a 2-cell gravel spur path.
  const hallPads = new Set();
  for (const v of venues) {
    if (v.kind === 'harbour') continue;
    const [w, d] = v.footprint ?? (v.kind === 'fair' ? [3, 3] : [4, 4]);
    const hx = v.front.z !== 0 ? w / 2 : d / 2;
    const hz = v.front.z !== 0 ? d / 2 : w / 2;
    for (let i = Math.floor(v.center.x - hx); i < Math.ceil(v.center.x + hx); i++) {
      for (let j = Math.floor(v.center.z - hz); j < Math.ceil(v.center.z + hz); j++) {
        hallPads.add(key(i, j));
      }
    }
  }
  const homeYards = new Set();
  for (const lot of lots) {
    for (let i = Math.floor(lot.center.x - 6); i < Math.ceil(lot.center.x + 6); i++) {
      for (let j = Math.floor(lot.center.z - 6); j < Math.ceil(lot.center.z + 6); j++) {
        homeYards.add(key(i, j));
      }
    }
  }

  function paintCell(ix, iz, surface) {
    const k = key(ix, iz);
    if (hallPads.has(k) || homeYards.has(k)) return;
    const cur = grade(ix, iz);
    if (!cur || cur.surface === 'water' || cur.surface === 'plank' || cur.surface === 'snow') return;
    if (cur.surface === 'cobble' && surface === 'path') return;
    if (cur.surface !== surface) grades.set(k, { ...cur, surface });
  }

  function canWalkSpur(ix, iz) {
    const k = key(ix, iz);
    if (hallPads.has(k) || homeYards.has(k)) return false;
    if (Math.hypot(ix, iz) < 2.4) return false;
    const s = grade(ix, iz);
    return s && s.surface !== 'water' && s.surface !== 'snow' && s.surface !== 'plank';
  }

  function connectSpur(startX, startZ, maxRadius = 42) {
    const sx = Math.floor(startX), sz = Math.floor(startZ);
    const startCell = grade(sx, sz);
    if (!startCell || startCell.surface === 'water') return false;
    if (lane(startCell.surface)) return true;

    // Dijkstra outwards from the doorway to the nearest existing path/cobble road cell.
    const dist = new Map([[key(sx, sz), 0]]);
    const prev = new Map();
    const open = [[0, sx, sz]];
    let goal = null;
    const dirs = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.42], [1, -1, 1.42], [-1, 1, 1.42], [-1, -1, 1.42]];

    while (open.length) {
      let bi = 0;
      for (let i = 1; i < open.length; i++) if (open[i][0] < open[bi][0]) bi = i;
      const [g, x, z] = open[bi];
      open[bi] = open[open.length - 1];
      open.pop();
      const ck = key(x, z);
      if (g > (dist.get(ck) ?? Infinity)) continue;
      const cur = grade(x, z);
      if ((x !== sx || z !== sz) && lane(cur.surface)) {
        goal = [x, z];
        break;
      }
      if (g > maxRadius * 1.6) break;
      for (const [dx, dz, stepCost] of dirs) {
        const nx = x + dx, nz = z + dz;
        if (Math.abs(nx - sx) > maxRadius || Math.abs(nz - sz) > maxRadius) continue;
        if (!canWalkSpur(nx, nz)) continue;
        const next = grade(nx, nz);
        const rise = Math.abs(next.y - cur.y);
        if (rise > 0.5) continue;
        // Prefer dry grass/existing paths over steep or rocky ground.
        const ng = g + stepCost + rise * 2.5 + (next.surface === 'rock' ? 0.5 : 0);
        const nk = key(nx, nz);
        if (ng < (dist.get(nk) ?? Infinity)) {
          dist.set(nk, ng);
          prev.set(nk, ck);
          open.push([ng, nx, nz]);
        }
      }
    }
    if (!goal) return false;
    let curKey = key(goal[0], goal[1]);
    while (curKey) {
      const [px, pz] = curKey.split(',').map(Number);
      // 2-cell-wide walkable gravel path (mirrors settlements.js lane width)
      paintCell(px, pz, 'path');
      paintCell(px + 1, pz, 'path');
      paintCell(px, pz + 1, 'path');
      curKey = prev.get(curKey);
    }
    return true;
  }

  for (const v of venues) {
    if (v.kind === 'harbour') continue;
    if (v.enterable && v.door) {
      // Connect a 2-cell gravel spur from the hall doorway to the nearest village road
      connectSpur(v.door.x, v.door.z, 44);
      // Paint a crisp cobbled doorstep apron right in front of the hall portal
      const [w, d] = v.footprint;
      const halfApron = v.kind === 'guild' ? 2 : 1.5;
      for (let dist = d / 2 - 0.5; dist <= d / 2 + 2; dist += 0.75) {
        for (let u = -halfApron; u <= halfApron; u += 0.75) {
          const ax = Math.floor(v.center.x + dist * v.front.x + u * v.front.z);
          const az = Math.floor(v.center.z + dist * v.front.z - u * v.front.x);
          paintCell(ax, az, 'cobble');
        }
      }
    } else if (v.kind === 'fair') {
      // Connect medieval fair stalls cleanly to the market/square lane
      connectSpur(v.x + v.front.x, v.z + v.front.z, 26);
    }
  }


  // 4. Deterministic village square flair & fair plaza accents.
  const flairRadii = {
    'bench': 0.34,
    'flower-pot': 0.24,
    'stone-urn': 0.28,
    'bunting-post': 0.2,
    'barrel-cluster': 0.34,
  };
  const replayGuard = [[-3, 0], [3, 0], [4, 2], [-1, 8], [1, 12], [0, 4], [0, -3]];

  function venueBlocks(x, z, pad) {
    for (const v of venues) {
      if (v.kind === 'harbour') {
        if (Math.hypot(x - v.x, z - v.z) < 4) return true;
        continue;
      }
      const [w, d] = v.footprint ?? [4, 4];
      const dx = x - v.center.x, dz = z - v.center.z;
      const u = dx * v.front.z - dz * v.front.x;
      const fwd = dx * v.front.x + dz * v.front.z;
      if (Math.abs(u) < w / 2 + pad && Math.abs(fwd) < d / 2 + pad) return true;
      if (Math.hypot(x - v.x, z - v.z) < 2.2 + pad) return true;
    }
    return false;
  }

  function canPlaceFlair(x, z, radius, allowCobble) {
    const s = grade(x, z);
    if (s.surface === 'water' || s.surface === 'plank' || s.surface === 'snow') return false;
    if (allowCobble) {
      if (s.surface !== 'cobble' && !bank(s.surface)) return false;
    } else {
      if (!bank(s.surface) || reserved(x, z)) return false;
    }
    if (Math.hypot(x, z) < 2.6 + radius) return false; // fountain
    if (Math.abs(x) < 2.6 && z >= 2 && z <= 23) return false; // bridge & south spawn spine
    if (Math.abs(x - 7.5) < 2.2 && z >= -22 && z <= 1) return false; // Blue Pass corridor
    if (x >= -15 && x <= 2 && z >= 19 && z <= 23) return false; // roam turn west
    if (x >= -16 && x <= -9 && z >= 20 && z <= 54) return false; // port road & pier
    for (const [gx, gz] of replayGuard) {
      if (Math.hypot(x - gx, z - gz) < 1.5 + radius) return false;
    }
    if (approaches.has(key(x, z))) return false;
    for (const lot of lots) {
      if (Math.abs(x - lot.center.x) < 6.4 + radius && Math.abs(z - lot.center.z) < 6.4 + radius) return false;
      if (Math.hypot(x - lot.gate.x, z - lot.gate.z) < 2.5 + radius) return false;
      if (Math.hypot(x - lot.door.x, z - lot.door.z) < 2.5 + radius) return false;
    }
    if (venueBlocks(x, z, radius + 0.35)) return false;
    for (const item of flair) {
      if (Math.hypot(x - item.x, z - item.z) < 1.35 + radius + item.radius) return false;
    }
    return true;
  }

  let flairSeq = 0;
  function tryFlair(village, kind, x, z, yaw, allowCobble = false) {
    const radius = flairRadii[kind] ?? 0.25;
    if (!canPlaceFlair(x, z, radius, allowCobble)) return false;
    const s = grade(x, z);
    flair.push({
      id: `flair-${village}-${kind}-${flairSeq++}`,
      kind, village, x, y: s.y, z, yaw, radius,
    });
    return true;
  }

  // Capital fountain square rim: 4 corner bunting posts, flanking urns/pots, and rim benches.
  const capitalRim = [
    ['bunting-post', -3.3, -3.3, Math.PI * 0.25, true],
    ['bunting-post', 3.5, -3.3, -Math.PI * 0.25, true],
    ['bunting-post', -3.3, 3.1, Math.PI * 0.75, true],
    ['bunting-post', 3.5, 3.1, -Math.PI * 0.75, true],
    ['stone-urn', -4.3, -1.6, Math.PI / 2, true],
    ['stone-urn', 4.3, -1.6, -Math.PI / 2, true],
    ['flower-pot', -4.3, 1.6, Math.PI / 2, true],
    ['flower-pot', 4.3, 1.6, -Math.PI / 2, true],
    ['bench', -4.6, 0.0, Math.PI / 2, true],
    ['bench', 4.6, 0.0, -Math.PI / 2, true],
    ['flower-pot', -2.0, -3.8, 0, true],
    ['flower-pot', 2.0, -3.8, 0, true],
  ];
  const rimPosts = [];
  for (const [kind, x, z, yaw, allowCobble] of capitalRim) {
    if (tryFlair(0, kind, x, z, yaw, allowCobble) && kind === 'bunting-post') {
      rimPosts.push(flair[flair.length - 1]);
    }
  }
  // String festive overhead bunting garlands between adjacent corner posts of the fountain plaza.
  const orderedPosts = rimPosts.slice().sort((a, b) => Math.atan2(a.z, a.x) - Math.atan2(b.z, b.x));
  if (orderedPosts.length >= 2) {
    const count = orderedPosts.length === 2 ? 1 : orderedPosts.length;
    for (let i = 0; i < count; i++) {
      const a = orderedPosts[i], b = orderedPosts[(i + 1) % orderedPosts.length];
      const dx = b.x - a.x, dz = b.z - a.z;
      const cells = Math.hypot(dx, dz);
      if (cells < 2 || cells > 12) continue;
      flair.push({
        id: `flair-0-bunting-run-${flairSeq++}`,
        kind: 'bunting-run',
        village: 0,
        x: a.x,
        y: Math.min(a.y, b.y),
        z: a.z,
        yaw: Math.atan2(-dz, dx),
        cells,
        radius: 0,
      });
    }
  }

  // Flanking accents at large halls, Orchard Market, and medieval fair stalls.
  for (const v of venues) {
    if (v.kind === 'harbour') continue;
    const yaw = Math.atan2(v.front.x, v.front.z);
    const local = (u, fwd) => ({
      x: v.center.x + v.front.z * u + v.front.x * fwd,
      z: v.center.z - v.front.x * u + v.front.z * fwd,
    });
    if (v.enterable) {
      const [w, d] = v.footprint;
      const flank = v.kind === 'guild' ? 'stone-urn' : 'flower-pot';
      for (const side of [-1, 1]) {
        const p = local(side * Math.min(w / 2 - 1, 3.2), d / 2 + 1.1);
        tryFlair(v.village, flank, p.x, p.z, yaw, false);
      }
      const seat = local(w / 2 + 1.2, d / 2 - 0.5);
      tryFlair(v.village, 'bench', seat.x, seat.z, yaw + Math.PI / 2, false);
    } else if (v.kind === 'market' || v.kind === 'fair') {
      const prop = v.kind === 'market' ? 'bunting-post'
        : v.variant === 'florist' ? 'flower-pot'
          : v.variant === 'potter' ? 'stone-urn'
            : 'barrel-cluster';
      for (const side of [-1, 1]) {
        const p = local(side * 3.1, -0.3);
        if (tryFlair(v.village, prop, p.x, p.z, yaw, false)) break;
      }
    }
  }

  // Outlying village hub accents (bunting post, bench, flower pot).
  for (let village = 1; village < villages.length; village++) {
    const hub = villages[village];
    const hubAccents = [
      ['bunting-post', hub.x - 2.6, hub.z - 2.6, Math.PI * 0.25],
      ['flower-pot', hub.x + 2.6, hub.z - 2.6, -Math.PI * 0.25],
      ['bench', hub.x - 3.2, hub.z + 1.2, Math.PI / 2],
      ['barrel-cluster', hub.x + 3.2, hub.z + 2.2, -Math.PI / 2],
    ];
    for (const [kind, x, z, yaw] of hubAccents) {
      tryFlair(village, kind, x, z, yaw, false);
    }
  }

  return { venues, flair, courtyard, grade };
}
