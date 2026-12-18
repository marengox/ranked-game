// The player controller: your character walking around the home. Click-to-move (A* on the grid), WASD / arrows relative to
// the camera, sitting on seats, the guestbook lectern and the front door. OWNER: home-world worker.
//
//   const ctl = createController({ world, avatar, start: { x, z, yaw, level }, canSit, sharedSeats, onGuestbook, onUse, onHover, onExit, reducedMotion })
//     canSit(seat)   false if another occupant holds seat.key (checked at tap, arrival, grant and rebind)
//     sharedSeats    wait beside the cushion until resolveSeat grants the request (default false)
//     onUse({ kind: 'stand' | 'trophy', uid, obj })   called once the character has walked up to an armor stand or a trophy (like the lectern's onGuestbook)
//     onHover(info | null)   info = { kind: 'seat' | 'lectern' | 'stand' | 'trophy' | 'door' | 'passage' | 'stairs', stair?, uid?, obj?, def?, x, y }: what the pointer is over that a click
//                            would use (the highlight and the pointer cursor are set here; the label is the host's)
//   ctl.update(dt)                      called every frame by index.js (world.onFrame)
//   ctl.tap({ clientX, clientY })       a click on the canvas: walk, sit, or use what is under it
//   ctl.hover(clientX, clientY)         pointer move: cursor and highlight for what can be used
//   ctl.setPaused(bool)                 edit mode: no keys, no clicks; whatever is under way is dropped
//   ctl.reconcile()                     after applying a layout (not a preview); false if no safe landing on this floor
//   ctl.resolveSeat(key, accepted)      answer the current request, or revoke a held seat with false
//   ctl.cancelExit()                    resume after a failed departure; false if the doorway has no safe landing
//   ctl.teleport(x, z)                  put the character down
//   ctl.state() -> { mode, x, z, yaw, level, seat, seatRequest }   seatRequest is a key only while waiting, otherwise null
//                                      mode: 'idle' | 'walk' | 'sitting' | 'sit-down' | 'stand-up'
//   ctl.dispose()
// avatar is what world.addCharacter returned. The walk and sit clips are played when the character has them (rig-ext) and
// fall back to idle when it does not.
import { findPath, nearestFree, spawnOf, moveDisc, PLAYER_RADIUS, levelY } from './grid.js';
import { sampleClimbPath } from '../game/stairs.js';
import { furnitureById } from '../game/furniture.js';
import { VOXEL } from '../voxel/contract.js';

const SPEED = 2.5;        // cells per second
const TURN = 11;          // radians per second
const SIT_TIME = 0.4, STAND_TIME = 0.35;
const STAND_DELAY = 0.4;  // the stand-up clip eases the body up before the root moves off the seat
const KEYS = { w: [0, 1], arrowup: [0, 1], s: [0, -1], arrowdown: [0, -1], d: [1, 0], arrowright: [1, 0], a: [-1, 0], arrowleft: [-1, 0] };

// A sitter's root stays at floor height on the seat's x / z, facing seat.yaw; the 'sit' clip is told the seat surface height
// (voxels above the floor) and lowers the body onto it.
export const sitRoot = (seat) => ({ x: seat.x, y: levelY(seat.level ?? 0), z: seat.z });
// seat.y is where the hips go (the art's seat.at: the seat surface + 4 voxels); the clip wants the surface height in voxels.
export const seatHeight = (seat) => (seat.y - levelY(seat.level ?? 0)) / VOXEL - 4;

