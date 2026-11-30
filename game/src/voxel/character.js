// Voxel character: the skeleton, the composed bone grids meshed once each, held and attached item models, and the
// procedural clips. OWNER: vox-rig worker. The API is the contract in docs/ranked-game-voxel.md; extras are marked.
//   createCharacter({ THREE, player, appearance?, loadout, reducedMotion?, mannequin?, itemArt?, body? }) -> Character
//   Character = {
//     root,                    // THREE.Object3D, origin at the feet, facing +z
//     setLoadout(loadout),     // rebuilds only the bones / models that changed
//     setAppearance(a),        // hair, face, eyewear, skin (src/game/appearance.js); null / undefined = the player's default.
//                              // Remeshes only the bones whose grids changed (the head; every bone for a new skin tone)
//     update(dt),              // advances the current clip (idle and walk loop)
//     play(clip, opts?) -> Promise,   // one of CLIPS; resolves when a one-shot ends (idle and walk resolve at once, defeated
//                              // and sit when they have landed). opts: walk { speed } (ground speed, world units per second:
//                              // call play('walk', { speed }) again to change it, the feet keep their phase) and sit { seat }
//                              // (seat height above the floor, voxels). To stand up from a sit: play('idle') (it eases up).
//     bone(name) -> Object3D,  // for attaching effects (aura on root, name tag above head)
//     bounds() -> { height, radius },   // world units, rest pose, body + worn + attached items (held items excluded)
//     dispose(),
//     // extras (not part of the contract; the viewer and tests use them)
//     pose(clip, { t, k }),    // freeze the character in a clip at time t (seconds) or progress k (0..1 for one-shots)
//     state() -> { clip, t, k },
//     stats() -> { triangles, voxels },
//     setReducedMotion(bool),
//     appearance() -> the normalised appearance in use | null,
//     composition() -> the current Composition (rig/compose.js)
//   }
//   mannequin: true builds the armor stand's figure (rig/mannequin.js): wooden, no identity (no hair, face, blink,
//   setAppearance does nothing), wearing the loadout with every item's art, holding a still display pose (idle does not
//   sway; other clips still play), item animations frozen. Nothing else changes.
//   reducedMotion defaults to the user's prefers-reduced-motion. itemArt(id) and body override the registry and the
//   body (tests, tools). Item modules: docs/ranked-game-voxel-art.md.
import { VOXEL, BONES as BONE_NAMES } from './contract.js';
import { toMesh } from './engine.js';
import { buildModel } from './model.js';
import { createComposer, GRID_BONES } from './rig/compose.js';
import { createSkeleton, anchorOf, jointRest, GRIDS } from './rig/skeleton.js';
import { evalClip, blendPoses, clipSeconds, isLoop, isHold, walkCadence, DEFAULT_WALK_SPEED, DEFAULT_SEAT } from './rig/clips.js';
import { bbox } from './rig/kit.js';
import { CLIPS } from './contract.js';

