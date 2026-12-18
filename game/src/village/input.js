// Outdoor movement in cells. The district owns the whole walkable surface, never the actors on it.
import { Raycaster, Vector3 } from 'three';
import { createMobility } from '../world/mobility.js';
import { findPath, moveDisc, rayPlaneY } from '../home/grid.js';

const SPEED = 4, STEP = 0.06;
const MOVE = new Set(['w', 's', 'a', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright']);
const distance = (a, b) => Math.hypot(b.x - a.x, b.z - a.z);

function clearSegment(district, a, b) {
  const n = Math.max(1, Math.ceil(distance(a, b) / STEP));
  for (let i = 1; i <= n; i++) {
    if (!district.clear(a.x + (b.x - a.x) * i / n, a.z + (b.z - a.z) * i / n)) return false;
  }
  return true;
}

// Adapt Home's A* and disc slide to a single outdoor level. Check edges too: two legal
// cell centres may straddle a porch rail. Ground taps are continuous, not cell centres.
function outdoors(district) {
  return {
    free: (_, x, z) => district.clear(x + 0.5, z + 0.5),
    clear: (_, x, z) => district.clear(x, z),
    spaceAt: () => district,
    stepOk(_, x, z, dx, dz) {
      return clearSegment(district, { x: x + 0.5, z: z + 0.5 }, { x: x + dx + 0.5, z: z + dz + 0.5 });
    },
  };
}

// A legal point beside a trunk can be in a cell whose centre is blocked. Join A*
// at a visible centre on the same side, without snapping the player to it.
function connection(district, point) {
  const cx = Math.floor(point.x), cz = Math.floor(point.z);
  let best = null;
  for (let x = cx - 1; x <= cx + 1; x++) for (let z = cz - 1; z <= cz + 1; z++) {
    const p = { x: x + 0.5, z: z + 0.5 };
    if ((!best || distance(point, p) < distance(point, best)) && clearSegment(district, point, p)) best = p;
  }
  return best;
}

function route(district, nav, from, to) {
  if (!district.clear(to.x, to.z)) return null;
  if (clearSegment(district, from, to)) return [to];
  const start = connection(district, from), end = connection(district, to);
  if (!start || !end) return null;
  const path = findPath(nav, 0, start, [Math.floor(end.x), Math.floor(end.z)]);
  if (!path) return null;
  if (!clearSegment(district, from, path[0])) path.unshift(start);
  if (clearSegment(district, path.at(-2) ?? from, to)) path.pop();
  path.push(to);
  return path;
}

const SOUTH = { x: 0, z: 1 };
const along = (front, x, z) => front.x * x + front.z * z;
const across = (front, x, z) => front.z * x - front.x * z;

// Distance along the ray to the facade, one cell behind the landing.
// Only a camera in front of a house looking towards it can select it.
function facade({ door, front = SOUTH }, { origin, direction }) {
  const toward = -along(front, direction.x, direction.z);
  const depth = along(front, origin.x - door.x, origin.z - door.z) + 1;
  return toward > 0 && depth > 0 ? depth / toward : Infinity;
}

function doorway(district, ray, limit, canPickHome) {
  // An open door may leave a gap between meshes. Pick the nearest opening
  // in front of the terrain or any intervening scenery.
  const { origin, direction } = ray;
  let nearest;
  for (const home of district.homes) {
    const t = facade(home, ray);
    if (t >= limit || canPickHome?.(home.id) === false) continue;
    const { door, center, front = SOUTH } = home;
    const y = origin.y + direction.y * t - (center?.y ?? 0);
    const side = across(front, origin.x + direction.x * t - door.x, origin.z + direction.z * t - door.z);
    if (y >= 0 && y <= 2 && Math.abs(side) <= 1) {
      nearest = home;
      limit = t;
    }
  }
  return nearest;
}

export function createVillageInput({ canvas, camera, district, spawn, fromHome, art, pickGround, onEnter, onEnterHall, onExit, life, notify }) {
  const keys = canvas.ownerDocument.defaultView, held = new Set();
  const mobility = createMobility({ district, notify });
  const nav = outdoors(mobility), raycaster = new Raycaster(), forward = new Vector3();
  const returning = district.homes.find(h => h.id === fromHome);
  const start = returning?.gate ?? spawn;
  let { x, z, yaw = district.spawn.yaw } = start && district.clear(start.x, start.z) ? start : district.spawn;
  let path = [], pending = null, crossing = null;
  const rides = { mount: { hint: 'Dismount' }, boat: { hint: 'Leave skiff' } };
  if (returning) cross(returning, true);

  function cancel() { path = []; pending = null; }
  function stop() { cancel(); held.clear(); }

  function nearby() {
    const ride = rides[mobility.travel(x, z)];
    if (ride || life?.running) return ride ?? null;
    return nearbyHome() ?? life?.nearby({ x, z }) ?? null;
  }

  function nearbyHome() {
    const pos = { x, z };
    // The front walk runs from the gate to the doorstep. No prompt through a side rail.
    return district.homes.find(({ gate, door, front = SOUTH }) =>
      Math.abs(across(front, x - gate.x, z - gate.z)) <= 1 &&
      along(front, x - gate.x, z - gate.z) <= 1 && along(front, x - door.x, z - door.z) >= -1 &&
      clearSegment(district, pos, gate) && clearSegment(district, pos, door)) ?? null;
  }

  // The landing and gate are legal presence positions. Only the local
  // animation crosses the wall while navigation prepares the other room.
  function cross(home, outward) {
    mobility.reset();
    life?.cancel();
    const { id, door, gate, front = SOUTH } = home;
    const recess = 1.45;
    const duration = outward ? (distance(door, gate) + recess) / SPEED : 0.73;
    const pose = { ...door, yaw: outward ? Math.atan2(front.x, front.z) : gate.yaw, mode: 'walk' };
    function place(offset) {
      pose.x = door.x + front.x * offset;
      pose.z = door.z + front.z * offset;
    }
    if (outward) place(-recess);
    else yaw = pose.yaw;
    let time = 0;
    crossing = {
      id, pose, open: outward ? 1 : 0,
      step(dt) {
        if (time >= duration) return;
        time = Math.min(duration, time + dt);
        if (outward) {
          const offset = SPEED * time - recess;
          place(offset);
          this.open = 1 - Math.min(1, Math.max(0, offset / 1.8));
          if (time === duration) { yaw = pose.yaw; crossing = null; }
        } else {
          this.open = Math.min(1, time / 0.38);
          place(-recess * Math.max(0, (time - 0.24) / (duration - 0.24)));
          if (time === duration) { pose.mode = 'idle'; onEnter(id); }
        }
      },
    };
  }

  function approach(home) {
    if (!clearSegment(district, home.gate, home.door)) return;
    const walk = nearbyHome() === home ? [] : route(district, nav, { x, z }, home.gate);
    if (!walk) return;
    path = [...walk, home.door];
    pending = home;
  }

  function enterHall(venue) {
    if (onEnterHall) onEnterHall(venue);
    else life?.use(venue);
  }

  function enter() {
    if (crossing || life?.busy) return;
    const target = nearby();
    if (!target) return;
    stop();
    if (mobility.dismount()) return;
    if (target.door && !target.enterable) approach(target);
    else if (target.enterable) enterHall(target);
    else life.use(target);
  }

  function place(point) {
    stop();
    x = point.x;
    z = point.z;
    yaw = point.yaw ?? yaw;
    return true;
  }

  function travelTo(point) {
    if (crossing || !district.clear(point.x, point.z) || district.ground?.(point.x, point.z) === 'water') return false;
    life?.cancel();
    mobility.reset();
    return place(point);
  }

  // A resident is a moving target. Never substitute the closest counter or
  // keeper when a walk finishes. An inspected monument has a solid centre.
  function interact(target) {
    if (!life.running && distance({ x, z }, target) <= target.radius) {
      stop();
      if (target.enterable) enterHall(target);
      else life.use(target);
      return;
    }
    const to = target.landing ?? { x: target.x, z: target.z };
    const walk = route(district, nav, { x, z }, to);
    if (!walk) { notify?.('Move closer to interact.'); return; }
    path = walk;
    pending = life.running ? null : target;
  }

  function tap({ clientX, clientY, button }) {
    if (button !== 0 || crossing || life?.busy) return;
    cancel();
    if (held.size) return;
    const rect = canvas.getBoundingClientRect();
    raycaster.setFromCamera({
      x: 2 * (clientX - rect.left) / rect.width - 1,
      y: 1 - 2 * (clientY - rect.top) / rect.height,
    }, camera);
    // A previous tap's terrain may be much nearer. A miss is sky, not a y=0 destination.
    raycaster.far = Infinity;
    const { origin, direction } = raycaster.ray;
    const point = pickGround ? pickGround(raycaster) : rayPlaneY(origin, direction, 0);
    raycaster.far = point?.t ?? camera.far;
    const hit = art && raycaster.intersectObject(art)[0];
    if (life) {
      raycaster.far = hit?.distance ?? raycaster.far;
      const picked = raycaster.intersectObjects(life.roots)[0];
      for (let obj = picked?.object; obj; obj = obj.parent) {
        const id = obj.userData.interactionId;
        if (!id) continue;
        const target = life.target(id);
        if (target && (!life.running || target.id === 'guild')) return interact(target);
        break;
      }
    }
    const id = hit?.object.userData.homeId;
    if (id != null) {
      // The back wall blocks the ground but isn't a front door.
      const home = district.homes.find(h => h.id === id);
      if (home && facade(home, raycaster.ray) < Infinity) approach(home);
      return;
    }
    if (!point) return;
    const home = doorway(district, raycaster.ray, hit?.distance ?? point.t, art?.userData.canPickHome);
    if (home) approach(home);
    else path = route(district, nav, { x, z }, point) ?? [];
  }

  function keyDown(e) {
    if (life?.busy || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey ||
        e.target?.closest?.('input, textarea, select, [contenteditable], dialog, [role="dialog"]')) return;
    const key = e.key.toLowerCase();
    if (crossing && key !== 'escape') return;
    if (MOVE.has(key)) {
      e.preventDefault();
      cancel();
      held.add(key);
    } else if (!e.repeat && key === 'e') enter();
    else if (!e.repeat && life && (key === 'm' || key === 'j')) {
      e.preventDefault();
      stop();
      life.open(key === 'm' ? 'map' : 'journal');
    } else if (!e.repeat && key === 'escape') {
      stop();
      if (!life?.cancel()) onExit();
    }
  }
  const keyUp = (e) => held.delete(e.key.toLowerCase());
  const down = (letter, arrow) => held.has(letter) || held.has(arrow);

  function update(dt) {
    if (crossing) {
      crossing.step(Math.min(dt, 0.1));
      return { x, z, yaw, mode: 'idle' };
    }
    const beforeX = x, beforeZ = z;
    if (life?.busy) stop();
    let budget = mobility.speed(x, z) * Math.min(dt, 0.1);
    if (held.size) {
      const right = down('d', 'arrowright') - down('a', 'arrowleft');
      const ahead = down('w', 'arrowup') - down('s', 'arrowdown');
      camera.getWorldDirection(forward);
      forward.setY(0).normalize();
      const length = Math.hypot(right, ahead);
      const dx = forward.x * ahead - forward.z * right, dz = forward.z * ahead + forward.x * right;
      while (length && budget > 0) {
        const step = Math.min(budget, STEP);
        ({ x, z } = moveDisc(nav, 0, { x, z }, dx * step / length, dz * step / length));
        mobility.travel(x, z);
        budget -= step;
      }
    }
    while (path.length && budget > 0) {
      const next = path[0], d = distance({ x, z }, next);
      const step = Math.min(budget, STEP, d);
      const nx = step === d ? next.x : x + (next.x - x) * step / d;
      const nz = step === d ? next.z : z + (next.z - z) * step / d;
      if (!district.clear(nx, nz)) { cancel(); break; }
      x = nx; z = nz;
      mobility.travel(x, z);
      budget -= step;
      if (step === d) path.shift();
    }
    const moved = x !== beforeX || z !== beforeZ;
    if (moved) yaw = Math.atan2(x - beforeX, z - beforeZ);
    if (!path.length && pending) {
      const target = pending;
      cancel();
      if (target.door && !target.enterable) {
        if (nearbyHome() === target) cross(target, false);
      } else if (distance({ x, z }, target) <= target.radius && life.target(target.id) === target) {
        if (target.enterable) enterHall(target);
        else life.use(target);
      } else notify?.('Move closer to interact.');
    }
    const pose = { x, z, yaw, mode: moved ? 'walk' : 'idle' };
    const travel = mobility.travel(x, z);
    if (travel) pose.travel = travel;
    return pose;
  }

  const listeners = [
    [keys, 'keydown', keyDown], [keys, 'keyup', keyUp], [keys, 'blur', stop],
  ];
  for (const [target, type, fn] of listeners) target.addEventListener(type, fn);

  function dispose() {
    stop();
    for (const [target, type, fn] of listeners) target.removeEventListener(type, fn);
  }
  return {
    update, nearby, enter, tap, stop, dispose, travelTo,
    ride() {
      stop();
      return mobility.ride(x, z);
    },
    launchBoat(venue) {
      const berth = mobility.launchBoat(venue);
      return !!berth && place(berth);
    },
    get crossing() { return crossing; },
    cancelExit() { crossing = null; },
  };
}
