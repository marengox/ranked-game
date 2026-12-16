// Survey the land before allocating addresses. A village is grown in slot
// order, never in roster order: later lanes have to go around earlier lots.
import { connectMarkets } from './roads.js';
import { hash } from '../env/meadow/paint.js';

const faces = [{ x: 0, z: 1 }, { x: 1, z: 0 }, { x: 0, z: -1 }, { x: -1, z: 0 }];
const keyOf = (x, z) => x + ',' + z;
const roundHeight = y => Math.round(y * 4) / 4;
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const advance = (p, f, d) => ({ x: p.x + f.x * d, z: p.z + f.z * d });
const dry = s => s.surface === 'grass' || s.surface === 'rock';
const road = s => s.surface === 'path' || s.surface === 'cobble' || s.surface === 'plank';

function square(x, z, half, visit) {
  for (let j = z - half; j < z + half; j++) for (let i = x - half; i < x + half; i++) {
    if (visit(i, j) === false) return false;
  }
  return true;
}

// Survey in expanding bands. Favour good soil, a nearby shore and enough
// fairly level ground for neighbours, not just a single isolated hilltop.
function* markets({ column, key }) {
  yield { x: 0, z: 0 };
  for (let r = 120; ; r += 86) {
    const sites = [], n = Math.ceil(r * 0.45);
    for (let i = 0; i < n; i++) {
      const angle = (i + hash(r, i, key)) * 2 * Math.PI / n;
      const radius = r + 86 * hash(r, i, key + 1);
      const x = Math.round(radius * Math.cos(angle)), z = Math.round(radius * Math.sin(angle));
      const s = column(x, z);
      if (s.surface !== 'grass' || s.slope > 0.25 || s.depth < 0.4) continue;
      if (!square(x, z, 2, (u, v) => {
        const land = column(u, v);
        return land.surface === 'grass' && Math.abs(land.y - s.y) <= 0.5;
      })) continue;
      let fields = 0, shore = 0;
      for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) {
        const land = column(x + a * 11, z + b * 11);
        if (land.surface === 'water') shore = Math.max(shore, 5 - Math.hypot(a, b));
        if (land.surface === 'grass' && land.slope <= 0.25 && Math.abs(land.y - s.y) < 4) fields++;
      }
      if (fields >= 14) sites.push({ x, z, score: fields + shore * 4 + 7 * s.depth - radius * 0.12 });
    }
    sites.sort((a, b) => b.score - a.score);
    for (const { x, z } of sites) yield { x, z };
  }
}

// Staggered radial sampling is only a shortlist. A parcel must pass a
// second survey over *every* column of its 12x12 yard, including the porch.
function parcels({ column, key }, hub) {
  const sites = [];
  for (let r = 11; r <= 56; r += 4) {
    const n = Math.ceil(2 * Math.PI * r / 4);
    for (let i = 0; i < n; i++) {
      const angle = 2 * Math.PI * (i + hash(hub.x + i, hub.z + r, key)) / n;
      const radius = r + 3 * hash(hub.x + i, hub.z + r, key + 1);
      const x = hub.x + Math.round(radius * Math.cos(angle)), z = hub.z + Math.round(radius * Math.sin(angle));
      const s = column(x, z);
      if (s.surface !== 'grass' || s.depth < 0.18 || s.slope > 0.5) continue;
      // Neighbours increase the value of a plot as the lane network grows.
      const cost = radius + 9 * hash(x, z, key + 2) + s.slope * 8 - s.depth * 3;
      sites.push({ x, z, cost, access: Infinity });
    }
  }
  return sites;
}

function survey(column, taken, { x, z }) {
  let lo = Infinity, hi = -Infinity;
  const ok = square(x, z, 6, (i, j) => {
    if (taken.has(keyOf(i, j))) return false;
    const s = column(i, j);
    if (!dry(s) || s.slope > 0.75) return false;
    lo = Math.min(lo, s.y); hi = Math.max(hi, s.y);
    return hi - lo <= 2;
  });
  return ok ? { x, y: roundHeight((lo + hi) / 2), z } : null;
}

