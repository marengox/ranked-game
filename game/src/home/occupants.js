// One visible character per player. A parked resident uses a cushion, never a
// navigation cell. Remote walkers interpolate only as far as their last sample.
import { levelY, ownerSpot } from './grid.js';
import { playClip, seatHeight } from './controller.js';

export function createOccupants({ world, owner, me, make }) {
  const mine = me ? make(me) : null;
  const remote = new Map();
  let resident, occupied;
  // The editor can replace world.home and world.seats on every pointer move.
  // Only reconcile switches the floor under a visitor or parked resident.
  let home = world.home, seats = world.seats;

  function reconcile(mySeat) {
    home = world.home;
    seats = world.seats;
    for (const actor of remote.values()) if (actor.target.seat) follow(actor, actor.target);
    park(mySeat);
  }

  function park(mySeat) {
    occupied = null;
    if (!resident) return;
    const spot = ownerSpot(home, seats.filter(s => s.key !== mySeat?.key && !taken(s)));
    if (!spot) { resident.set(-100, 0, -100); return; }
    resident.set(spot.x, levelY(spot.seat?.level ?? 0), spot.z, spot.yaw);
    occupied = spot.seat?.key;
    playClip(resident, spot.seat ? 'sit' : 'idle', spot.seat && { seat: seatHeight(spot.seat) });
  }

  function taken(seat) {
    for (const { target } of remote.values()) if (target.seat === seat.key) return true;
    return false;
  }

  function follow(actor, pose) {
    actor.target = pose;
    const seat = pose.seat && seats.find(s => s.key === pose.seat && s.approach);
    const level = seat?.level ?? pose.level ?? 0;
    if (seat) {
      // A layout and a presence snapshot can arrive in either order. The key
      // follows the chair we actually show, not the previous network position.
      actor.x = seat.x; actor.z = seat.z; actor.yaw = seat.yaw;
      actor.remaining = 0;
      actor.avatar.set(seat.x, levelY(level), seat.z, seat.yaw);
      playClip(actor.avatar, 'sit', { seat: seatHeight(seat) });
    } else {
      if (actor.level !== level) {
        actor.x = pose.x; actor.z = pose.z; actor.yaw = pose.yaw;
        actor.avatar.set(pose.x, levelY(level), pose.z, pose.yaw);
      }
      actor.remaining = 0.15;
      playClip(actor.avatar, pose.mode === 'walk' ? 'walk' : 'idle', { speed: 2.5 });
    }
    actor.level = level;
  }

  function setPeers(peers, ownerOnline, mySeat) {
    const next = new Map(peers.filter(p => p.id !== me).map(p => [p.id, p]));
    const parked = me !== owner && !ownerOnline && !next.has(owner);
    if (resident && !parked) { resident.remove(); resident = null; occupied = null; }
    for (const [id, actor] of remote) if (!next.has(id)) {
      actor.avatar.remove();
      remote.delete(id);
    }
    for (const [id, pose] of next) {
      let actor = remote.get(id);
      if (!actor) {
        const avatar = make(id);
        if (!avatar) continue;
        actor = { avatar };
        remote.set(id, actor);
      }
      follow(actor, pose);
    }
    if (parked && !resident) { resident = make(owner); park(mySeat); }
    else if (resident && occupied && (occupied === mySeat?.key || taken({ key: occupied }))) park(mySeat);
  }

  function update(dt) {
    for (const a of remote.values()) {
      if (!a.remaining) continue;
      const k = Math.min(1, dt / a.remaining), turn = a.target.yaw - a.yaw;
      a.x += (a.target.x - a.x) * k;
      a.z += (a.target.z - a.z) * k;
      a.yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * k;
      a.remaining = Math.max(0, a.remaining - dt);
      a.avatar.set(a.x, levelY(a.level), a.z, a.yaw);
    }
  }
  return { mine, setPeers, update, reconcile, canSit: seat => seat.key !== occupied && !taken(seat) };
}
