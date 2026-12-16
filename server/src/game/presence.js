// One engine, one body per signed-in player. The single map is the authority for admission,
// visibility and expiry: a successful join replaces the old place and lease in one step.
import { randomUUID } from 'node:crypto';
import { defaultHome } from './shared/home.js';
import { homeSeats } from './home-seats.js';

const TTL = 15_000;
const VISITORS = 12;
const DELTA_THRESHOLD = 32;
const TRAVEL = new Set(['swim', 'boat', 'mount']);
const fail = (status, code, message) => Object.assign(new Error(message), { status, code });
const stale = () => fail(409, 'stale_lease', 'Another tab is playing');

function ownerOf(place) {
  const owner = typeof place === 'string' && /^home\/([a-z][a-z0-9_-]{0,31})$/.exec(place)?.[1];
  if (!owner && place !== 'village') throw fail(400, 'bad_place', 'Expected village or home/<player>');
  return owner;
}

function readPose(pose, owner) {
  const { x, z, yaw, mode, level, travel, activity } = pose ?? {};
  // Only a Home has a bounded floor. A legitimate estate gate can already
  // be thousands of cells from the square, before heading into the wild.
  const limit = owner ? 64 : Number.MAX_SAFE_INTEGER;
  if (![x, z, yaw].every(Number.isFinite) || Math.abs(x) > limit || Math.abs(z) > limit || (mode !== 'idle' && mode !== 'walk')) {
    throw fail(400, 'bad_pose', 'Expected a bounded position, a finite yaw and idle or walk');
  }
  const result = { x, z, yaw: Math.atan2(Math.sin(yaw), Math.cos(yaw)), mode };
  if (owner) {
    if (level !== undefined) {
      if (!Number.isInteger(level) || level < 0 || level > 7) throw fail(400, 'bad_pose', 'Expected a Home level from 0 to 7');
      result.level = level;
    }
  } else {
    if (travel !== undefined) {
      if (!TRAVEL.has(travel)) throw fail(400, 'bad_pose', 'Expected swim, boat or mount');
      result.travel = travel;
    }
    if (activity !== undefined) {
      if (typeof activity !== 'string' || !/^[a-z][a-z0-9-]{0,31}$/.test(activity)) throw fail(400, 'bad_pose', 'Expected an activity id');
      result.activity = activity;
    }
  }
  return result;
}

