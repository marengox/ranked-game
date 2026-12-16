// A routine is a function of the shared sun and the surveyed land. No AI
// ticks, player IDs or previous frame to catch up after a visit indoors.
import { findPath } from '../home/grid.js';

const HOUR = 3600, DAY = 24 * HOUR;
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const facing = (a, b) => Math.atan2(b.x - a.x, b.z - a.z);
const shifts = {
  guild: 7, tavern: 14, stable: 5, library: 9, market: 6, forge: 8, harbour: 4, fountain: 17,
};

// Keep searches local even when the far bank has no bridge. Use the same
// cell-centre pathfinder as Village input, but don't wade or climb a cliff.
function walks(district, venue) {
  const { clear, ground, height } = district;
  const dry = (x, z) => clear(x, z) && ground(x, z) !== 'water';
  function line(a, b) {
    const n = Math.ceil(distance(a, b) / 0.06);
    let y = height(a.x, a.z);
    for (let i = 1; i <= n; i++) {
      const x = a.x + (b.x - a.x) * i / n, z = a.z + (b.z - a.z) * i / n;
      const next = height(x, z);
      if (!dry(x, z) || Math.abs(next - y) > 0.5) return false;
      y = next;
    }
    return true;
  }
  // Diagonal neighbours test the same four edges repeatedly. Only survey
  // each stretch once; throw the cache away with this resident's planner.
  const edges = new Map();
  function stepOk(_, x, z, dx, dz) {
    const key = (2 * x + dx) + ',' + (2 * z + dz); // twice the edge midpoint
    if (!edges.has(key)) edges.set(key, line(
      { x: x + 0.5, z: z + 0.5 }, { x: x + 0.5 + dx, z: z + 0.5 + dz },
    ));
    return edges.get(key);
  }
  function centre(p, connect) {
    let best, d = Infinity;
    for (let x = Math.floor(p.x) - 1; x <= Math.floor(p.x) + 1; x++) {
      for (let z = Math.floor(p.z) - 1; z <= Math.floor(p.z) + 1; z++) {
        const at = { x: x + 0.5, z: z + 0.5 };
        const gap = distance(p, at);
        if (gap < d && dry(at.x, at.z) && (!connect || line(p, at))) {
          best = at;
          d = gap;
        }
      }
    }
    return best;
  }
  function route(from, goal) {
    const to = dry(goal.x, goal.z) ? goal : centre(goal);
    if (!to) return null;
    if (line(from, to)) return [from, to];
    const start = centre(from, true), end = centre(to, true);
    if (!start || !end) return null;
    // Seven cells either side leave room to skirt a home and its porch.
    const x0 = Math.min(start.x, end.x) - 7, x1 = Math.max(start.x, end.x) + 7;
    const z0 = Math.min(start.z, end.z) - 7, z1 = Math.max(start.z, end.z) + 7;
    const path = findPath({
      clear: (_, x, z) => dry(x, z),
      free: (_, x, z) => x + 0.5 >= x0 && x + 0.5 <= x1 && z + 0.5 >= z0 && z + 0.5 <= z1
        && Math.abs(x - venue.x) < 24 && Math.abs(z - venue.z) < 24 && dry(x + 0.5, z + 0.5),
      spaceAt: () => district,
      stepOk,
    }, 0, start, [Math.floor(end.x), Math.floor(end.z)]);
    if (!path) return null;
    const points = [from, start, ...path, to];
    // A diagonal or a straightened path must also pass the finer outdoor test.
    return points.every((p, i) => !i || line(points[i - 1], p)) ? points : null;
  }
  return { dry, route };
}

// Turns and speed follow path length, not the number of waypoints. Each
// outing ends back at its starting point, including at the change of shift.
function outing(points, phase, speed, yaw) {
  const legs = [];
  let duration = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], seconds = distance(a, b) / speed;
    if (seconds) legs.push({ a, b, start: duration, seconds, yaw: facing(a, b) });
    duration += seconds;
  }
  return function sample(elapsed, span, wait) {
    const returning = elapsed > span / 2;
    const t = (returning ? span - elapsed : elapsed) - wait;
    if (t < 0) return { ...points[0], yaw, phase };
    if (t >= duration) return { ...points.at(-1), yaw, phase };
    const leg = legs.find(l => t < l.start + l.seconds);
    const u = (t - leg.start) / leg.seconds;
    return {
      x: leg.a.x + (leg.b.x - leg.a.x) * u, z: leg.a.z + (leg.b.z - leg.a.z) * u,
      yaw: leg.yaw + (returning ? Math.PI : 0), phase: 'walk', to: returning ? 'work' : phase,
    };
  };
}

export function createRoutine(district, venue, sunLongitude = 0) {
  const { front, village, kind } = venue;
  const local = (side, out) => ({
    x: venue.x + front.z * side + front.x * out, z: venue.z - front.x * side + front.z * out,
  });
  const { route, dry } = walks(district, venue);
  const lamp = kind === 'fountain';
  const start = shifts[kind], yaw = Math.atan2(front.x, front.z);
  const right = local(1, 0.5);
  const work = [right, local(-1, 0.5), local(0, 0)].find(p => dry(p.x, p.z));
  if (!work) return null;
  const side = work === right ? 1 : -1;
  const hub = district.villages[village];
  const angle = start * 2.4;
  const meeting = { x: hub.x + Math.sin(angle) * 3, z: hub.z + Math.cos(angle) * 3 };
  const quay = kind === 'harbour';
  const breakSpot = quay ? { x: venue.x, z: venue.z - 13 }
    : distance(meeting, work) < 18 ? meeting : local(-3, 4);
  const porch = lamp ? local(0, -3) : quay ? local(-2, 1) : local(side * 2.9, 0);
  const rounds = route(work, lamp ? local(6, 0) : local(-side, 0.5)) ?? [work];
  const speed = 1.4 + start % 4 * 0.12;
  const duty = outing(rounds, 'work', speed, yaw);
  // Some squares lie across a steep bank. Take a stroll along the verge
  // instead, and try the other side of the porch when a neighbour abuts it.
  const stroll = route(work, breakSpot) ?? route(work, local(-1, 2.5)) ?? rounds;
  const home = route(work, porch) ?? route(work, local(-side * 2.9, 0)) ?? rounds;
  const leisure = outing(stroll, 'leisure', speed, facing(stroll.at(-1), hub));
  const rest = outing(home, 'rest', speed, yaw + 0.65);
  // Stagger openings. The tavern and the lamplighter keep late hours.
  const offset = start * HOUR + (start * 13 + village * 29) % 60;
  return ms => {
    const solar = ((ms / 1000 + sunLongitude * 240) % DAY + DAY) % DAY;
    const t = (solar - offset + DAY) % DAY;
    const hour = Math.floor(solar / HOUR);
    let pose;
    if (t >= 14 * HOUR) pose = rest(t - 14 * HOUR, 10 * HOUR, 0);
    else if (t >= 11 * HOUR || t >= 5 * HOUR && t < 6 * HOUR) pose = leisure(t % 120, 120, 0);
    else pose = duty(t % 60, 60, lamp ? 6 : 12);
    return { ...pose, hour };
  };
}
