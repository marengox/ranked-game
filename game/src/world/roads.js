// Survey *after* plots and lanes. A route runs along grid lines: each point
// needs a two-by-two patch, so even diagonal stretches have a walkable width.
import { MinHeap } from '../game/min-heap.js';

const moves = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [-1, -1], [1, -1]];
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const paved = s => s === 'path' || s === 'cobble' || s === 'plank';

// The two rows at the near end are already dry. Jump to a matching pair
// on the other bank, never turning midstream or filling in a bay.
function crossing(start, dx, dz, read, patch) {
  let water, depth = 0, high = -Infinity;
  for (let i = 1; i <= 13; i++) {
    const x = start.x + dx * i + Math.min(0, dx);
    const z = start.z + dz * i + Math.min(0, dz);
    const a = read(x, z), b = read(x - Math.abs(dz), z - Math.abs(dx));
    if (!a || !b) return;
    const wetA = a.surface === 'water', wetB = b.surface === 'water';
    if (!wetA && !wetB) {
      if (depth < 2) return;
      const end = patch(start.x + dx * (i + 1), start.z + dz * (i + 1));
      if (!end?.cost) return;
      // Only the bank rows touching the deck set its height. A grid
      // point may sample the *back* row, or miss a low lane altogether.
      const u = start.x + Math.min(0, dx), v = start.z + Math.min(0, dz);
      const near = read(u, v), side = read(u - Math.abs(dz), v - Math.abs(dx));
      const low = Math.min(near.y, side.y, a.y, b.y);
      const y = Math.max(water + 0.5, high, near.y, side.y, a.y, b.y);
      if (y - water > 1 || y - low > 0.5) return;
      return { end, deck: { x: (start.x + end.x) / 2, z: (start.z + end.z) / 2,
        y, axis: dx ? 'x' : 'z', length: i - 1, width: 2 } };
    }
    if (paved(a.surface) || paved(b.surface)) return;
    water ??= wetA ? a.y : b.y;
    if ((wetA && a.y !== water) || (wetB && b.y !== water)) return;
    if (wetA && wetB) depth++;
    high = Math.max(high, a.y, b.y);
  }
}

function survey(start, goal, read, effort = 26) {
  const run = distance(start, goal);
  const margin = Math.max(30, Math.ceil(run * 0.45));
  const left = Math.min(start.x, goal.x) - margin, top = Math.min(start.z, goal.z) - margin;
  const width = Math.abs(start.x - goal.x) + 2 * margin;
  const height = Math.abs(start.z - goal.z) + 2 * margin;
  const nodes = new Array(width * height);
  function patch(x, z) {
    if (x < left || z < top || x >= left + width || z >= top + height) return;
    const k = x - left + (z - top) * width;
    if (nodes[k]) return nodes[k];
    const p = nodes[k] = { x, z, y: 0, cost: 0, best: Infinity, closed: false };
    let lo = Infinity, hi = -Infinity, price = 0, north, west;
    for (let u = x; u >= x - 1; u--) for (let v = z; v >= z - 1; v--) {
      const s = read(u, v);
      if (!s || s.surface === 'snow' || s.surface === 'water') return p;
      lo = Math.min(lo, s.y);
      hi = Math.max(hi, s.y);
      // Opposite corners can be three terraces apart on a hillside.
      // Crossing any shared edge must still take at most two terraces.
      if (hi - lo > 0.75) return p;
      if (u === x && v === z) p.y = s.y;
      else if (u === x) north = s.y;
      else if (v === z) west = s.y;
      else if (hi - lo > 0.5 && (Math.abs(p.y - north) > 0.5 || Math.abs(p.y - west) > 0.5
        || Math.abs(s.y - north) > 0.5 || Math.abs(s.y - west) > 0.5)) return p;
      price += paved(s.surface) ? 0.5 : s.surface === 'rock' ? 1.5 : s.surface === 'sand' || s.soil === 'peat' ? 1.25 : 1;
    }
    const relief = hi - lo;
    p.cost = price / 4 + relief + (relief > 0.5 ? 1.2 : 0);
    return p;
  }

  // Weighted A*: favour the heading toward the next market but let passes,
  // dry fields and cheaper stretches of existing track pull the route aside.
  const open = new MinHeap();
  function visit(p, g, prev, dir, deck) {
    p.best = g;
    const dx = Math.abs(p.x - goal.x), dz = Math.abs(p.z - goal.z);
    const estimate = Math.max(dx, dz) + (Math.SQRT2 - 1) * Math.min(dx, dz);
    open.push({ p, g, f: g + 1.38 * estimate, prev, dir, deck });
  }
  const first = patch(start.x, start.z);
  if (!first.cost) return;
  visit(first, 0);
  let budget = Math.ceil(run * effort);
  while (open.size && budget > 0) {
    const current = open.pop(), { p, g, dir } = current;
    if (p.closed) continue;
    p.closed = true;
    budget--;
    if (p.x === goal.x && p.z === goal.z) {
      // Keep a crossing attached to its landing until the route is final.
      // Joining two surveys can then discard a whole span, never half of one.
      const steps = [];
      for (let n = current; n; n = n.prev) steps.push({ x: n.p.x, z: n.p.z, deck: n.deck });
      return steps.reverse();
    }
    for (const move of moves) {
      const [dx, dz] = move;
      const q = patch(p.x + dx, p.z + dz);
      if (!q || q.closed) continue;
      const turn = dir && dir !== move ? 0.48 : 0;
      if (!q.cost) {
        if (dx && dz) continue;
        const span = crossing(p, dx, dz, read, patch);
        if (!span || span.end.closed) continue;
        const cost = g + 10 + span.deck.length * 2.8 + turn;
        if (cost < span.end.best) visit(span.end, cost, current, move, span.deck);
        continue;
      }
      const rise = Math.abs(q.y - p.y);
      if (rise > 0.5) continue;
      const cost = g + (dx && dz ? Math.SQRT2 : 1) * q.cost + rise * rise * 8 + turn;
      if (cost < q.best) visit(q, cost, current, move);
    }
  }
}