const BLEND = 0.14;      // seconds to blend into a new clip from wherever the last one was
const BLEND_STAND = 0.4; // ... and from a sit (standing up is slower than falling over)
const wantsReduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export function createCharacter({ THREE, player, appearance, loadout = {}, reducedMotion, itemArt, body, mannequin = false } = {}) {
  const composer = createComposer({ ...(itemArt ? { itemArt } : null), ...(body ? { body } : null) });
  const sk = createSkeleton(THREE), meshes = {}, grids = {};
  let reduced = reducedMotion ?? wantsReduced();
  let comp = null, blinkMesh = null, blinkGrid = null, look = appearance ?? null, worn = loadout ?? {}, models = new Map(), box = { height: 1.4, radius: 0.3 };

  // A bone's mesh is rebuilt whole (toMesh brings the outline hull along); the old one is disposed with its hull.
  const free = (o) => o.traverse((x) => { x.geometry?.dispose(); x.geometry?.userData?.hullGeometry?.dispose(); x.material?.dispose?.(); });
  const meshOf = (g, bone) => toMesh(THREE, g, { scale: VOXEL, origin: GRIDS[bone].origin, ramps: comp.ramps });
  function meshBone(bone) {
    const g = comp.grids[bone];
    if (meshes[bone]) { meshes[bone].removeFromParent(); free(meshes[bone]); }
    meshes[bone] = meshOf(g, bone); meshes[bone].name = bone + ':mesh';
    meshes[bone].visible = g.v.some(Boolean);
    sk.bones[bone].add(meshes[bone]);
    grids[bone] = g;
  }

  // ---- held / attached models ----
  function hang(entry, kind) {
    const a = anchorOf(entry.anchor), holder = new THREE.Group();
    holder.position.set(a.at[0] * VOXEL, a.at[1] * VOXEL, a.at[2] * VOXEL);
    if (kind === 'held') {
      holder.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...a.axis).normalize());
    }
    const m = entry.model, isGridModel = !m.parts;
    const model = isGridModel ? { parts: { main: { grid: m, pivot: kind === 'held' ? entry.grip : entry.at, at: [0, 0, 0] } } } : m;
    const built = buildModel(THREE, model, { scale: VOXEL, ramps: entry.ramps ?? undefined });
    if (entry.rotate) built.root.rotation.set(...entry.rotate);
    holder.add(built.root);
    sk.bones[a.bone].add(holder);
    return { holder, built, animate: entry.animate, entry };
  }
  function syncModels() {
    const want = new Map();
    for (const h of comp.held) want.set('held:' + h.slot + ':' + h.id, [h, 'held']);
    for (const a of comp.attached) want.set('attached:' + a.slot + ':' + a.id, [a, 'attached']);
    for (const [key, m] of models) if (!want.has(key) || want.get(key)[0] !== m.entry) { m.holder.removeFromParent(); m.built.dispose(); models.delete(key); }
    for (const [key, [entry, kind]] of want) if (!models.has(key)) models.set(key, hang(entry, kind));
  }

  // ---- bounds (rest pose, in world units) ----
  function measure() {
    let top = 0, rad = 0;
    const take = (joint, g, origin) => {
      const b = bbox(g);
      if (!b) return;
      top = Math.max(top, joint[1] + b.y1 - origin[1]);
      rad = Math.max(rad, Math.abs(joint[0] + b.x0 - origin[0]), Math.abs(joint[0] + b.x1 - origin[0]), Math.abs(joint[2] + b.z0 - origin[2]), Math.abs(joint[2] + b.z1 - origin[2]));
    };
    for (const bone of GRID_BONES) take(jointRest(bone), comp.grids[bone], GRIDS[bone].origin);
    for (const a of comp.attached) {
      const an = anchorOf(a.anchor), j = jointRest(an.bone).map((v, i) => v + an.at[i]);
      if (a.model.parts) for (const p of Object.values(a.model.parts)) take(j.map((v, i) => v + (p.at?.[i] ?? 0)), p.grid, p.pivot ?? [0, 0, 0]);
      else take(j, a.model, a.at);
    }
    box = { height: top * VOXEL, radius: Math.max(rad, 4) * VOXEL };
  }

  // Compose from what we hold (look + loadout) and remesh what changed: the composer returns the same grid object for a
  // bone whose inputs did not change, so a new hairstyle remeshes the head only, a new tunic the torso and arms.
  function rebuild() {
    comp = composer.compose({ player, appearance: look, loadout: worn, mannequin });
    for (const bone of GRID_BONES) if (grids[bone] !== comp.grids[bone]) meshBone(bone);
    // the closed-eyes head (a second head mesh shown while blinking), only when the body offers it and the face shows
    if ((comp.blink?.head ?? null) !== blinkGrid) {
      if (blinkMesh) { blinkMesh.removeFromParent(); free(blinkMesh); blinkMesh = null; }
      blinkGrid = comp.blink?.head ?? null;
      if (blinkGrid) { blinkMesh = meshOf(blinkGrid, 'head'); blinkMesh.visible = false; sk.bones.head.add(blinkMesh); }
    }
    syncModels();
    measure();
    applyAnimation(); // pose the new models at once
  }
  const setLoadout = (next) => { worn = next ?? {}; rebuild(); };
  const setAppearance = (a) => { look = a ?? null; if (!mannequin) rebuild(); };

  // ---- animation ----
  let clip = 'idle', rest = 'idle', t = 0, clock = 0, prev = null, blend = 1, blendLen = BLEND, resolve = null, frozen = false, flashAmt = 0;
  let speed = DEFAULT_WALK_SPEED, seat = DEFAULT_SEAT, seatShown = seat, gait = 0; // walk: ground speed and the gait phase (cycles); sit: seat height (and the eased one the pose uses)
  let current = evalClip('idle', 0, { reduced, player, mannequin });
  const options = (o) => { if (Number.isFinite(o?.speed)) speed = Math.max(0, o.speed); if (Number.isFinite(o?.seat)) seat = o.seat; if (clip !== 'sit' || frozen) seatShown = seat; };
  const restPos = (n) => sk.rest[n];
  function applyPose(p) {
    for (const n of BONE_NAMES) {
      const a = p.bones[n], g = sk.bones[n], r = restPos(n);
      if (a) { g.rotation.set(a[0], a[1], a[2]); g.position.set((r[0] + a[3]) * VOXEL, (r[1] + a[4]) * VOXEL, (r[2] + a[5]) * VOXEL); }
      else { g.rotation.set(0, 0, 0); g.position.set(r[0] * VOXEL, r[1] * VOXEL, r[2] * VOXEL); }
    }
    if (blinkMesh) { blinkMesh.visible = !!p.blink; meshes.head.visible = !p.blink; }
    setFlash(p.flash);
  }
  function setFlash(f) {
    f = Math.round(f * 4) / 4; // stepped, so it reads as a flash and not a fade
    if (f === flashAmt) return;
    flashAmt = f;
    sk.root.traverse((o) => { const m = o.material; if (m?.emissive) m.emissive.setRGB(f * 0.22, f * 0.19, f * 0.18); });
  }
  function applyAnimation() {
    let p = evalClip(clip, t, { reduced, player, clock, speed, seat: seatShown, phase: gait, mannequin, base: rest });
    if (prev && blend < 1) p = blendPoses(prev, p, EASE_BLEND(blend));
    current = p;
    applyPose(p);
    const state = { clip, t, k: p.k, time: clock, reduced, energy: p.energy };
    for (const m of models.values()) if (m.animate || m.entry.model.animate) { if (reduced || mannequin) continue; m.built.pose({ ...state }); m.animate?.(m.built.parts, state); }
    return p;
  }
  const EASE_BLEND = (u) => u * u * (3 - 2 * u);
  function start(next, opts) {
    prev = current; blend = 0; blendLen = clip === 'sit' ? BLEND_STAND : BLEND; clip = next; t = 0;
    if (next === 'walk') gait = 0;
    options(opts);
    seatShown = seat; // a fresh sit goes straight to its seat (the transition clip does the moving)
    if (resolve) { resolve(); resolve = null; }
  }

  setLoadout(loadout);
  applyAnimation();

  return {
    root: sk.root,
    setLoadout,
    setAppearance,
    update(dt) {
      if (frozen) return;
      t += dt; clock += dt;
      if (seatShown !== seat) seatShown = Math.abs(seat - seatShown) < 0.02 ? seat : seatShown + (seat - seatShown) * (1 - Math.exp(-dt * 12)); // a new seat height eases in
      if (clip === 'walk') gait = (gait + dt * walkCadence(speed)) % 1;
      if (blend < 1) blend = Math.min(1, blend + dt / blendLen);
      if (!isLoop(clip) && !isHold(clip) && t >= clipSeconds(clip, reduced)) { start(rest); }
      const p = applyAnimation();
      if (isHold(clip) && p.done && resolve) { resolve(); resolve = null; }
    },
    play(next, opts) {
      if (!CLIPS.includes(next)) return Promise.reject(new Error('voxel character: unknown clip "' + next + '"'));
      frozen = false;
      if (next === 'idle' || next === 'stance') { rest = next; if (clip !== next && !(!isLoop(clip) && !isHold(clip))) start(next); return Promise.resolve(); } // the loops a one-shot returns to: during a one-shot only what it returns to changes
      if (next === 'walk') { if (clip === 'walk') options(opts); else start('walk', opts); return Promise.resolve(); } // a loop: no end to wait for
      if (next === 'sit' && clip === 'sit') { // already sitting (or sitting down): only the seat height may change
        options(opts);
        return current.done ? Promise.resolve() : new Promise((r) => { const was = resolve; resolve = () => { was?.(); r(); }; });
      }
      start(next, opts);
      return new Promise((r) => { resolve = r; });
    },
    pose(next, { t: time = 0, k, speed: sp, seat: st } = {}) {
      frozen = true; prev = null; blend = 1; clip = next; options({ speed: sp, seat: st });
      const dur = clipSeconds(next, reduced);
      t = k !== undefined && Number.isFinite(dur) ? k * dur : time; clock = t;
      if (next === 'walk') gait = (k !== undefined ? k : time * walkCadence(speed)) % 1; // k = the gait phase, 0..1
      applyAnimation();
    },
    state: () => ({ clip, t, k: current.k }),
    bone: (name) => { const b = sk.bones[name]; if (!b) throw new Error('voxel character: unknown bone "' + name + '"'); return b; },
    bounds: () => ({ ...box }),
    stats() {
      // everything drawn now: visible meshes, outline hulls included (what the viewer's tris readout shows)
      let triangles = 0, voxels = 0;
      sk.root.traverse((o) => { if (o.isMesh && o.geometry?.index) { let v = true; for (let p = o; p; p = p.parent) if (!p.visible) v = false; if (v) triangles += o.geometry.index.count / 3; } });
      for (const bone of GRID_BONES) voxels += comp.grids[bone].v.filter(Boolean).length;
      return { triangles, voxels };
    },
    setReducedMotion(v) { reduced = !!v; },
    composition: () => comp,
    appearance: () => comp.appearance,
    dispose() {
      if (resolve) { resolve(); resolve = null; }
      for (const m of models.values()) m.built.dispose();
      models.clear();
      sk.root.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); });
      sk.root.removeFromParent();
    },
  };
}
