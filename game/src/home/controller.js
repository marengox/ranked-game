// The player controller: your character walking around the home. Click-to-move (A* on the grid), WASD / arrows relative to
// the camera, sitting on seats, the guestbook lectern and the front door. OWNER: home-world worker.
//
//   const ctl = createController({ world, avatar, start: { x, z, yaw, level }, onGuestbook, onUse, onHover, onExit, reducedMotion })
//     onUse({ kind: 'stand' | 'trophy', uid, obj })   called once the character has walked up to an armor stand or a trophy (like the lectern's onGuestbook)
//     onHover(info | null)   info = { kind: 'seat' | 'lectern' | 'stand' | 'trophy' | 'door', uid?, obj?, def?, x, y }: what the pointer is over that a click
//                            would use (the highlight and the pointer cursor are set here; the label is the host's)
//   ctl.update(dt)                      called every frame by index.js (world.onFrame)
//   ctl.tap({ clientX, clientY })       a click on the canvas: walk, sit, or use what is under it
//   ctl.hover(clientX, clientY)         pointer move: cursor and highlight for what can be used
//   ctl.setPaused(bool)                 edit mode: no keys, no clicks; whatever is under way is dropped
//   ctl.teleport(x, z)                  put the character down (after the home changed under it)
//   ctl.state() -> { mode, x, z, yaw, seat }   mode: 'idle' | 'walk' | 'sitting' | 'sit-down' | 'stand-up'
//   ctl.dispose()
// avatar is what world.addCharacter returned. The walk and sit clips are played when the character has them (rig-ext) and
// fall back to idle when it does not.
import { findPath, nearestFree, moveDisc, PLAYER_RADIUS, levelY } from './grid.js';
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