// Try a direct lane and bends to either side. Every cross-section needs
// two dry cells, or an existing crossing; paving never dams a stream.
function route(column, taken, center, gate, to) {
  const dx = to.x - gate.x, dz = to.z - gate.z;
  const length = Math.hypot(dx, dz);
  const steps = Math.max(1, Math.ceil(length * 1.4));
  let best, cost = Infinity;
  for (const bend of [0, 0.18, -0.18, 0.35, -0.35]) {
    const path = [];
    let last = center.y, price = length * Math.abs(bend);
    for (let i = 0; i <= steps; i++) {
      const t = i / steps, k = 4 * bend * t * (1 - t);
      const x = gate.x + Math.round(dx * t - dz * k), z = gate.z + Math.round(dz * t + dx * k);
      const prev = path.at(-1);
      if (prev?.x === x && prev.z === z) continue;
      if (prev && (Math.abs(x - prev.x) > 1 || Math.abs(z - prev.z) > 1)) break;
      if (!square(x, z, 1, (u, v) => {
        if (Math.abs(u + 0.5 - center.x) < 6 && Math.abs(v + 0.5 - center.z) < 6) return false;
        if (taken.get(keyOf(u, v)) === 'yard') return false;
        const s = column(u, v);
        return road(s) || (s.surface !== 'water' && s.surface !== 'snow' && s.slope <= 0.75);
      })) break;
      const y = column(x, z).y;
      if (Math.abs(y - last) > 0.5) break;
      price += Math.abs(y - last) * 5;
      if (price >= cost) break;
      path.push({ x, z });
      last = y;
      if (x === to.x && z === to.z) {
        cost = price; best = path;
        break;
      }
    }
    if (cost === 0) break;
  }
  return best;
}

function grow(land, hub, capital, limit) {
  const { column } = land;
  const plots = [], taken = new Map(), lanes = [], sites = parcels(land, hub);
  const reserve = (x, z, kind) => { taken.set(keyOf(x, z), kind); };
  function junction(p) {
    lanes.push(p);
    for (const site of sites) {
      const dx = Math.abs(p.x - site.x), dz = Math.abs(p.z - site.z);
      site.access = Math.min(site.access, Math.max(dx, dz) + 0.5 * Math.min(dx, dz));
    }
  }
  function add(center, front, path) {
    const door = advance(center, front, 5), gate = advance(center, front, 8);
    gate.yaw = Math.atan2(-front.x || 0, -front.z);
    square(center.x, center.z, 6, (x, z) => reserve(x, z, 'yard'));
    for (const p of path) square(p.x, p.z, 1, (x, z) => reserve(x, z, 'lane'));
    for (let i = 0; i < path.length; i += 3) junction(path[i]);
    plots.push({ center, front, door, gate, path });
  }
  square(hub.x, hub.z, capital ? 5 : 2, (x, z) => reserve(x, z, 'square'));
  junction(hub);
  if (capital) {
    for (const p of land.approaches) junction(p);
    add({ x: 0, y: 0, z: -11 }, faces[0], [{ x: 0, z: -3 }]);
  }

  function connect(center) {
    const options = [];
    for (const front of faces) {
      const gate = advance(center, front, 8);
      if (plots.some(p => distance(gate, p.gate) < 4)) continue;
      const step = advance(center, front, 7);
      if (!square(step.x, step.z, 1, (x, z) => {
        const s = column(x, z);
        return taken.get(keyOf(x, z)) !== 'yard' && (road(s) || dry(s)) && Math.abs(s.y - center.y) <= 0.5;
      })) continue;
      for (const to of lanes) {
        const run = distance(gate, to);
        if (run > 26) continue;
        const cost = run + Math.abs(center.y - column(to.x, to.z).y) * 3 + distance(gate, hub) * 0.16;
        options.push({ to, front, gate, cost });
      }
    }
    options.sort((a, b) => a.cost - b.cost);
    for (const { to, gate, front } of options.slice(0, 8)) {
      const path = route(column, taken, center, gate, to);
      if (path) {
        add(center, front, path);
        return;
      }
    }
  }

  // A lane extends walking reach, but not through a ridge. Beyond the
  // catchment of this market it becomes cheaper to found a new one.
  while (plots.length < limit) {
    let pick = -1, price = 79;
    for (let i = 0; i < sites.length; i++) {
      const s = sites[i], cost = s.cost + 0.85 * s.access;
      if (cost < price && s.access < 35) { price = cost; pick = i; }
    }
    if (pick < 0) break;
    const [p] = sites.splice(pick, 1);
    if (plots.some(({ center }) => Math.abs(center.x - p.x) < 13 && Math.abs(center.z - p.z) < 13)) continue;
    const center = survey(column, taken, p);
    if (center) connect(center);
  }
  return plots;
}