const wrap = (d) => ((d + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
const turnTo = (from, to, max) => from + Math.max(-max, Math.min(max, wrap(to - from)));
const ease = (k) => k * k * (3 - 2 * k);

// Play a clip, once per change (walk is told its speed every frame). opts: walk { speed }, sit { seat }. A clip the character
// does not have falls back to idle.
export function playClip(avatar, name, opts) {
  if (avatar.clip === name && name !== 'walk') return;
  avatar.clip = name;
  try {
    const p = avatar.character.play(name, opts);
    p?.catch?.(() => { if (name !== 'idle' && avatar.clip === name) avatar.character.play('idle')?.catch?.(() => {}); });
  } catch { avatar.character.play('idle')?.catch?.(() => {}); }
}

// What a click on an object does, besides walking up to it: seats sit, the lectern opens the guestbook, stands and trophies open their card.
export const useKind = (obj, def) => (def?.special === 'guestbook' ? 'lectern' : def?.seat ? 'seat' : obj?.kind === 'stand' ? 'stand' : obj?.kind === 'trophy' ? 'trophy' : null);

export function createController({ world, avatar, start, canSit = () => true, sharedSeats = false, onGuestbook = () => {}, onUse = () => {}, onHover = () => {}, onExit = () => {}, onBlocked = () => {}, reducedMotion = false }) {
  let level = start.level ?? 0, height = levelY(level);
  let x = start.x, z = start.z, yaw = start.yaw ?? 0, mode = 'idle', paused = false, seat = null, waiting = null, exitDoor = null, disposed = false;
  let path = [], pending = null, tween = null, stuck = 0, hoverUid = null, stranded = false;
  const held = new Set();

  const apply = () => avatar.set(x, height, z, yaw, level);
  world.setLevel?.(level);
  apply();
  const nav = () => world.nav;
  const blocked = (reason, extra) => { onBlocked({ reason, ...extra }); world.emit('walkBlocked', { reason, ...extra }); };

  // ---- keyboard ----
  const typing = (e) => e.target?.closest?.('input, textarea, select, [contenteditable="true"], dialog, [role="dialog"]');
  const onKeyDown = (e) => {
    if (paused || stranded || exitDoor || typing(e) || e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key.toLowerCase();
    const stair = k === 'e' && nearbyStair();
    if (stair || (k === 'e' && tween?.kind === 'stairs')) {
      e.preventDefault(); // the camera otherwise treats E as orbit
      if (!e.repeat && stair) useStair(stair);
    } else if (KEYS[k]) {
      if (!e.repeat) { waiting = null; held.add(k); }
      e.preventDefault();
    } else if (k === 'escape') {
      waiting = null;
      if (seat) standUp();
      else if (sharedSeats && pending?.kind === 'sit') cancel();
    }
  };
  const onKeyUp = (e) => held.delete(e.key.toLowerCase());
  const onBlur = () => held.clear();
  addEventListener('keydown', onKeyDown, true);
  addEventListener('keyup', onKeyUp);
  addEventListener('blur', onBlur);

  // ---- sitting ----
  const currentSeat = (key) => world.seats.find((s) => s.key === key && s.level === level);
  function departure(s) {
    if (!s?.approach) return null;
    const [cx, cz] = s.approach, px = cx + 0.5, pz = cz + 0.5;
    return nav().canLand(level, px, pz) ? { x: px, z: pz } : null;
  }
  function standUp(then) {
    if (!seat || mode === 'stand-up') return;
    const ap = departure(currentSeat(seat.key));
    if (!ap) { if (reconcile()) then?.(); return; }
    tween = { kind: 'stand', t: -(reducedMotion ? 0 : STAND_DELAY), dur: reducedMotion ? 0.01 : STAND_TIME, from: { x, z }, to: ap, then };
    mode = 'stand-up';
    playClip(avatar, 'idle');
  }
  function available(s) {
    if (canSit(s)) return true;
    blocked('seat-occupied', { seat: s });
    return false;
  }
  function requestSeat(s) {
    if (!sharedSeats) return sitDown(s);
    waiting = s;
    mode = 'idle';
    playClip(avatar, 'idle');
  }
  function resolveSeat(key, accepted) {
    if (!sharedSeats || disposed) return;
    if (waiting && waiting.key === key) {
      const s = waiting;
      waiting = null;
      if (currentSeat(key) !== s) return reconcile();
      if (!accepted) return blocked('seat-occupied', { seat: s });
      if (available(s)) sitDown(s);
    } else if (!accepted && seat && seat.key === key) {
      return settle(false);
    }
  }
  function sitDown(s) {
    seat = s;
    const r = sitRoot(s);
    tween = { kind: 'sit', t: 0, dur: reducedMotion ? 0.01 : SIT_TIME, from: { x, z, yaw }, dyaw: wrap(s.yaw - yaw), to: { x: r.x, z: r.z } };
    mode = 'sit-down';
    playClip(avatar, 'sit', { seat: seatHeight(s) });
  }

  // Seat objects and every waypoint belong to one version of the layout. Keep the cushion key,
  // not its old transform, approach, or a route queued behind a stand-up.
  function reconcile() { return settle(mode !== 'stand-up'); }
  function settle(keepSeat) {
    if (exitDoor) return true; // Outside during travel; cancelExit checks the latest layout if we stay.
    if (tween?.kind === 'stairs') {
      const landing = tween.from.level === level
        ? (tween.landingFrom ?? { x: tween.from.x, z: tween.from.z + 1 })
        : (tween.landingTo ?? { x: tween.to.x, z: tween.to.z + 1 });
      x = landing.x; z = landing.z;
    }
    // A published edit can move the cushion between floors, or remove a floor entirely.
    const current = seat && world.seats.find(s => s.key === seat.key && s.approach);
    if (current && keepSeat) level = current.level;
    if (!nav().spaces.some(s => s.level === level)) {
      const spawn = spawnOf(world.home);
      ({ level, x, z, yaw } = spawn);
      held.clear();
    }
    height = levelY(level);
    world.setLevel?.(level);
    const ap = current?.level === level ? departure(current) : null;
    cancel(); tween = null; stuck = 0; stranded = false;
    if (keepSeat && ap && canSit(current)) {
      seat = current; mode = 'sitting';
      x = seat.x; z = seat.z; yaw = seat.yaw;
      playClip(avatar, 'sit', { seat: seatHeight(seat) });
      apply();
      return true;
    }
    let landing = ap;
    if (!landing && nav().spaceAt(level, Math.floor(x), Math.floor(z))) {
      landing = nav().canLand(level, x, z) ? { x, z } : nearestFree(nav(), level, x, z, Infinity);
    }
    return land(landing);
  }

  function land(landing) {
    seat = null; mode = 'idle';
    playClip(avatar, 'idle');
    if (!landing) {
      // No legal destination: retain the last transform and wait for a usable layout.
      held.clear(); stranded = true; blocked('no-safe-cell');
      return false;
    }
    x = landing.x; z = landing.z; apply();
    return true;
  }

  // ---- walking ----
  function cancel() { path = []; pending = null; waiting = null; world.setMarker(null); }
  function walkTo(cell, then = null) {
    const route = () => {
      const p = findPath(nav(), level, { x, z }, cell);
      if (!p) { blocked('no-path', { cell }); return false; }
      path = p; pending = then; mode = 'walk';
      return true;
    };
    if (seat) { standUp(route); return true; }
    return route();
  }
  // A free cell next to (or at) a point, for clicks on things you cannot stand on.
  const freeNear = (px, pz) => { const n = nearestFree(nav(), level, px, pz); return n ? [Math.floor(n.x), Math.floor(n.z)] : null; };
  const mark = (c) => world.setMarker({ x: c[0] + 0.5, y: height, z: c[1] + 0.5 });

  // Each stair end exposes its rotated walkable landing and footprint box. A click
  // routes to landingFrom first; E uses the same route from near the landing or stairs.
  function nearbyStair() {
    if (paused || exitDoor || stranded || seat || tween) return null;
    for (const s of nav().stairs) {
      if (s.from.level !== level) continue;
      const lf = s.landingFrom ?? { x: s.from.x, z: s.from.z + 1 };
      if (Math.hypot(x - lf.x, z - lf.z) < 1.65) return s;
      const b = s.boxFrom;
      if (b) {
        const qx = Math.max(b.x0, Math.min(x, b.x1));
        const qz = Math.max(b.z0, Math.min(z, b.z1));
        if (Math.hypot(x - qx, z - qz) < 1.1) return s;
      }
    }
    return null;
  }
  function useStair(stair) {
    if (stair.from.level !== level) return;
    const { from, to } = stair;
    const landingFrom = stair.landingFrom ?? { x: from.x, z: from.z + 1 };
    const landingTo = stair.landingTo ?? { x: to.x, z: to.z + 1 };
    if (!nav().canLand(to.level, landingTo.x, landingTo.z)) return blocked('no-path');
    held.clear(); cancel();
    const cell = [Math.floor(landingFrom.x), Math.floor(landingFrom.z)];
    if (walkTo(cell, { kind: 'stairs', flight: stair, from, to, landingFrom, landingTo })) mark(cell);
  }
  function climb(k) {
    const { from, to, flight } = tween, up = to.level > from.level;
    // Follow the staircase's true 3D trajectory (straight, 270° spiral, L-shaped dogleg,
    // grand winding curve, or ladder) forward when climbing and backwards when descending.
    const t = up ? k : 1 - k;
    const lower = Math.min(from.level, to.level);
    const upper = Math.max(from.level, to.level);
    const next = t < 0.7 ? lower : upper;
    if (level !== next) { level = next; world.setLevel(level); }
    const p = sampleClimbPath(flight, t);
    x = p.x;
    height = p.y;
    z = p.z;
    yaw = up ? p.yaw : wrap(p.yaw + Math.PI);
    apply();
    if (k >= 1) { tween = null; mode = 'idle'; playClip(avatar, 'idle'); }
  }

  // The inside lip of a linked threshold still means “cross”. For the
  // outside door only accept a click on the step, never on a floor tile.
  function doorAt({ ground: g, cell }) {
    const room = nav().spaceAt(level, Math.floor(x), Math.floor(z));
    for (const d of nav().doors) {
      if (d.level !== level || (d.to === null ? cell : room?.id !== d.space)) continue;
      const along = d.wall === 'n' || d.wall === 's', c0 = d.cells[0], cs = d.cells[d.cells.length - 1];
      const lo = along ? c0[0] : c0[1], hi = (along ? cs[0] : cs[1]) + 1, v = along ? g.x : g.z;
      const depth = (g.x - (c0[0] + 0.5)) * d.out[0] + (g.z - (c0[1] + 0.5)) * d.out[1];
      if (v < lo || v > hi) continue;
      if (d.to === null ? depth >= 0.5 && depth <= 1.5 : Math.abs(depth - 0.5) <= 0.25) return d;
    }
    return null;
  }
  // Prefer the middle of the opening, then a clear cell of the same door. Never
  // fall back to a different entrance or search beyond a blocked doorway.
  function doorLanding(d) {
    const first = d.cells[0], last = d.cells[d.cells.length - 1];
    const x = (first[0] + last[0] + 1) / 2, z = (first[1] + last[1] + 1) / 2;
    if (nav().canLand(level, x, z)) return { x, z };
    for (const [cx, cz] of d.cells) {
      if (nav().canLand(level, cx + 0.5, cz + 0.5)) return { x: cx + 0.5, z: cz + 0.5 };
    }
    return null;
  }
  function useDoor(d) {
    if (d.to !== null) {
      const [cx, cz] = d.cells[Math.floor(d.cells.length / 2)];
      const cell = [cx + d.out[0], cz + d.out[1]];
      if (walkTo(cell)) mark(cell);
      return;
    }
    const p = doorLanding(d);
    if (!p) return blocked('no-path');
    walkTo([Math.floor(p.x), Math.floor(p.z)], { kind: 'exit', outside: { x: p.x + d.out[0] * 1.1, z: p.z + d.out[1] * 1.1 } });
  }
  function cancelExit() {
    if (!exitDoor || disposed) return;
    const door = nav().doors.find((d) => d.to === null && d.level === level && d.space === exitDoor.space && d.wall === exitDoor.wall && d.at === exitDoor.at);
    exitDoor = null;
    return land(door && doorLanding(door));
  }

  function objectUnder(hit) {
    const obj = hit?.object && world.home.objects.find((o) => o.uid === hit.object);
    return obj ? { obj, def: obj.kind === 'furniture' ? furnitureById(obj.ref) : null } : null;
  }

  function tap({ clientX, clientY }) {
    if (paused || stranded || exitDoor || disposed || tween?.kind === 'stairs') return;
    const hit = world.pick(clientX, clientY);
    if (!hit) return;
    waiting = null;
    if (hit.stair) return useStair(hit.stair);
    const o = objectUnder(hit);
    const kind = o && useKind(o.obj, o.def);
    if (kind === 'lectern' || kind === 'stand' || kind === 'trophy') return useObject(o.obj, kind);
    if (o?.def?.seat) {
      // At an angle the ray can reach the floor behind the other cushion.
      // Compare the visible seats to the pointer, not to the floor intersection.
      const cands = world.seats.filter((s) => s.uid === o.obj.uid && s.level === level && s.approach);
      const distance = (s) => {
        const point = world.project(s.x, s.y, s.z);
        return Math.hypot(point.x - clientX, point.y - clientY);
      };
      cands.sort((a, b) => distance(a) - distance(b));
      if (cands.length) return useSeat(cands[0]);
      return blocked('no-path');
    }
    const door = hit.ground && !o ? doorAt(hit) : null;
    if (door) return useDoor(door);
    if (o) { // something you cannot stand on: walk up to it
      const p = world.objectEntry(o.obj.uid)?.place, c = p ? freeNear(p.x, p.z) : null;
      if (c && walkTo(c)) mark(c);
      return;
    }
    if (hit.cell) {
      const sp = world.home.spaces.find((s) => s.id === hit.space), cx = sp.origin[0] + hit.cell[0], cz = sp.origin[1] + hit.cell[1];
      const cell = nav().free(level, cx, cz) ? [cx, cz] : freeNear(cx + 0.5, cz + 0.5);
      if (cell && walkTo(cell)) mark(cell);
    }
  }

  function useSeat(s) {
    if (seat?.key === s.key || !available(s)) return;
    const ap = departure(s);
    if (!ap) return blocked('no-path');
    cancel();
    if (!seat && Math.hypot(x - ap.x, z - ap.z) < 0.2) return requestSeat(s);
    if (walkTo(s.approach, { kind: 'sit', key: s.key })) mark(s.approach);
  }
  // The lectern, an armor stand or a trophy: walk up to a free cell beside it (or use it at once when already close), face it, then use it.
  const fire = (kind, obj) => (kind === 'lectern' ? onGuestbook() : onUse({ kind, uid: obj.uid, obj }));
  function useObject(obj, kind) {
    cancel();
    const place = world.objectEntry(obj.uid)?.place;
    if (!place) return;
    if (!seat && Math.hypot(x - place.x, z - place.z) < 1.65) { faceTowards(place.x, place.z); fire(kind, obj); return; }
    // the free cells next to it, nearest first
    const n = nav(), c0 = Math.round(place.x - 0.5), r0 = Math.round(place.z - 0.5), cells = [];
    for (const [dx, dz] of [[0, 1], [1, 0], [-1, 0], [0, -1]]) if (n.free(level, c0 + dx, r0 + dz)) cells.push([c0 + dx, r0 + dz]);
    cells.sort((a, b) => Math.hypot(a[0] + 0.5 - x, a[1] + 0.5 - z) - Math.hypot(b[0] + 0.5 - x, b[1] + 0.5 - z));
    for (const c of cells) {
      if (!seat && !findPath(n, level, { x, z }, c)) continue;
      mark(c); walkTo(c, { kind, at: place, obj });
      return;
    }
    blocked('no-path');
  }
  function faceTowards(px, pz) { yaw = Math.atan2(px - x, pz - z); apply(); }

  function arrive() {
    const p = pending;
    pending = null; path = [];
    world.setMarker(null);
    if (!p) return;
    if (p.kind === 'stairs') {
      tween = { ...p, t: 0, dur: reducedMotion ? 0.01 : 1.45 };
      playClip(avatar, 'walk', { speed: SPEED });
      onHover(null);
    } else if (p.kind === 'sit') {
      const s = currentSeat(p.key), ap = departure(s);
      if (!ap || Math.hypot(x - ap.x, z - ap.z) >= 0.2) { reconcile(); return; }
      if (available(s)) requestSeat(s);
    } else if (p.kind === 'lectern' || p.kind === 'stand' || p.kind === 'trophy') { faceTowards(p.at.x, p.at.z); fire(p.kind, p.obj); }
    else if (p.kind === 'exit') path = [p.outside];
  }

  // ---- hover ----
  function hover(clientX, clientY) {
    if (paused || disposed || tween?.kind === 'stairs') { world.canvas.style.cursor = ''; return; }
    const hit = world.pick(clientX, clientY), o = objectUnder(hit);
    const kind = o && useKind(o.obj, o.def), use = kind ? o.obj.uid : null;
    const door = !o && hit?.ground ? doorAt(hit) : null;
    if (use !== hoverUid) { hoverUid = use; world.setHover(use); }
    world.canvas.style.cursor = hit?.stair || use || door ? 'pointer' : '';
    if (hit?.stair) return onHover({ kind: 'stairs', stair: hit.stair, x: clientX, y: clientY });
    onHover(use ? { kind, uid: use, obj: o.obj, def: o.def, x: clientX, y: clientY } : door ? { kind: door.to ? 'passage' : 'door', x: clientX, y: clientY } : null);
  }

  // ---- per frame ----
  function update(dt) {
    if (disposed || paused || stranded || exitDoor) return;
    if (tween) {
      tween.t += dt;
      const k = Math.max(0, Math.min(1, tween.t / tween.dur)), e = ease(k);
      if (tween.kind === 'stairs') return climb(k);
      x = tween.from.x + (tween.to.x - tween.from.x) * e; z = tween.from.z + (tween.to.z - tween.from.z) * e;
      if (tween.kind === 'sit') yaw = k >= 1 ? seat.yaw : tween.from.yaw + tween.dyaw * e;
      apply();
      if (k >= 1) {
        if (tween.kind === 'sit') { tween = null; mode = 'sitting'; }
        else { const th = tween.then; tween = null; seat = null; mode = 'idle'; apply(); th?.(); }
      }
      return;
    }
    if (mode === 'sitting') { if (held.size) standUp(); return; }
    // intent: keys beat a click path
    let ix = 0, iz = 0;
    for (const k of held) { ix += KEYS[k][0]; iz += KEYS[k][1]; }
    let dx = 0, dz = 0, moving = false, step = SPEED * dt;
    if (ix || iz) {
      cancel();
      const f = world.rig.forward(), r = { x: -f.z, z: f.x }, len = Math.hypot(ix, iz);
      dx = (f.x * iz + r.x * ix) / len; dz = (f.z * iz + r.z * ix) / len;
      moving = true;
    } else if (path.length) {
      const t = path[0], ex = t.x - x, ez = t.z - z, dist = Math.hypot(ex, ez);
      if (dist < 0.06) { path.shift(); if (!path.length) arrive(); }
      else { dx = ex / dist; dz = ez / dist; step = Math.min(step, dist); moving = true; }
    } else if (pending) arrive();
    if (tween) return; // arrive() started sitting; don't replace the clip and mode with idle.
    if (moving) {
      const from = { x, z }, m = moveDisc(nav(), level, from, dx * step, dz * step, PLAYER_RADIUS), moved = Math.hypot(m.x - x, m.z - z);
      x = m.x; z = m.z;
      if (m.hit && moved < step * 0.35) {
        stuck += dt;
        if (stuck > 0.45 && path.length) { cancel(); mode = 'idle'; stuck = 0; blocked('blocked'); }
      } else stuck = 0;
      if (moved > 1e-4) yaw = turnTo(yaw, Math.atan2(dx, dz), TURN * dt);
      mode = 'walk';
      playClip(avatar, 'walk', { speed: moved / Math.max(dt, 1e-3) });
      throughDoor(from);
    } else { mode = path.length || pending ? 'walk' : 'idle'; if (mode === 'idle') playClip(avatar, 'idle'); stuck = 0; }
    apply();
  }
  // Clicks and keys both leave only on crossing the threshold, even after standing up.
  function throughDoor(from) {
    for (const d of nav().doors) {
      if (d.to !== null || d.level !== level) continue;
      const sp = nav().spaces.find((s) => s.id === d.space), out = d.out;
      const depth = out[0] ? (out[0] > 0 ? x - sp.x1 : sp.x0 - x) : (out[1] > 0 ? z - sp.z1 : sp.z0 - z);
      const along = out[0] ? z : x, c0 = d.cells[0], cs = d.cells[d.cells.length - 1], lo = out[0] ? c0[1] : c0[0], hi = (out[0] ? cs[1] : cs[0]) + 1;
      const advance = (x - from.x) * out[0] + (z - from.z) * out[1];
      if (depth > 0.45 && depth - advance <= 0.45 && along > lo && along < hi) {
        exitDoor = d;
        held.clear(); cancel(); stuck = 0;
        mode = 'idle'; playClip(avatar, 'idle');
        onExit();
        return;
      }
    }
  }

  return {
    update, tap, hover, reconcile, resolveSeat, cancelExit,
    clearHover() { hoverUid = null; world.setHover(null); world.canvas.style.cursor = ''; onHover(null); },
    setPaused(v) {
      paused = Boolean(v);
      if (!paused) return;
      held.clear(); cancel(); world.setHover(null); world.canvas.style.cursor = ''; hoverUid = null; onHover(null);
      if (mode === 'walk') { mode = 'idle'; playClip(avatar, 'idle'); }
    },
    teleport(px, pz) { cancel(); height = levelY(level); stranded = false; tween = null; seat = null; x = px; z = pz; mode = 'idle'; playClip(avatar, 'idle'); apply(); },
    state: () => ({ mode, x, z, yaw, level, seat, seatRequest: waiting?.key ?? null }),
    get nearbyStair() { return nearbyStair(); },
    get position() { return { x, y: height, z }; },
    dispose() { disposed = true; waiting = null; removeEventListener('keydown', onKeyDown, true); removeEventListener('keyup', onKeyUp); removeEventListener('blur', onBlur); },
  };
}