export function createController({ world, avatar, start, onGuestbook = () => {}, onUse = () => {}, onHover = () => {}, onExit = () => {}, onBlocked = () => {}, reducedMotion = false }) {
  const level = start.level ?? 0, base = levelY(level);
  let x = start.x, z = start.z, yaw = start.yaw ?? 0, mode = 'idle', paused = false, seat = null, exited = false, disposed = false;
  let path = [], pending = null, tween = null, stuck = 0, hoverUid = null;
  const held = new Set();

  const apply = () => avatar.set(x, base, z, yaw);
  apply();
  const nav = () => world.nav;
  const blocked = (reason, extra) => { onBlocked({ reason, ...extra }); world.emit('walkBlocked', { reason, ...extra }); };

  // ---- keyboard ----
  const typing = (e) => e.target?.closest?.('input, textarea, select, [contenteditable="true"], dialog, [role="dialog"]');
  const onKeyDown = (e) => {
    if (paused || typing(e) || e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (KEYS[k]) { held.add(k); e.preventDefault(); }
    else if (k === 'escape' && seat) standUp();
  };
  const onKeyUp = (e) => held.delete(e.key.toLowerCase());
  const onBlur = () => held.clear();
  addEventListener('keydown', onKeyDown);
  addEventListener('keyup', onKeyUp);
  addEventListener('blur', onBlur);

  // ---- sitting ----
  function standUp(then) {
    if (!seat || mode === 'stand-up') return;
    const ap = seat.approach ? { x: seat.approach[0] + 0.5, z: seat.approach[1] + 0.5 } : { x, z };
    tween = { kind: 'stand', t: -(reducedMotion ? 0 : STAND_DELAY), dur: reducedMotion ? 0.01 : STAND_TIME, from: { x, z }, to: ap, then };
    mode = 'stand-up';
    playClip(avatar, 'idle');
  }
  function sitDown(s) {
    seat = s;
    const r = sitRoot(s);
    tween = { kind: 'sit', t: 0, dur: reducedMotion ? 0.01 : SIT_TIME, from: { x, z, yaw }, dyaw: wrap(s.yaw - yaw), to: { x: r.x, z: r.z } };
    mode = 'sit-down';
    playClip(avatar, 'sit', { seat: seatHeight(s) });
  }

  // ---- walking ----
  function cancel() { path = []; pending = null; world.setMarker(null); }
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
  const mark = (c) => world.setMarker({ x: c[0] + 0.5, y: base, z: c[1] + 0.5 });

  // The front door a ground point is in front of (a door that leads outside).
  function doorAt(g) {
    for (const d of nav().doors) {
      if (d.to !== null || d.level !== level) continue;
      const along = d.wall === 'n' || d.wall === 's', c0 = d.cells[0], cs = d.cells[d.cells.length - 1];
      const lo = along ? c0[0] : c0[1], hi = (along ? cs[0] : cs[1]) + 1, v = along ? g.x : g.z;
      const depth = (g.x - (c0[0] + 0.5)) * d.out[0] + (g.z - (c0[1] + 0.5)) * d.out[1];
      if (v >= lo - 0.3 && v <= hi + 0.3 && depth > -0.2 && depth < 2.6) return d;
    }
    return null;
  }
  function goOut(d) {
    const mid = d.cells[Math.floor(d.cells.length / 2)], even = d.cells.length % 2 === 0;
    const cx = mid[0] + 0.5 - (even ? 0.5 * Math.abs(d.out[1]) : 0), cz = mid[1] + 0.5 - (even ? 0.5 * Math.abs(d.out[0]) : 0);
    if (!walkTo(mid, { kind: 'exit' })) return;
    path.push({ x: cx + d.out[0] * 1.1, z: cz + d.out[1] * 1.1 });
  }

  function objectUnder(hit) {
    const obj = hit?.object && world.home.objects.find((o) => o.uid === hit.object);
    return obj ? { obj, def: obj.kind === 'furniture' ? furnitureById(obj.ref) : null } : null;
  }

  function tap({ clientX, clientY }) {
    if (paused || exited || disposed) return;
    const hit = world.pick(clientX, clientY);
    if (!hit) return;
    const o = objectUnder(hit);
    const kind = o && useKind(o.obj, o.def);
    if (kind === 'lectern' || kind === 'stand' || kind === 'trophy') return useObject(o.obj, kind);
    if (o?.def?.seat) {
      const cands = world.seats.filter((s) => s.uid === o.obj.uid && s.approach), g = hit.ground ?? { x, z };
      cands.sort((a, b) => Math.hypot(a.x - g.x, a.z - g.z) - Math.hypot(b.x - g.x, b.z - g.z));
      if (cands.length) return useSeat(cands[0]);
    }
    const door = hit.ground && !o && !hit.cell ? doorAt(hit.ground) : null;
    if (door) return goOut(door);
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
    if (seat?.key === s.key) return;
    cancel();
    mark(s.approach);
    if (!seat && Math.hypot(x - (s.approach[0] + 0.5), z - (s.approach[1] + 0.5)) < 0.2) { sitDown(s); return; }
    walkTo(s.approach, { kind: 'sit', seat: s });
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
    if (p.kind === 'sit') sitDown(p.seat);
    else if (p.kind === 'lectern' || p.kind === 'stand' || p.kind === 'trophy') { faceTowards(p.at.x, p.at.z); fire(p.kind, p.obj); }
    else if (p.kind === 'exit' && !exited) { exited = true; onExit(); }
  }

  // ---- hover ----
  function hover(clientX, clientY) {
    if (paused || disposed) { world.canvas.style.cursor = ''; return; }
    const hit = world.pick(clientX, clientY), o = objectUnder(hit);
    const kind = o && useKind(o.obj, o.def), use = kind ? o.obj.uid : null;
    const door = !o && hit?.ground && !hit.cell ? doorAt(hit.ground) : null;
    if (use !== hoverUid) { hoverUid = use; world.setHover(use); }
    world.canvas.style.cursor = use || door ? 'pointer' : '';
    onHover(use ? { kind, uid: use, obj: o.obj, def: o.def, x: clientX, y: clientY } : door ? { kind: 'door', x: clientX, y: clientY } : null);
  }

  // ---- per frame ----
  function update(dt) {
    if (disposed) return;
    if (tween) {
      tween.t += dt;
      const k = Math.max(0, Math.min(1, tween.t / tween.dur)), e = ease(k);
      x = tween.from.x + (tween.to.x - tween.from.x) * e; z = tween.from.z + (tween.to.z - tween.from.z) * e;
      if (tween.kind === 'sit') yaw = tween.from.yaw + tween.dyaw * e;
      apply();
      if (k >= 1) {
        if (tween.kind === 'sit') { tween = null; mode = 'sitting'; }
        else { const th = tween.then; tween = null; seat = null; mode = 'idle'; apply(); th?.(); }
      }
      return;
    }
    if (mode === 'sitting') { if (!paused && held.size) standUp(); return; }
    // intent: keys beat a click path
    let ix = 0, iz = 0;
    if (!paused) for (const k of held) { ix += KEYS[k][0]; iz += KEYS[k][1]; }
    let dx = 0, dz = 0, moving = false;
    if (ix || iz) {
      cancel();
      const f = world.rig.forward(), r = { x: -f.z, z: f.x }, len = Math.hypot(ix, iz);
      dx = (f.x * iz + r.x * ix) / len; dz = (f.z * iz + r.z * ix) / len;
      moving = true;
    } else if (path.length) {
      const t = path[0], ex = t.x - x, ez = t.z - z, dist = Math.hypot(ex, ez);
      if (dist < 0.06) { path.shift(); if (!path.length) arrive(); }
      else { dx = ex / dist; dz = ez / dist; moving = true; }
    } else if (pending) arrive();
    if (moving) {
      const step = SPEED * dt, m = moveDisc(nav(), level, { x, z }, dx * step, dz * step, PLAYER_RADIUS), moved = Math.hypot(m.x - x, m.z - z);
      x = m.x; z = m.z;
      if (m.hit && moved < step * 0.35) {
        stuck += dt;
        if (stuck > 0.45 && path.length) { cancel(); mode = 'idle'; stuck = 0; blocked('blocked'); }
      } else stuck = 0;
      if (moved > 1e-4) yaw = turnTo(yaw, Math.atan2(dx, dz), TURN * dt);
      mode = 'walk';
      playClip(avatar, 'walk', { speed: moved / Math.max(dt, 1e-3) });
      if (!exited) throughDoor();
    } else { mode = path.length || pending ? 'walk' : 'idle'; if (mode === 'idle') playClip(avatar, 'idle'); stuck = 0; }
    apply();
  }
  // Walking out of the front door by key leaves the home too.
  function throughDoor() {
    for (const d of nav().doors) {
      if (d.to !== null || d.level !== level) continue;
      const sp = nav().spaces.find((s) => s.id === d.space), out = d.out;
      const depth = out[0] ? (out[0] > 0 ? x - sp.x1 : sp.x0 - x) : (out[1] > 0 ? z - sp.z1 : sp.z0 - z);
      const along = out[0] ? z : x, c0 = d.cells[0], cs = d.cells[d.cells.length - 1], lo = out[0] ? c0[1] : c0[0], hi = (out[0] ? cs[1] : cs[0]) + 1;
      if (depth > 0.45 && along > lo && along < hi) { exited = true; onExit(); return; }
    }
  }

  return {
    update, tap, hover,
    clearHover() { hoverUid = null; world.setHover(null); world.canvas.style.cursor = ''; onHover(null); },
    setPaused(v) {
      paused = Boolean(v);
      if (!paused) return;
      held.clear(); cancel(); world.setHover(null); world.canvas.style.cursor = ''; hoverUid = null; onHover(null);
      if (mode === 'walk') { mode = 'idle'; playClip(avatar, 'idle'); }
    },
    teleport(px, pz) { cancel(); tween = null; seat = null; x = px; z = pz; mode = 'idle'; playClip(avatar, 'idle'); apply(); },
    state: () => ({ mode, x, z, yaw, seat }),
    get position() { return { x, y: base, z }; },
    dispose() { disposed = true; removeEventListener('keydown', onKeyDown); removeEventListener('keyup', onKeyUp); removeEventListener('blur', onBlur); },
  };
}