export function planSettlements(land, count) {
  const villages = [], lots = [], works = new Map();
  const pave = (x, z, surface = 'path') => {
    const k = keyOf(x, z);
    const old = works.get(k);
    if (old?.surface || road(land.column(x, z))) return;
    works.set(k, { ...old, surface });
  };
  for (const hub of markets(land)) {
    if (villages.some(old => distance(old, hub) < 122)) continue;
    const village = villages.length, capital = village === 0;
    const plots = grow(land, hub, capital, Math.max(capital ? 1 : 3, count - lots.length));
    if (!capital && plots.length < 3) continue;
    villages.push(hub);
    square(hub.x, hub.z, capital ? 5 : 2, (x, z) => pave(x, z, 'cobble'));
    if (capital) {
      for (let x = 5; x < 7; x++) for (let z = -5; z < -3; z++) pave(x, z);
      for (let x = -1; x <= 0; x++) pave(x, 5);
    }
    for (const { path, ...lot } of plots) {
      if (lots.length >= count) break;
      lots.push({ ...lot, village });
      const { center, front } = lot;
      square(center.x, center.z, 6, (x, z) => {
        works.set(keyOf(x, z), { y: center.y });
      });
      for (let d = 5; d <= 7; d++) {
        const p = advance(center, front, d);
        square(p.x, p.z, 1, pave);
      }
      for (const p of path) square(p.x, p.z, 1, pave);
    }
    if (lots.length >= count) break;
  }

  function site(x, z) {
    x = Math.floor(x); z = Math.floor(z);
    const edit = works.get(keyOf(x, z));
    if (!edit) return land.column(x, z);
    return edit.site ??= { ...land.column(x, z), ...edit };
  }
  const reserved = (x, z) => works.has(keyOf(Math.floor(x), Math.floor(z)));
  // The deck can carry several roads. Reserve the strips outside its
  // edges so no later survey walks through the handrails or builds there.
  const bridges = [], rails = new Set();
  function crossing(bridge) {
    bridges.push(bridge);
    const { x, z, axis, width, length } = bridge;
    for (let i = -length / 2; i < length / 2; i++) {
      for (const j of [-width / 2 - 1, width / 2]) {
        rails.add(axis === 'x' ? keyOf(x + i, z + j) : keyOf(x + j, z + i));
      }
    }
  }
  crossing(land.brookBridge);
  const roads = connectMarkets(villages.map((v, i) => i ? v : { x: 0, z: 4 }), {
    column: land.column,
    read(x, z) {
      // Keep the fountain and harbour berths clear. The two approach
      // roads, like local lanes, are available to the next survey.
      if (x >= -2 && x < 2 && z >= -2 && z < 2) return;
      if (x >= -20 && x < -6 && z >= 36 && z < 55) return;
      const key = keyOf(x, z);
      if (rails.has(key)) return;
      const edit = works.get(key);
      if (edit?.y !== undefined && !edit.bridge) return;
      return edit ? site(x, z) : land.column(x, z);
    },
    pave({ x, z }) { square(x, z, 1, pave); },
    span(bridge) {
      crossing(bridge);
      const { x, y, z, axis, length } = bridge;
      const w = axis === 'x' ? length / 2 : 1, h = axis === 'z' ? length / 2 : 1;
      for (let i = x - w; i < x + w; i++) for (let j = z - h; j < z + h; j++) {
        const below = land.column(i, j);
        works.set(keyOf(i, j), { y, surface: 'plank', bridge, below });
      }
    },
  });
  return { villages, lots, roads, bridges, site, reserved };
}