export function createPresence({ now = Date.now, isPlayer, readHome }) {
  const bodies = new Map(), joining = new Map();
  // Keep only the latest lease ID after expiry/leave. An old tab waking after its
  // replacement has gone must still be superseded. A process restart forgets all leases.
  const latest = new Map();
  let sweep;

  // Village deltas index the last full peer list, in Map order minus self.
  // A change to membership invalidates all indices. A missed move needs no
  // history: send each changed body's latest pose since the client's revision.
  let revision = 0, rosterRevision = 0;
  function rosterChanged() {
    rosterRevision = ++revision;
  }
  function remove(body) {
    if (!body.owner) rosterChanged();
    bodies.delete(body.id);
  }

  // Only committed geometry is cached. A cushion belongs to its live body, not a
  // separate reservation that would need cleaning up on leave, takeover or expiry.
  const layouts = new Map();

  function seated({ key, x, z, yaw, level }) {
    const pose = { x, z, yaw, mode: 'idle', seat: key };
    if (level) pose.level = level;
    return pose;
  }

  function homeChanged(owner, { home, version }) {
    if (layouts.get(owner)?.version >= version) return;
    const seats = homeSeats(home);
    layouts.set(owner, { version, seats });
    for (const body of bodies.values()) {
      if (body.owner !== owner || !body.pose.seat) continue;
      const seat = seats.get(body.pose.seat);
      if (seat) body.pose = seated(seat);
      else delete body.pose.seat;
    }
  }

  async function prepareHome(id, owner) {
    if (owner !== id && !await isPlayer(owner)) throw fail(404, 'no_home', 'No such home');
    if (layouts.has(owner)) return;
    const saved = await readHome?.(owner);
    homeChanged(owner, saved ?? { home: defaultHome(), version: 0 });
  }

  function withSeat(id, owner, pose, key, { lease, resume }) {
    if (!owner || pose.mode !== 'idle' || !key) return pose;
    const seat = layouts.get(owner).seats.get(key);
    if (!seat) return pose;
    const prior = bodies.get(id);
    if (prior?.owner === owner && prior.lease === (lease ?? resume) && prior.pose.seat === key) return prior.pose;

    if ((pose.level ?? 0) !== seat.level) return pose;
    // After expiry a reconnect can already be on the cushion, but has no claim.
    const [cx, cz] = seat.approach;
    const arrived = Math.floor(pose.x) === cx && Math.floor(pose.z) === cz;
    if (!arrived && !(resume && pose.x === seat.x && pose.z === seat.z)) return pose;
    for (const other of bodies.values()) {
      if (other.id !== id && other.owner === owner && other.pose.seat === key) {
        return arrived ? pose : { ...pose, x: cx + 0.5, z: cz + 0.5 };
      }
    }
    return seated(seat);
  }

  function expire(at) {
    for (const body of bodies.values()) if (body.until <= at) remove(body);
  }
  // Requests also expire bodies at their exact deadline, even if the sweep hasn't run yet.
  function scheduleSweep() {
    sweep = setTimeout(() => {
      expire(+now());
      sweep = null;
      if (bodies.size) scheduleSweep();
    }, TTL).unref();
  }

  function delta({ id, place, lease }, since) {
    const changes = [];
    if (since !== revision) {
      let index = 0;
      for (const other of bodies.values()) {
        if (other.place !== place || other.id === id) continue;
        if (other.changedAt > since) {
          const { x, z, yaw, mode, travel, activity } = other.pose;
          const row = [index, x, z, yaw, mode];
          if (travel || activity) row.push(travel ?? null);
          if (activity) row.push(activity);
          changes.push(row);
        }
        index++;
      }
    }
    return { ok: true, lease, place, revision, changes };
  }

  function snapshot(body, since) {
    const { id, lease, place, owner, pose } = body;
    if (!owner && Number.isSafeInteger(since) && since >= rosterRevision && since <= revision) return delta(body, since);
    const peers = [];
    for (const other of bodies.values()) {
      if (other.place === place && other.id !== id) peers.push({ id: other.id, ...other.pose });
    }
    const result = { ok: true, lease, place, peers };
    if (owner) {
      result.ownerOnline = bodies.has(owner);
      result.seat = pose.seat ?? null;
    } else if (peers.length >= DELTA_THRESHOLD) {
      result.revision = revision;
    }
    return result;
  }

  function checkCapacity(id, place, owner) {
    if (!owner || owner === id) return;
    let visitors = 0;
    for (const other of bodies.values()) {
      if (other.id === owner || other.id === id) continue;
      if (other.place === place || other.reserved?.place === place) visitors++;
    }
    if (visitors >= VISITORS) throw fail(409, 'home_full', 'This home already has twelve visitors');
  }

  function current(id, lease, seq) {
    if (latest.has(id) && latest.get(id) !== lease) throw stale();
    const body = bodies.get(id);
    if (!body) throw fail(410, 'expired', 'Presence expired');
    if (seq !== undefined && seq <= body.seq) throw fail(409, 'stale_move', 'Move already superseded');
    return body;
  }

  // Hold a destination on the existing lease. Until a subsequent move confirms
  // the place, peers still see the original body and its visitor slot stays held.
  // An ordinary move cancels the hold. Leave, expiry and takeover drop both.
  async function transfer(id, { lease, seq, place, pose }) {
    const owner = ownerOf(place);
    readPose(pose, owner);
    if (owner) await prepareHome(id, owner);
    const at = +now();
    expire(at);
    const body = current(id, lease, seq);
    checkCapacity(id, place, owner);
    body.reserved = { place, owner };
    body.seq = seq;
    body.until = at + TTL;
    return owner ? { ok: true, lease, place, seat: null } : { ok: true, lease, place };
  }

  async function join(id, { place, pose, resume }) {
    const owner = ownerOf(place);
    const initial = readPose(pose, owner);
    // A return can beat its own leave. Rotate only that same lease, never
    // replace a newer tab (even when the newer tab has also left).
    if (resume !== undefined) {
      if (typeof resume !== 'string' || !resume) throw fail(400, 'bad_lease', 'Expected a lease to resume');
      if (joining.has(id) || (latest.has(id) && latest.get(id) !== resume)) throw stale();
    }
    const lease = randomUUID();
    joining.set(id, lease);
    try {
      if (owner) await prepareHome(id, owner);
      // A newer join could have completed during admission. No awaits after this point.
      if (joining.get(id) !== lease) throw stale();
      const at = +now();
      expire(at);
      checkCapacity(id, place, owner);
      const accepted = withSeat(id, owner, initial, pose.seat, { resume });
      const body = { id, place, owner, lease, pose: accepted, seq: 0, until: at + TTL };
      if (!owner || bodies.get(id)?.place === 'village') rosterChanged();
      bodies.set(id, body);
      latest.set(id, lease);
      if (!sweep) scheduleSweep();
      return snapshot(body);
    } finally {
      if (joining.get(id) === lease) joining.delete(id);
    }
  }

  async function update(id, intent) {
    const at = +now();
    expire(at);
    const { type, lease, seq, pose } = intent ?? {};
    if (type === 'join') return join(id, intent);
    if (type !== 'move' && type !== 'leave' && type !== 'transfer') throw fail(400, 'bad_intent', 'Expected join, transfer, move or leave');
    if (type === 'leave') {
      remove(current(id, lease));
      return { ok: true };
    }
    if (!Number.isSafeInteger(seq) || seq < 1) throw fail(400, 'bad_seq', 'Expected a positive move sequence');
    const body = current(id, lease, seq);
    if (type === 'transfer') return transfer(id, intent);
    const place = intent.place ?? body.place;
    const target = place === body.place ? body : body.reserved;
    if (target?.place !== place) throw fail(409, 'stale_move', 'Destination is not reserved');
    const next = withSeat(id, target.owner, readPose(pose, target.owner), pose.seat, body);
    const prior = body.pose;
    if (body.place !== place && (!target.owner || !body.owner)) rosterChanged();
    else if (!target.owner && (prior.x !== next.x || prior.z !== next.z || prior.yaw !== next.yaw ||
        prior.mode !== next.mode || prior.travel !== next.travel || prior.activity !== next.activity)) {
      body.changedAt = ++revision;
    }
    body.pose = next;
    body.place = place;
    body.owner = target.owner;
    body.reserved = null;
    body.seq = seq;
    body.until = at + TTL;
    return snapshot(body, intent.since);
  }

  return {
    update,
    homeChanged,
    close() { clearTimeout(sweep); sweep = null; bodies.clear(); joining.clear(); latest.clear(); layouts.clear(); },
  };
}