// Grow a rough catchment outwards from every market. Where two of them
// meet, retain the cheapest pass between them. This finds neighbours over
// land rather than across a gulf and avoids a full survey of every pair.
function passes(markets, column) {
  const stride = 12, border = 324;
  const xs = markets.map(p => p.x), zs = markets.map(p => p.z);
  const left = Math.min(...xs) - border, right = Math.max(...xs) + border;
  const top = Math.min(...zs) - border, bottom = Math.max(...zs) + border;
  const width = Math.ceil((right - left) / stride);
  const grid = new Array(width * Math.ceil((bottom - top) / stride));
  function sample(x, z) {
    if (x < left || x >= right || z < top || z >= bottom) return;
    const i = (x - left) / stride + (z - top) / stride * width;
    if (grid[i]) return grid[i];
    const { y, surface } = column(x, z);
    return grid[i] = { x, z, y, blocked: surface === 'water' || surface === 'snow', cost: Infinity };
  }
  const open = new MinHeap(), links = new Map();
  markets.forEach((m, index) => {
    const x = left + Math.round((m.x - left) / stride) * stride;
    const z = top + Math.round((m.z - top) / stride) * stride;
    const p = sample(x, z);
    p.blocked = false;
    p.cost = 0;
    open.push({ p, f: 0, index });
  });
  while (open.size) {
    const node = open.pop(), { p, f, index } = node;
    if (p.owner) continue;
    p.owner = node;
    for (const [dx, dz] of moves) {
      const q = sample(p.x + dx * stride, p.z + dz * stride);
      if (!q || q.blocked) continue;
      const cost = f + stride * (dx && dz ? Math.SQRT2 : 1) + 3 * Math.abs(q.y - p.y);
      if (cost < q.cost) {
        q.cost = cost;
        open.push({ p: q, f: cost, prev: node, index });
      } else if (q.owner && q.owner.index !== index) {
        const key = Math.min(index, q.owner.index) * markets.length + Math.max(index, q.owner.index);
        const total = cost + q.cost;
        if (total < (links.get(key)?.total ?? Infinity)) links.set(key, { a: node, b: q.owner, total });
      }
    }
  }
  // A whole channel can fall between two samples, or a narrow crossing
  // can disappear at this scale. Give adjacent markets a fine survey too.
  for (let i = 1; i < markets.length; i++) for (let j = 0; j < i; j++) {
    const d = distance(markets[i], markets[j]), key = j * markets.length + i;
    if (d <= 270 && !links.has(key)) links.set(key, { a: { index: i }, b: { index: j }, total: d * 1.5 });
  }
  return [...links.values()].sort((a, b) => a.total - b.total);
}

function detour(start, goal, a, b, read) {
  // The coarse pass is guidance, never pavement. Resurvey every stretch
  // on the real grid and publish nothing unless both ends actually join.
  const ridge = [];
  for (let n = a; n; n = n.prev) ridge.push(n.p);
  ridge.reverse();
  for (let n = b; n; n = n.prev) ridge.push(n.p);
  const steps = [], visited = new Map();
  const key = p => p.x + ',' + p.z;
  let last = start;
  for (const point of [...ridge, goal]) {
    if (point !== goal && (distance(last, point) < 68 || distance(point, goal) < 42)) continue;
    if (distance(last, point) > 185) return;
    const part = survey(last, point, read, 96);
    if (!part) continue;
    // If the next stretch backtracks to a better fork, drop the spur.
    for (const step of part) {
      const fork = visited.get(key(step));
      if (fork) {
        while (steps.at(-1) !== fork) visited.delete(key(steps.pop()));
      } else {
        steps.push(step);
        visited.set(key(step), step);
      }
    }
    last = point;
  }
  if (last === goal) return steps;
}

export function connectMarkets(markets, { column, read, pave, span }) {
  if (markets.length < 2) return [];
  const groups = markets.map((_, i) => i), roads = [];
  for (const { a, b, total } of passes(markets, column)) {
    const from = Math.max(a.index, b.index), to = Math.min(a.index, b.index);
    const old = groups[from], next = groups[to];
    if (old === next) continue;
    const start = markets[from], goal = markets[to];
    let route;
    if (total < distance(start, goal) * 2 && distance(start, goal) < 480) route = survey(start, goal, read);
    if (a.p) route ??= from === a.index ? detour(start, goal, a, b, read) : detour(start, goal, b, a, read);
    if (!route) continue;
    const path = [];
    for (const { x, z, deck } of route) {
      if (deck) {
        span(deck);
        const bank = path.at(-1);
        const dx = Math.sign(x - bank.x), dz = Math.sign(z - bank.z);
        for (let i = 1; i <= deck.length + 1; i++) path.push({ x: bank.x + dx * i, z: bank.z + dz * i });
      }
      pave({ x, z });
      path.push({ x, z });
    }
    roads.push({ from, to, path });
    for (let i = 0; i < groups.length; i++) if (groups[i] === old) groups[i] = next;
    if (roads.length === markets.length - 1) break;
  }
  return roads;
}
