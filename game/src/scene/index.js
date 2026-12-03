// The three.js scene: a diorama of the season's world with the three players and the raid boss as 3D voxel models (src/voxel/).
// There is no 2D path: a hero or boss whose model fails to build is replaced by a plain placeholder figure (voxels.js) and the error
// is logged. Contract: docs/ranked-game.md "Scene API" and docs/ranked-game-voxel.md. Nothing here touches the HUD.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createEnvironment } from '../env/index.js';
import { itemArt } from '../assets/items/index.js';
import { createCharacter } from '../voxel/character.js';
import { voxelBoss } from '../voxel/bosses/index.js';
import { PLAYERS } from '../game/world.js';
import { itemById, rarityOf } from '../game/catalog.js';
import { appearanceKey } from './appearance-key.js';
import { maskTexture, createHearts, disposeTree, glowTexture } from './textures.js';
import { createParticles, createGlow, createAura, AMBIENT } from './effects.js';
import { setOutlineColor, prepareMaterials, createBoost, setLift, rayHit, createVoxelBoss, createPlaceholderHero, createPlaceholderBoss } from './voxels.js';
import { skyForScheme, cleanWeather, skyKey, clamp as clamp01, PHASES } from '../game/sky.js';
import { stageRoster } from '../data/stage-roster.js';
import { PLINTH, ringLayout } from '../env/combat.js';
import { clipK, approachAngle, faceYaw, defaultAngles, AMBIENT as BEATS, rollSeconds, combatMode, loadoutKey, easeInOut, clamp, hpFill, ZERO_INSETS, cleanInsets, freeRect, uBox, fitFrame, viewWindow, lighten, createSpring } from './logic.js';

const playerColor = (id) => PLAYERS.find((p) => p.id === id)?.color ?? '#cccccc';

const MARKER = ['ooooooooo', 'o#######o', 'oo#####oo', '.oo###oo.', '..oo#oo..', '...ooo...'];

// How much of its own colour a model adds as light (see setLift in voxels.js), [dark, light] per theme: dim environments get more.
const LIFT = { haunted: [0.24, 0.1], glacier: [0.16, 0.08], meadow: [0.15, 0.07], volcano: [0.34, 0.12] };
// How the scene sets the stage for a voxel boss, on top of the environment's own spots (dev overrides: ?bs= scale, ?bz= / ?by= offsets in
// world units, ?up= radians the camera sits higher): the boss reads clear of the leader's plinth and name tag.
// scale: the factor a boss is stood at, (width, height as drawn) => factor, or a number (?bs=). Short ones grow most, so every boss reads about as tall.
// A beaten boss lies low: it steps BEATEN_BACK units further from the camera (and so up in the picture) clear of the leader's plinth, and
// takes a gentle light (BEATEN_LIT) and a little of its glow, so it still reads against its pedestal.
const BEATEN_BACK = 0.5, BEATEN_LIT = 0.1, BEATEN_GLOW = 0.45;
const STAGE_FIT = { scale: (w, h) => clamp(4 / h, 1.12, 1.35), dz: 0, dy: 0, polarUp: 0 };
// The combat stage (src/env/combat.js): every hero faces the boss, wherever it stands on the ring; the boss stands at the centre and turns towards the
// leader's side, never more than BOSS_TURN from the camera (three-quarter view keeps its face readable); SWING_STEP / HIT_STEP: how far a hero steps in on a swing.
const BOSS_TURN = 0.5, BOSS_TURN_MIN = 0.2, SWING_STEP = 0.45, HIT_STEP = 0.9;
const INK = '#0a0710'; // the outline of a hero (the engine's own default)
const search = () => { try { return new URLSearchParams(location.search); } catch { return new URLSearchParams(); } };
// Render quality: the drawing buffer is the CSS size x the device pixel ratio (at most 2) x RENDER_SCALE (1 by default). Dev switches
// for A/B screenshots of how the voxel edges look: ?res=1.5 (supersample, nearest-neighbour or linear downscale by the browser) and ?aa=1 (MSAA).
const NO_AMBIENT = search().get('ambient') === '0'; // dev: no ambient fight (a still picture); the stance stays
const renderScale = () => { const v = Number(search().get('res')); return Number.isFinite(v) && v >= 0.5 && v <= 3 ? v : 1; };

export function createScene(canvas, { reducedMotion = false } = {}) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: search().get('aa') === '1', alpha: false });
  } catch (err) {
    console.warn('ranked-game: WebGL is not available, the scene is off', err);
    return inertScene();
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2) * renderScale());
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 200);
  const controls = new OrbitControls(camera, canvas);
  controls.enablePan = false;
  controls.enableDamping = !reducedMotion;
  const listeners = new Map();
  const emit = (ev, payload) => listeners.get(ev)?.forEach((fn) => fn(payload));

  const fit0 = { ...STAGE_FIT };
  for (const [k, q] of [['scale', 'bs'], ['dz', 'bz'], ['dy', 'by'], ['polarUp', 'up']]) if (search().has(q) && Number.isFinite(Number(search().get(q)))) fit0[k] = Number(search().get(q));
  let state = { theme: 'haunted', colorScheme: 'dark', sky: null, me: null, players: [], boss: null, locations: {}, selected: null };
  let env = null, envTheme = null, stage = null, scheme = 'dark';
  let sky = skyForScheme('dark'), envSkyKey = '', liftNow = null, liftGoal = 0; // the Sky (docs/ranked-game.md "Sky") and the model lift that follows its daylight
  let time = 0, disposed = false, hoverTarget = null;
  const players = new Map(); // id -> entity
  let bossEnt = null;
  const facing = new Set(); // groups that copy the camera rotation (glows)
  const transients = []; // running one-shot effects { update(dt) -> true while alive, end() }
  const fxLayer = new THREE.Group();
  scene.add(fxLayer);
  const markerTex = maskTexture(MARKER);

  // ---------- camera ----------
  const cam = () => stage.camera;
  // the default camera: the stage's own angles, a little higher (polarUp), so the arc of plinths reads in depth
  const viewAngles = () => { const c = cam(), a = defaultAngles(c); return { polar: clamp(a.polar - fit0.polarUp, c.minPolar ?? 0.05, Math.max(a.polar, c.minPolar ?? 0.05)), azimuth: a.azimuth }; };
  const defaultPolar = () => viewAngles().polar;
  const defaultAzimuth = () => viewAngles().azimuth;
  function placeCamera(target, dist, polar = null, az = null) {
    const sph = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target));
    const p = polar ?? sph.phi, a = az ?? sph.theta;
    controls.target.copy(target);
    camera.position.set(target.x + Math.sin(p) * Math.sin(a) * dist, target.y + Math.cos(p) * dist, target.z + Math.sin(p) * Math.cos(a) * dist);
    camera.lookAt(target);
  }
  function applyCameraLimits(minDistance) {
    const c = cam();
    Object.assign(controls, { minDistance: minDistance ?? c.minDistance, maxDistance: c.maxDistance, minPolarAngle: c.minPolar ?? 0, maxPolarAngle: c.maxPolar ?? Math.PI });
    controls.minAzimuthAngle = c.minAzimuth ?? -Infinity;
    controls.maxAzimuthAngle = c.maxAzimuth ?? Infinity;
  }
  const targetVec = (t) => new THREE.Vector3(t.x, t.y, t.z);
  // The camera and the framing never jump: each follows its goal with a critically damped spring (logic.js createSpring), starting from
  // where it is NOW (position, target, distance, and the framing window) and keeping its speed when the goal changes mid-glide. Picking another
  // player or the boss keeps your orbit angle and zoom (focus() only moves the target, and the framing blend changes the shown zoom); closing
  // the panel or a double click glides back to the stage view. A drag or the wheel stops the camera glide where it is.
  const camSpr = createSpring({ tx: 0, ty: 0, tz: 0, d: 1, p: 1, a: 0 }, { eps: { d: 1e-3 } });
  const frSpr = createSpring({ k: 1, ax: 0, ay: 0 }, { eps: { k: 0.01, ax: 0.01, ay: 0.01 } });
  const camSph = () => new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target));
  function snapCamera(T, d, p, a) {
    placeCamera(T, d, p, a);
    camSpr.snap({ tx: T.x, ty: T.y, tz: T.z, d, p: p ?? camSph().phi, a: a ?? camSph().theta });
  }
  const frameGoal = () => { const g = focusTarget && focusFit ? focusFit : fit; return g ? { k: g.k, ax: g.axisX, ay: g.axisY } : null; };
  function resetCamera(animate) {
    const c = cam();
    focusTarget = null; focusFit = null; focusDist = null;
    const g = frameGoal(); if (g) { frSpr.set(g); if (!animate || reducedMotion) frSpr.snap(); }
    startCameraMove(targetVec(c.target), c.distance, animate, defaultPolar(), defaultAzimuth());
  }

  let focusTarget = null, focusDist = null; // focusDist: the camera distance the viewer keeps while a target is focused
  // Glide the orbit to a target, distance and angles (null = keep the current ones; while a glide runs, the angles it is heading for).
  function startCameraMove(toT, toD, animate, toPolar = null, toAz = null) {
    const c = cam(), fromD = camera.position.distanceTo(controls.target), sph = camSph(), gliding = !camSpr.settled;
    if (!gliding) camSpr.snap({ tx: controls.target.x, ty: controls.target.y, tz: controls.target.z, d: fromD, p: sph.phi, a: sph.theta }); // follow a user's orbit too
    const goal = { tx: toT.x, ty: toT.y, tz: toT.z, d: toD, p: toPolar ?? (gliding ? camSpr.goal.p : sph.phi), a: toAz ?? (gliding ? camSpr.goal.a : sph.theta) };
    applyCameraLimits(Math.min(c.minDistance, fromD, toD));
    camSpr.set(goal);
    if (!animate || reducedMotion) { camSpr.snap(); const s = camSpr.value; placeCamera(V3(s.tx, s.ty, s.tz), s.d, s.p, s.a); applyCameraLimits(focusTarget ? Math.min(c.minDistance, toD) : c.minDistance); }
  }
  function tickMove(dt) {
    if (!camSpr.step(dt)) return;
    const s = camSpr.value;
    placeCamera(V3(s.tx, s.ty, s.tz), s.d, s.p, s.a);
    if (camSpr.settled) applyCameraLimits(focusTarget ? Math.min(cam().minDistance, s.d) : cam().minDistance);
  }
  // The user takes the camera: stop gliding where it is.
  function grabCamera() {
    if (camSpr.settled) return;
    camSpr.stop();
    applyCameraLimits(focusTarget ? Math.min(cam().minDistance, camera.position.distanceTo(controls.target)) : cam().minDistance);
  }

  // ---------- framing: the stage sits in the free rectangle between the HUD panels ----------
  // setInsets({ left, right, top, bottom }) says how much of the canvas the HUD covers (CSS px). The scene fits the key
  // points of the stage (feet, heads, plinth numerals, the boss) into what is left with camera.setViewOffset, so the
  // orbit target and the zoom follow the free rectangle. focus() blends towards a framing of one target in that rectangle.
  let insets = { ...ZERO_INSETS }, corner = { w: 0, h: 0 }, fit = null, focusFit = null, lastView = '', framed = false; // corner: the HUD's top-left badges (px): no key point of the stage may sit under them
  const TAG_PAD = 30; // px above the heads for HUD name tags
  const PLINTH_PAD = 16; // px of air between the plinths' feet (the numerals) and the HUD cards under them
  const PODIUM_FRONT = PLINTH.front; // how far a plinth front is in front of the player's spot (world units)
  const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
  const bossSize = () => bossEnt ? { w: bossEnt.width, h: bossEnt.height } : { w: 3, h: 3 };
  // feet, head, and the name tag above it: both ends at its foot and its top (a wide tag must not slide under a panel or a corner badge either)
  const playerPoints = (s, head) => [V3(s.x - 0.55, s.y, s.z), V3(s.x + 0.55, s.y, s.z), V3(s.x, s.y + head, s.z), V3(s.x - 0.75, s.y + head + 0.5, s.z), V3(s.x + 0.75, s.y + head + 0.5, s.z), V3(s.x - 0.75, s.y + head + 0.95, s.z), V3(s.x + 0.75, s.y + head + 0.95, s.z)];
  const bossSpot = () => { const b = stage.boss, f = fit0; return { x: b.x, y: b.y + f.dy, z: b.z + f.dz }; }; // where the boss stands: the stage's spot and the scene's offset
  const bossPoints = () => { const b = bossSpot(), { w, h } = bossSize(); return [V3(b.x - w * 0.42, b.y, b.z), V3(b.x + w * 0.42, b.y, b.z), V3(b.x, b.y + h + 0.85, b.z)]; }; // + hearts and tag
  // podium: only the boss and the top three (the raid behind them may spill towards the edges of the picture)
  function stagePoints(podium = false) {
    const pts = [];
    for (const s of podium ? stage.players.slice(0, 3) : stage.players) {
      pts.push(...playerPoints(s, 2.05));
      for (const dx of [-0.5, 0, 0.5]) pts.push(V3(s.x + dx, s.y * 0.12, s.z + PODIUM_FRONT), V3(s.x + dx, s.y * 0.9, s.z + PODIUM_FRONT)); // the plaque
    }
    return [...pts, ...bossPoints()];
  }
  // u-space coordinates (see logic.js) of world points seen from the default camera pose around orbit target T.
  function uOf(T, pts) {
    const c = cam(), { polar, azimuth } = viewAngles(), d = c.distance, W = Math.max(1, canvas.clientWidth), H = Math.max(1, canvas.clientHeight);
    const sc = new THREE.PerspectiveCamera(camera.fov, W / H, 0.1, 200);
    sc.position.set(T.x + Math.sin(polar) * Math.sin(azimuth) * d, T.y + Math.cos(polar) * d, T.z + Math.sin(polar) * Math.cos(azimuth) * d);
    sc.lookAt(T); sc.updateMatrixWorld();
    const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    return pts.map((p) => { const v = p.clone().applyMatrix4(sc.matrixWorldInverse); const z = Math.max(0.01, -v.z); return { x: v.x / z / tan, y: v.y / z / tan }; });
  }
  // snap: jump to the new framing (first layout, a resize, a new environment); otherwise the framing glides there from where it is.
  function refit(snap = false) {
    if (!stage || !renderer) return;
    const W = Math.max(1, canvas.clientWidth), H = Math.max(1, canvas.clientHeight);
    const free = freeRect(insets, W, H, { padTop: TAG_PAD, padBottom: PLINTH_PAD });
    // Fit everyone, unless the raid is so big that the podium would shrink below RAID_ZOOM of its own fit: then frame the
    // podium at that size and let the crowd fill the picture out to its edges.
    const T = targetVec(cam().target), RAID_ZOOM = 0.7;
    let U = uOf(T, stagePoints()), box = uBox(U);
    let fr = fitFrame(box, free, (H / 2) * 1.8);
    if (stage.players.length > 8) { // a raid: a small team is always framed whole
      const Up = uOf(T, stagePoints(true)), pbox = uBox(Up), pod = fitFrame(pbox, free, (H / 2) * 1.8);
      if (fr.k < pod.k * RAID_ZOOM) { const k = pod.k * RAID_ZOOM; U = Up; box = pbox; fr = { k, axisX: free.cx - ((box.x0 + box.x1) / 2) * k, axisY: free.cy + ((box.y0 + box.y1) / 2) * k }; }
    }
    // The corner badges are not a band, so the fit does not know about them: if a hero, tag or numeral would land under one (a hero by the top-left of the ring),
    // the picture zooms out about the middle of the free area until it clears (at most 30 percent, never to leave the stage smaller than that).
    if (corner.w > 0 && corner.h > 0) {
      const under = (f) => U.some((p) => f.axisX + p.x * f.k < corner.w + 6 && f.axisY - p.y * f.k < corner.h + 6);
      for (let n = 0; under(fr) && n < 12; n++) { const k = fr.k * 0.97; fr = { k, axisX: free.cx - ((box.x0 + box.x1) / 2) * k, axisY: free.cy + ((box.y0 + box.y1) / 2) * k }; }
    }
    fit = { ...fr, free, W, H };
    focusFit = focusTarget ? focusFrameOf(focusTarget) : null;
    const g = frameGoal();
    if (g) { frSpr.set(g); if (snap || !framed || reducedMotion) frSpr.snap(); framed = true; }
    lastView = '';
  }
  // The framing of a focus target inside the free rectangle: the target's own figure (head and name tag included) or the
  // whole boss, centred in it and a little closer than the stage view but never by much (maxK). Only the target's points
  // are framed: fitting every hero centred the middle of the group, so a click on a hero at the side showed another one.
  function focusFrameOf(target) {
    if (!fit) return null;
    const f = focusPoint(target);
    if (!f) return null;
    const isBoss = target.kind === 'boss';
    const e = isBoss ? null : players.get(target.id);
    const pts = isBoss ? bossPoints() : e ? playerPoints(e.spot, e.headY + 0.1) : [];
    if (!pts.length) return null;
    const maxK = fit.k * (isBoss ? 2.1 : 1.6);
    // The frame is fitted for a camera at the stage's distance. A viewer who zoomed IN keeps that closeness (the angle and perspective), but the
    // frame gives the zoom back (k * D / stage distance) so the target still fits the free area; a zoom OUT is kept as it is.
    const fr = fitFrame(uBox(uOf(f.v, pts)), fit.free, maxK);
    return { ...fr, k: fr.k * Math.min(1, (focusDist ?? cam().distance) / cam().distance) };
  }
  function applyView() {
    if (!fit) return;
    const W = fit.W, H = fit.H;
    const s = frSpr.value, w = viewWindow({ k: s.k, axisX: s.ax, axisY: s.ay }, W, H);
    const key = [w.fullW, w.fullH, w.offX, w.offY, W, H].map((n) => Math.round(n * 100)).join(',');
    if (key === lastView) return;
    lastView = key;
    camera.aspect = w.fullW / w.fullH;
    camera.setViewOffset(w.fullW, w.fullH, w.offX, w.offY, w.w, w.h);
    camera.updateProjectionMatrix();
  }
  // How far the framing has glided from the stage view to the focus view, 0..1 (debug / tests).
  function focusBlend() {
    if (!focusFit || !fit) return 0;
    const s = frSpr.value, d = (a) => Math.hypot(a.k - fit.k, (a.ax ?? a.axisX) - fit.axisX, (a.ay ?? a.axisY) - fit.axisY), den = d(focusFit);
    return den < 1e-6 ? 1 : clamp(d(s) / den, 0, 1);
  }
  function setInsets(next) {
    insets = cleanInsets(next);
    corner = { w: Math.max(0, Number(next?.corner?.w) || 0), h: Math.max(0, Number(next?.corner?.h) || 0) };
    refit();
    applyView();
  }

  // ---------- environment ----------
  function loadEnvironment(theme) {
    if (env) { trimGuestPlinths(3); scene.remove(env.root); env.dispose(); }
    scene.fog = null; scene.background = null;
    env = createEnvironment(theme, { THREE, renderer, scene, camera, colorScheme: scheme, sky, reducedMotion, quality: 'high' });
    envSkyKey = '';
    envTheme = theme;
    stage = { ...env.stage, players: [], plinths: [...env.stage.plinths] };
    scene.add(env.root);
    if (env.background != null) scene.background = typeof env.background === 'number' ? new THREE.Color(env.background) : env.background;
    scene.fog = env.fog ?? null;
    pushSky(true);
    applyCameraLimits();
    const c = cam();
    controls.target.copy(targetVec(c.target));
    snapCamera(targetVec(c.target), c.distance, defaultPolar(), defaultAzimuth());
    focusTarget = null;
    plinthAt.length = 0; ringKey = '';
    layoutPlayers(true);
    if (bossEnt) bossEnt.group.position.copy(targetVec(bossSpot()));
    focusFit = null;
    if (bossEnt) buildClash();
    refit(true);
  }

  // ---------- players ----------
  // A hero is a voxel character (src/voxel/character.js) standing in e.group, facing +z. When it cannot be built, e.char stays null and
  // e.stand is a placeholder figure (the error is logged); the next loadout change tries the real model again.
  function makePlayer(id) {
    const group = new THREE.Group();
    const shadow = new THREE.Group();
    for (const [r, o] of [[0.55, 0.14], [0.36, 0.2]]) {
      const m = new THREE.Mesh(new THREE.CircleGeometry(r, 20), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: o, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
      m.rotation.x = -Math.PI / 2; m.position.y = 0.02; shadow.add(m);
    }
    const ring = ringMesh(0.62, 0.74, playerColor(id), 0.95);
    const hover = ringMesh(0.58, 0.64, '#ffffff', 0.5);
    const markerMat = new THREE.MeshBasicMaterial({ map: markerTex, color: playerColor(id), transparent: true, alphaTest: 0.4, side: THREE.DoubleSide });
    const marker = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.28), markerMat);
    marker.position.y = 2.3;
    const markerPivot = new THREE.Group(); // copies the camera's rotation (see facing)
    markerPivot.add(marker);
    group.add(shadow, ring, hover, markerPivot);
    facing.add(markerPivot);
    scene.add(group);
    const e = { id, group, shadow, ring, hover, marker, markerPivot, char: null, stand: null, boost: createBoost(), glowK: -1, yaw: 0, aim: 0, face: 0, rest: null, radius: 0.45, spot: new THREE.Vector3(), pos: new THREE.Vector3(), place: 0, loadout: {}, auraKey: null, aura: null, headY: 1.5, hop: 0, lift: 0, selected: false, hovered: false, isMe: false, phase: Math.max(0, PLAYERS.findIndex((p) => p.id === id)) * 0.9, state: null, driven: false };
    return e;
  }
  function ringMesh(r0, r1, color, opacity) {
    const m = new THREE.Mesh(new THREE.RingGeometry(r0, r1, 40), new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
    m.rotation.x = -Math.PI / 2; m.position.y = 0.04; m.visible = false;
    return m;
  }
  function dropVoxel(e) {
    if (!e.char) return;
    e.group.remove(e.char.root);
    try { e.char.dispose(); } catch (err) { console.warn('ranked-game: character dispose', err); }
    e.char = null;
  }
  // Create or re-dress the hero's character; a model that cannot be built is logged and replaced by a placeholder.
  function dressVoxel(e, loadout, appearance) {
    try {
      if (!e.char) {
        e.char = createCharacter({ THREE, player: e.id, loadout, reducedMotion, ...(appearance ? { appearance } : null) });
        e.rest = null; // the step plays the stance (or idle) the fight calls for
        e.group.add(e.char.root);
        e.char.update(e.phase); // heroes do not breathe in sync
        dropStand(e);
      } else {
        e.char.setLoadout(loadout);
        if (appearance) e.char.setAppearance?.(appearance); // the rig may not have it yet
      }
      prepareMaterials(e.char.root, e.boost); e.glowK = -1;
      const b = e.char.bounds();
      e.headY = Math.max(1.2, b.height); e.radius = Math.max(0.3, b.radius ?? 0.45);
    } catch (err) {
      console.error('ranked-game: voxel character failed for ' + e.id + ', showing a placeholder', err);
      dropVoxel(e);
      if (!e.stand) { e.stand = createPlaceholderHero(playerColor(e.id)); e.group.add(e.stand.root); prepareMaterials(e.stand.root, e.boost); }
      e.headY = 1.4; e.radius = 0.45;
    }
    e.shadow.scale.setScalar(Math.max(0.8, e.radius / 0.45));
  }
  function dropStand(e) { if (!e.stand) return; e.group.remove(e.stand.root); e.stand.dispose(); e.stand = null; }
  function disposePlayer(e) {
    scene.remove(e.group);
    facing.delete(e.markerPivot);
    facing.delete(e.aura?.glow?.group);
    dropVoxel(e);
    dropStand(e);
    if (e.aura) { e.group.remove(e.aura.group); e.aura.dispose(); }
    e.marker.material.map = null; // owned by the scene, shared by every hero
    disposeTree(e.group);
  }
  // The heroes stand on a ring round the boss, each at the angle of where the player is (src/env/combat.js ringLayout, from state.locations and the
  // board's places). The env's spots (stage.players) are moved in place and its plinths (stage.plinths, three groups) follow; the heroes walk to
  // their spots and the plinths slide the same way (instantly under reduced motion). The cracks and the framing follow the spots.
  let ringKey = '', ring = null;
  const plinthAt = []; // where each plinth group is now (it eases to stage.players[i])
  // The environment owns the three decorated podium plinths; the scene owns the plain guest seats.
  function trimGuestPlinths(count) {
    while (stage.plinths.length > count) {
      const g = stage.plinths.pop(); g.removeFromParent(); disposeTree(g);
    }
    plinthAt.length = Math.min(plinthAt.length, count);
  }
  function syncPlinths() {
    stage.players = ring.players;
    trimGuestPlinths(ring.players.length);
    while (stage.plinths.length < ring.players.length) {
      const { x, y, z } = ring.players[stage.plinths.length];
      // the raid stands on the ground: an empty group keeps the plinth list in step with the spots
      const g = new THREE.Group();
      if (y > 0) { const pad = new THREE.Mesh(new THREE.BoxGeometry(PLINTH.w, y, PLINTH.d), new THREE.MeshStandardMaterial({ color: 0x656171 })); pad.position.y = y / 2; g.add(pad); }
      g.position.set(x, 0, z);
      env.root.add(g); stage.plinths.push(g);
    }
  }
  function layoutPlayers(snap) {
    if (!stage) return;
    const places = {};
    for (const e of players.values()) places[e.id] = e.place;
    const b = stage.boss;
    ring = ringLayout(state.locations ?? {}, places, { x: b.x, z: b.z, boss: b.y, bossWidth: bossEnt ? bossEnt.width : undefined, raid: stage.raid });
    syncPlinths();
    stage.players.forEach((t, i) => {
      plinthAt[i] ??= new THREE.Vector3(t.x, 0, t.z);
      if (snap || reducedMotion) { plinthAt[i].set(t.x, 0, t.z); stage.plinths?.[i]?.position.set(t.x, 0, t.z); }
    });
    for (const [i, plinth] of ring.plinths.entries()) {
      if (plinth.id == null) continue;
      const e = players.get(plinth.id), s = stage.players[i];
      e.spot.set(s.x, s.y, s.z);
      e.face = faceYaw(e.spot, bossSpot(), { cap: Math.PI, floor: 0 }); // every hero faces the boss
      if (snap || reducedMotion) { e.pos.copy(e.spot); e.group.position.copy(e.pos); e.yaw = e.face + e.aim; }
    }
    const key = stage.players.map((s) => s.x.toFixed(2) + ',' + s.z.toFixed(2)).join('|');
    if (key !== ringKey) { ringKey = key; if (bossEnt) buildClash(); refit(snap); }
  }
  // the boss turns a little towards the leader (1st place), to its side of the camera, in three-quarter view
  function bossFaceYaw() {
    const lead = stage.players[0];
    return lead ? faceYaw(bossSpot(), lead, { cap: BOSS_TURN, floor: BOSS_TURN_MIN }) : 0;
  }
  function applyAura(e, spec, key) {
    if (e.auraKey === key) return;
    e.auraKey = key;
    if (e.aura) { e.group.remove(e.aura.group); facing.delete(e.aura.glow?.group); e.aura.dispose(); e.aura = null; }
    if (!spec) return;
    e.aura = createAura(spec, { reduced: reducedMotion, scheme, height: Math.max(1.9, e.headY * 1.2) });
    e.group.add(e.aura.group); // the group stands at the feet and never turns, so the camera-facing glow stays square
    if (e.aura.glow) facing.add(e.aura.glow.group);
  }
  function updatePlayerState(e, p) {
    e.state = p;
    e.place = p.place;
    e.isMe = state.me === p.id;
    const loadout = p.loadout ?? {};
    const key = loadoutKey(loadout) + '|' + appearanceKey(p.appearance);
    if (key !== e.sKey) { dressVoxel(e, loadout, p.appearance); e.sKey = key; e.loadout = loadout; }
    const auraId = loadout.aura ?? null;
    const spec = p.aura ?? (auraId ? itemArt(auraId)?.aura ?? null : null);
    applyAura(e, spec, (p.aura ? JSON.stringify(p.aura) : auraId) + '|' + Math.round(e.headY * 10));
    e.marker.visible = e.isMe;
  }
  // ---------- boss ----------
  // The boss is a voxel model (src/voxel/bosses/<id>.js, one state per number of heroes still to strike; a missing state falls
  // back to the next higher one), wrapped by createVoxelBoss (voxels.js). With no module, or when it fails to build, a plain placeholder
  // stands in (the error is logged). Its outline hull is a rim tinted by fx.glow (ink in the light scheme), so it reads against busy
  // backdrops (meadow trees, lava, stained glass).
  const RIM = { full: 0.74, beaten: 0.4 };
  const rimOf = (e) => (scheme === 'light' ? INK : lighten(e.fx.glow ?? '#d8d0ff', RIM.full));
  function showBossState(e, n) {
    e.vox.show(n); e.n = n;
    const v = e.vox.view;
    e.height = v.height; e.width = v.width;
    e.bar.position.set(0, e.height + 0.3, Math.max(0, v.box.max.z) + 0.1); // in front of a voxel body, so its top edge never hides the hearts
    if (bossEnt === e) { layoutPlayers(false); refit(); } // the key points depend on the boss's height, and the ring turns for its width
  }
  function buildBoss(b) {
    const mod = voxelBoss(b.id);
    const fx = mod?.fx ?? {};
    let vox = null;
    try {
      if (!mod) throw new Error('no voxel module for boss ' + b.id);
      vox = createVoxelBoss(mod, { stand: fit0.scale, outlineColor: scheme === 'light' ? INK : lighten(fx.glow ?? '#d8d0ff', RIM.full) });
    } catch (err) {
      console.error('ranked-game: voxel boss ' + b.id + ' failed, showing a placeholder', err);
      vox = createPlaceholderBoss(b.id);
    }
    const group = new THREE.Group(), inner = new THREE.Group();
    inner.add(vox.root);
    group.add(inner);
    const e = { id: b.id, vox, group, inner, glow: null, ambient: null, n: 3, back: 0, fx, hp: 1, remaining: 3, total: 3, override: null, beaten: false, blend: 0, pinned: null, shake: 0, flash: 0, glowK: -1, clip: 'idle', clipT: 0, selected: false, hovered: false, phase: 0, width: 1, height: 1 };
    const { width, height } = vox;
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(width * 0.4, 24), new THREE.MeshBasicMaterial({ color: 0, transparent: true, opacity: 0.25, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.02;
    e.ring = ringMesh(width * 0.42, width * 0.42 + 0.12, '#ff6a8c', 0.95);
    e.hover = ringMesh(width * 0.4, width * 0.4 + 0.07, '#ffffff', 0.5);
    group.add(shadow, e.ring, e.hover);
    if (fx.glow) { e.glow = createGlow({ color: fx.glow, size: Math.max(width, height) * 1.6, opacity: 0.4, back: 0.3 }); e.glow.group.position.y = height * 0.5; e.glow.setScheme(scheme); group.add(e.glow.group); facing.add(e.glow.group); }
    const kind = AMBIENT[fx.particles];
    if (kind) {
      const g = fx.glow ?? '#ffffff';
      e.ambient = createParticles({ shape: kind.shape, colors: kind.colors(g), count: 36, motion: kind.motion, radius: width * 0.5, height: height * 1.15, size: kind.size, speed: kind.speed, life: [2.5, 4.5], additive: kind.additive, reduced: reducedMotion, scheme });
      group.add(e.ambient.object);
    }
    // heroes still to strike, as hearts above the head
    e.bar = new THREE.Group();
    e.hearts = createHearts(0.045);
    e.bar.add(e.hearts.mesh);
    group.add(e.bar); facing.add(e.bar);
    scene.add(group);
    if (stage) group.position.copy(targetVec(bossSpot()));
    showBossState(e, 3);
    return e;
  }
  function disposeBoss(e) {
    disposeClash();
    scene.remove(e.group);
    facing.delete(e.glow?.group); facing.delete(e.bar); e.hearts.dispose();
    e.vox.dispose();
    e.ambient?.dispose(); e.glow?.dispose();
    disposeTree(e.group);
  }

  // ---------- sky ----------
  // A Sky from the shell, made safe. null when there is none.
  function normaliseSky(s) {
    if (!s || typeof s !== 'object') return null;
    const phase = PHASES.includes(s.phase) ? s.phase : (s.scheme === 'light' ? 'day' : 'night');
    const daylight = Number.isFinite(s.daylight) ? clamp01(s.daylight, 0, 1) : (phase === 'day' ? 1 : phase === 'night' ? 0 : 0.4);
    return { ...s, phase, daylight, ...cleanWeather(s), scheme: s.scheme === 'light' || s.scheme === 'dark' ? s.scheme : (phase === 'day' || phase === 'dawn' ? 'light' : 'dark') };
  }
  // The environment follows the Sky in place: env.setSky(sky) when it has it, else setColorScheme (light = day, dark = night).
  function pushSky(force) {
    if (!env) return;
    const key = skyKey(sky) + '|' + scheme;
    if (!force && key === envSkyKey) return;
    const schemeChanged = force || !envSkyKey.endsWith('|' + scheme);
    envSkyKey = key;
    if (env.setSky) env.setSky(sky);
    else if (schemeChanged) env.setColorScheme?.(scheme);
    if (env.fog !== undefined) scene.fog = env.fog ?? null; // setSky may have replaced the fog object
  }

  // ---------- state ----------
  function setState(next) {
    state = { ...state, ...next };
    sky = normaliseSky(state.sky) ?? skyForScheme(state.colorScheme === 'light' ? 'light' : 'dark');
    const newScheme = sky.scheme;
    const schemeChanged = newScheme !== scheme;
    scheme = newScheme;
    const theme = state.theme ?? 'haunted';
    if (theme !== envTheme) loadEnvironment(theme);
    else pushSky(false);
    const [dark, light] = LIFT[theme] ?? LIFT.haunted;
    liftGoal = search().has('lift') ? Number(search().get('lift')) : dark + (light - dark) * sky.daylight; // ?lift= for A/B shots
    if (liftNow === null || reducedMotion) { liftNow = liftGoal; setLift(liftNow); }
    if (schemeChanged) {
      for (const e of players.values()) e.aura?.setScheme(scheme);
      tintClash();
      if (bossEnt) { bossEnt.glow?.setScheme(scheme); bossEnt.ambient?.setScheme(scheme); bossEnt.vox?.setOutlineColor(rimOf(bossEnt)); }
    }
    // the boss first: the ring turns for its width
    // boss
    const b = state.boss;
    if (!b) { if (bossEnt) { disposeBoss(bossEnt); bossEnt = null; } }
    else {
      if (bossEnt && bossEnt.id !== b.id) { disposeBoss(bossEnt); bossEnt = null; }
      if (!bossEnt) { bossEnt = buildBoss(b); bossEnt.blend = b.beaten ? 1 : 0; ringKey = ''; refit(); } // the next layoutPlayers draws its cracks
      const total = Math.max(1, Math.min(6, b.total ?? 3));
      bossEnt.hp = hpFill(b.hp); bossEnt.beaten = Boolean(b.beaten); bossEnt.total = total; bossEnt.idle = Boolean(b.idle);
      bossEnt.remaining = clamp(Math.round(Number.isFinite(b.remaining) ? b.remaining : b.beaten ? 0 : (Number.isFinite(b.hp) ? b.hp : 1) * total), 0, total);
    }
    // players
    const heroes = stageRoster(state.players ?? [], state);
    const ids = new Set(heroes.map((p) => p.id));
    for (const [id, e] of players) if (!ids.has(id)) { disposePlayer(e); players.delete(id); }
    const fresh = [];
    for (const p of heroes) {
      let e = players.get(p.id);
      if (!e) { e = makePlayer(p.id); players.set(p.id, e); fresh.push(e); }
      updatePlayerState(e, p);
    }
    layoutPlayers(false);
    for (const e of fresh) { e.pos.copy(e.spot); e.group.position.copy(e.pos); e.yaw = e.face; }
    // selection
    const sel = state.selected;
    for (const e of players.values()) e.selected = sel?.kind === 'player' && sel.id === e.id;
    if (bossEnt) bossEnt.selected = sel?.kind === 'boss' && sel.id === bossEnt.id;
  }

  // ---------- picking ----------
  // Heroes and the boss are picked by casting the ray at their meshes (boxes first, then triangles).
  const raycaster = new THREE.Raycaster(), ndc = new THREE.Vector2();
  function pick(clientX, clientY) {
    const r = canvas.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    let best = null;
    const consider = (d, target) => { if (!best || d < best.d) best = { d, target }; };
    for (const e of players.values()) {
      const hit = rayHit(raycaster, (e.char ?? e.stand)?.root ?? e.group, 0.12);
      if (hit) consider(hit.distance, { kind: 'player', id: e.id });
    }
    if (bossEnt) { const hit = rayHit(raycaster, bossEnt.vox.root, 0.2); if (hit) consider(hit.distance, { kind: 'boss', id: bossEnt.id }); }
    return best?.target ?? null;
  }
  const same = (a, b) => (a === b) || (a && b && a.kind === b.kind && a.id === b.id);
  let down = null, pointer = null;
  const onDown = (ev) => {
    grabCamera();
    down = { x: ev.clientX, y: ev.clientY, t: performance.now() };
  };
  let pickDirty = false, pickTick = 0;
  const onMove = (ev) => { pointer = { x: ev.clientX, y: ev.clientY, buttons: ev.buttons }; pickDirty = true; };
  const onLeave = () => { pointer = null; setHover(null); };
  const onUp = (ev) => {
    if (!down) return;
    const moved = Math.hypot(ev.clientX - down.x, ev.clientY - down.y), quick = performance.now() - down.t < 600;
    down = null;
    if (moved > 5 || !quick) return;
    const t = pick(ev.clientX, ev.clientY);
    emit('select', t ?? { kind: null, id: null });
  };
  const onDbl = () => resetCamera(true);
  function setHover(t) {
    if (same(t, hoverTarget)) return;
    hoverTarget = t;
    canvas.style.cursor = t ? 'pointer' : '';
    emit('hover', t);
  }
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('wheel', grabCamera, { passive: true });
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointerleave', onLeave);
  canvas.addEventListener('dblclick', onDbl);

  // ---------- one-shot effects ----------
  const worldOf = (e, y = 0) => e.group.position.clone().add(new THREE.Vector3(0, y, 0));
  function burst(at, opts) {
    const p = createParticles({ motion: 'burst', scheme, gravity: 2.5, ...opts });
    p.object.position.copy(at);
    fxLayer.add(p.object);
    transients.push({ update: (dt) => { p.update(dt); return !p.done; }, end: () => { fxLayer.remove(p.object); p.dispose(); } });
  }
  function flashGlow(at, color, size, dur, face = true) {
    const g = createGlow({ color, size, opacity: 0.8, back: 0 });
    g.setScheme(scheme);
    g.group.position.copy(at);
    fxLayer.add(g.group); if (face) facing.add(g.group);
    let t = 0;
    transients.push({ update: (dt) => { t += dt; const p = t / dur; g.setOpacity(0.8 * (1 - p)); g.mesh.scale.setScalar(0.5 + p); return p < 1; }, end: () => { fxLayer.remove(g.group); facing.delete(g.group); g.dispose(); } });
  }
  function groundRing(at, color, from, to, dur) {
    const m = ringMesh(0.9, 1, color, 1); m.visible = true; m.position.y = 0.05;
    const g = new THREE.Group(); g.add(m); g.position.copy(at); fxLayer.add(g);
    let t = 0;
    transients.push({ update: (dt) => { t += dt; const p = clamp(t / dur, 0, 1); g.scale.setScalar(from + (to - from) * easeInOut(p)); m.material.opacity = 1 - p; return p < 1; }, end: () => { fxLayer.remove(g); disposeTree(g); } });
  }
  // A timed effect with a tick(p, dt) callback; resolves its promise at the end.
  function timed(dur, tick, end, ambient = false) {
    return new Promise((resolve) => {
      let t = 0;
      transients.push({ ambient, update: (dt) => { t += dt; tick(clamp(t / dur, 0, 1), dt); return t < dur; }, end: () => { end?.(); resolve(); } });
    });
  }
  const playerEnt = (id) => players.get(id) ?? [...players.values()][0] ?? null;

  // Real effects (a hit from progress, beaten, promotion, unlock) take priority over the ambient fight: starting one cancels the ambient beat
  // in flight, and the ambient beats wait while one runs and a moment after (see ambientTick).
  let effectsBusy = 0;
  function play(effect = {}) {
    cancelAmbient();
    effectsBusy++; calm = BEATS.PAUSE_AFTER_EFFECT;
    const done = () => { effectsBusy--; calm = BEATS.PAUSE_AFTER_EFFECT; };
    let p;
    try { p = runEffect(effect); } catch (err) { done(); throw err; }
    return p.then((v) => { done(); return v; }, (err) => { done(); throw err; });
  }
  function runEffect(effect) {
    const e = effect.player ? playerEnt(effect.player) : null;
    switch (effect.type) {
      case 'swing': return e && bossEnt && !reducedMotion ? strike(e, { light: true }) : Promise.resolve(); // the ambient beats, for previews (see ambientTick)
      case 'counter': return e && bossEnt && !reducedMotion ? counter(e) : Promise.resolve();
      case 'hit': return playHit(e);
      case 'beaten': return playBeaten();
      case 'promotion': return playPromotion(e);
      case 'unlock': return playUnlock(e, effect.item);
      default: return Promise.resolve();
    }
  }
  function reducedFlash(target, color) {
    if (!target) return Promise.resolve();
    flashGlow(worldOf(target, 1), color, 2.4, 0.6);
    return timed(0.6, () => {});
  }
  // Effects map onto the models' clips: a hit is the striking hero's attack, then the boss's hit; beaten holds the boss's defeated pose
  // (and the heroes cheer); a promotion or unlock makes that hero cheer.
  const clip = (e, name) => { try { Promise.resolve(e.char?.play(name)).catch(() => {}); } catch (err) { console.warn('ranked-game: clip ' + name, err); } };
  const bossClip = (b, name) => { b.clip = name; b.clipT = 0; };
  // A hero's swing at the boss: the hero turns in and lunges, the blow lands (a hit spark on the boss, its stagger). light = the ambient kind
  // (a small step in, a small spark, a light stagger); the real hit (goal progress) steps in further and hits hard.
  function strike(e, { light = false } = {}) {
    const boss = bossEnt;
    if (!boss) return Promise.resolve();
    if (reducedMotion) return light ? Promise.resolve() : reducedFlash(boss, '#ffffff');
    const from = e ? e.spot.clone() : null, bpos = boss.group.position.clone();
    const dur = light ? 1.0 : 1.25, at = light ? 0.5 : 0.4; // the blow lands at 0.5 s either way (the attack clip's strike key)
    let hit = false;
    const toBoss = from ? bpos.clone().sub(from).setY(0) : null;
    if (e) {
      e.driven = true;
      if (e.char) { e.aim = clamp(Math.atan2(toBoss.x, toBoss.z) - e.face, -0.4, 0.4); clip(e, 'attack'); }
    }
    const reach = e ? clamp(toBoss.length() - (boss.width * 0.5 + 0.9), 0, light ? SWING_STEP : HIT_STEP) : 0; // the hero stays near its plinth: a step in, never through the others
    const step = e ? toBoss.clone().normalize().multiplyScalar(reach) : null;
    const run = timed(dur, (p) => {
      if (e && from) {
        const lunge = p < at ? easeInOut(p / at) : 1 - easeInOut((p - at) / (1 - at));
        e.pos.copy(from).addScaledVector(step, lunge);
        if (!e.char) e.hop = Math.sin(Math.PI * Math.min(p / at, 1)) * 0.4;
      }
      if (!hit && p >= at) {
        hit = true;
        boss.flash = light ? 0.5 : 1; boss.shake = light ? 0.45 : 1;
        if (!light || boss.clip === 'idle') bossClip(boss, 'hit');
        const side = from ? from.clone().sub(bpos).setY(0).normalize().multiplyScalar(boss.width * 0.3) : new THREE.Vector3();
        const spot = bpos.clone().add(side).add(new THREE.Vector3(0, boss.height * 0.55, 0));
        burst(spot, { shape: 'spark', colors: ['#fff3a0', '#ffffff', '#ff9a3a'], count: light ? 12 : 28, speed: light ? 1.6 : 2.2, size: light ? 0.13 : 0.16, life: [0.4, 0.8] });
        flashGlow(spot, '#fff3a0', light ? 1.3 : 2.2, light ? 0.25 : 0.35);
      }
    }, () => { if (e) { e.hop = 0; e.driven = false; e.aim = 0; if (!light) e.pos.copy(e.spot); } }, light);
    return run;
  }
  const playHit = (e) => strike(e);
  // The boss fights back: its attack clip at a hero, which recoils with the hit clip (knocked back a step, a spark, a red flash).
  function counter(e) {
    const boss = bossEnt;
    if (!boss || !e || reducedMotion) return Promise.resolve();
    const dur = 1.3, at = 0.45 / dur, from = e.spot.clone(), away = from.clone().sub(boss.group.position).setY(0).normalize().multiplyScalar(0.5);
    e.driven = true;
    bossClip(boss, 'attack');
    let hit = false;
    return timed(dur, (p) => {
      if (!hit && p >= at) {
        hit = true;
        clip(e, 'hit');
        const spot = worldOf(e, 1.0);
        burst(spot, { shape: 'spark', colors: ['#ffb0a0', '#ffffff', '#ff6a5a'], count: 14, speed: 1.8, size: 0.13, life: [0.4, 0.8] });
        flashGlow(spot, '#ff8a7a', 1.5, 0.3);
      }
      const k = p < at ? 0 : clamp((p - at) / 0.5, 0, 1), push = k < 0.25 ? easeInOut(k / 0.25) : 1 - easeInOut((k - 0.25) / 0.75); // thrown back, then back in place
      e.pos.copy(from).addScaledVector(away, push);
      if (!e.char) e.hop = (hit && k < 0.3 ? Math.sin(Math.PI * k / 0.3) * 0.3 : 0);
    }, () => { e.hop = 0; e.driven = false; e.pos.copy(from); }, true);
  }
  function playBeaten() {
    if (!bossEnt) return Promise.resolve();
    const boss = bossEnt;
    if (reducedMotion) { boss.blend = boss.beaten ? 1 : boss.blend; return reducedFlash(boss, '#ffd24a'); }
    boss.pinned = 0; boss.override = Math.max(1, boss.remaining); // keep the hurt look until the final blow lands
    let done = false;
    return timed(2.6, (p) => {
      if (p < 0.46) {
        boss.shake = 0.4 + p * 1.2; boss.flash = (Math.sin(p * 40) + 1) / 2 * 0.7;
        if (boss.clip === 'idle') bossClip(boss, 'hit'); // keep reeling until it falls
      } else if (!done) {
        done = true;
        const at = worldOf(boss, boss.height * 0.5);
        burst(at, { shape: 'star', colors: ['#ffd24a', '#ffffff', boss.fx.glow ?? '#ff6a8c'], count: 70, speed: 3.2, size: 0.2, life: [0.8, 1.6] });
        burst(at, { shape: 'ember', colors: ['#ffb03a', '#ff6a3a'], count: 50, speed: 2, size: 0.12, life: [1, 2] });
        flashGlow(at, '#ffffff', boss.height * 2.2, 0.8);
        groundRing(boss.group.position, '#ffd24a', 0.5, boss.width * 2.2, 1);
        boss.shake = 0; boss.flash = 0; boss.pinned = null; boss.override = null; boss.blend = Math.min(boss.blend, 0);
        bossClip(boss, 'defeated');
        for (const h of players.values()) clip(h, 'cheer');
      }
    }, () => { boss.pinned = null; boss.override = null; boss.shake = 0; boss.flash = 0; });
  }
  function playPromotion(e) {
    if (!e) return Promise.resolve();
    if (reducedMotion) return reducedFlash(e, '#ffd24a');
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 4, 20, 1, true), new THREE.MeshBasicMaterial({ color: '#ffe27a', transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    col.position.copy(e.group.position).add(new THREE.Vector3(0, 2, 0));
    fxLayer.add(col);
    burst(e.group.position.clone(), { shape: 'star', colors: ['#ffd24a', '#fff6c0', '#ffffff'], count: 46, speed: 1.6, size: 0.18, life: [1.2, 2.2], gravity: -0.4 });
    groundRing(e.group.position, '#ffd24a', 0.6, 3, 1.1);
    clip(e, 'cheer');
    return timed(2, (p) => {
      if (!e.char) e.hop = Math.abs(Math.sin(p * Math.PI * 2)) * 0.5 * (1 - p);
      col.material.opacity = 0.6 * (1 - p); col.scale.set(1 - p * 0.5, 1, 1 - p * 0.5);
    }, () => { e.hop = 0; fxLayer.remove(col); disposeTree(col); });
  }
  function playUnlock(e, item) {
    if (!e) return Promise.resolve();
    const id = item?.id ?? item, color = rarityOf(itemById(id)?.rarity)?.color ?? '#ffd24a';
    if (reducedMotion) return reducedFlash(e, color);
    burst(worldOf(e, 1), { shape: 'spark', colors: [color, '#ffffff'], count: 34, speed: 1.8, size: 0.15, life: [0.7, 1.3] });
    groundRing(e.group.position, color, 0.5, 2.4, 0.9);
    flashGlow(worldOf(e, 1), color, 2.6, 0.5);
    clip(e, 'cheer');
    return timed(1.2, (p) => { if (!e.char) e.hop = Math.sin(Math.PI * Math.min(p / 0.4, 1)) * 0.3 * (p < 0.4 ? 1 : 0); }, () => { e.hop = 0; });
  }

  // ---------- the clash: cracks and a threat arc on the ground between the boss and the party ----------
  // What ties the two sides together in a still picture: jagged glowing cracks run from the boss's pedestal to every hero's plinth, a dashed
  // threat arc curves round the boss's front, and a scorch glows under its feet where the fight is. Tinted by the boss's glow with a hot
  // core (additive in the dark, ink in daylight); they fade out when there is no fight (an idle or beaten boss). Static under reduced motion.
  // stage.pad (optional, world units) is the radius of the boss's own pedestal, where the cracks start.
  let clash = null, clashK = 0;
  function disposeClash() {
    if (!clash) return;
    scene.remove(clash.group);
    disposeTree(clash.group);
    clash = null;
  }
  function buildClash() {
    disposeClash();
    if (!stage || !bossEnt) return;
    const b = bossSpot(), spots = stage.players, pad = Number.isFinite(stage.pad) ? stage.pad : 1.2;
    let seed = 7; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    const wide = { pos: [], idx: [] }, core = { pos: [], idx: [] };
    const quad = (t, ax, az, bx, bz, w0, w1) => {
      const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz) || 1, nx = -dz / len, nz = dx / len, i = t.pos.length / 3;
      t.pos.push(ax + nx * w0, 0, az + nz * w0, ax - nx * w0, 0, az - nz * w0, bx + nx * w1, 0, bz + nz * w1, bx - nx * w1, 0, bz - nz * w1);
      t.idx.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
    };
    const crack = (x, z, ang, steps, w) => { // a jagged line that thins out, with a branch or two
      for (let k = 0; k < steps; k++) {
        const a = ang + (rnd() - 0.5) * 0.7, l = 0.4 + rnd() * 0.25, nx = x + Math.sin(a) * l, nz = z + Math.cos(a) * l, w0 = w * (1 - k / (steps + 1)), w1 = w * (1 - (k + 1) / (steps + 1));
        quad(wide, x, z, nx, nz, w0, w1); quad(core, x, z, nx, nz, w0 * 0.38, w1 * 0.38);
        if (k > 0 && k < steps - 1 && rnd() < 0.4 && w > 0.05) crack(nx, nz, a + (rnd() < 0.5 ? -1 : 1) * (0.7 + rnd() * 0.4), Math.max(1, Math.round(steps / 2.4)), w * 0.55);
        x = nx; z = nz;
      }
    };
    spots.forEach((s, i) => {
      const dx = s.x - b.x, dz = s.z - b.z, d = Math.hypot(dx, dz), ang = Math.atan2(dx, dz), r0 = pad - 0.1, r1 = Math.max(r0 + 0.6, d - PLINTH.front - 0.1);
      const sx = b.x + Math.sin(ang) * r0, sz = b.z + Math.cos(ang) * r0;
      crack(sx, sz, ang, Math.max(2, Math.round((r1 - r0) / 0.45)), i === 0 ? 0.28 : 0.22);
      if (i > 0) crack(sx, sz, ang + (i === 1 ? 0.3 : -0.3), 3, 0.15); // a second, shorter fork towards the flanks
    });
    // the threat arc: dashes on a ring round the boss's front (the camera's side), between the pedestal and the plinths
    const mid = 0, R = Math.max(2.6, pad + 0.55);
    for (let a = mid - 1.3; a < mid + 1.3; a += 0.17) { const q = [b.x + Math.sin(a) * R, b.z + Math.cos(a) * R, b.x + Math.sin(a + 0.1) * R, b.z + Math.cos(a + 0.1) * R]; quad(wide, ...q, 0.09, 0.09); quad(core, ...q, 0.035, 0.035); }
    const mk = (t, opts) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(t.pos, 3)); g.setIndex(t.idx);
      const m = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, ...opts });
      const mesh = new THREE.Mesh(g, m); mesh.position.y = 0.05; return mesh;
    };
    const lines = mk(wide), hot = mk(core);
    const smat = new THREE.MeshBasicMaterial({ map: glowTexture(), color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    const scorch = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), smat);
    scorch.rotation.x = -Math.PI / 2; scorch.position.set(b.x, 0.045, b.z + 0.2); scorch.scale.set(7, 7, 1);
    const group = new THREE.Group(); group.add(scorch, lines, hot);
    scene.add(group);
    clash = { group, mat: lines.material, hot: hot.material, smat };
    tintClash();
  }
  function tintClash() {
    if (!clash) return;
    const glow = bossEnt?.fx?.glow ?? '#ff6a8c', light = scheme === 'light', blend = light ? THREE.NormalBlending : THREE.AdditiveBlending;
    clash.mat.color.set(light ? '#4a1f3a' : lighten(glow, 0.15)); clash.hot.color.set(light ? '#1a0a18' : lighten(glow, 0.8)); clash.smat.color.set(light ? '#4a2038' : glow);
    for (const m of [clash.mat, clash.hot, clash.smat]) { m.blending = blend; m.needsUpdate = true; }
  }
  function updateClash(dt, mode) {
    if (!clash) return;
    const want = mode === 'fight' ? 1 : 0;
    clashK += (want - clashK) * (reducedMotion ? 1 : 1 - Math.exp(-3 * dt));
    if (Math.abs(want - clashK) < 1e-3) clashK = want;
    const pulse = reducedMotion ? 1 : 0.84 + 0.16 * Math.sin(time * 2.2), light = scheme === 'light';
    clash.group.visible = clashK > 0.002;
    clash.mat.opacity = clashK * (light ? 0.5 : 0.8) * pulse; clash.hot.opacity = clashK * (light ? 0.7 : 0.95) * pulse; clash.smat.opacity = clashK * (light ? 0.18 : 0.4) * pulse;
  }

  // ---------- the ambient fight ----------
  // While the boss has goals and stands, the heroes keep their stance and, every few seconds, one of them (in turn) takes a swing at it (a small
  // hit spark, a light stagger) and now and then the boss strikes back at a hero, who recoils. Over a beaten boss the heroes rest and now and then
  // cheer; an idle boss (no goals) fights nobody. Real effects (play()) cancel and outrank every ambient beat. No ambient beats under reduced motion.
  let calm = 0; // seconds still to wait after a real effect
  const amb = { hero: rollSeconds(BEATS.FIRST, Math.random()), boss: rollSeconds(BEATS.BOSS_EVERY, Math.random()) * 0.7, cheer: rollSeconds(BEATS.CHEER_EVERY, Math.random()), turn: 0 };
  function cancelAmbient() {
    for (let i = transients.length - 1; i >= 0; i--) if (transients[i].ambient) { const t = transients.splice(i, 1)[0]; t.end?.(); }
  }
  const freeHeroes = () => [...players.values()].filter((h) => h.char && !h.driven).sort((a, b) => a.place - b.place);
  function ambientTick(dt, mode) {
    if (reducedMotion || NO_AMBIENT || !bossEnt || !players.size) return;
    const b = bossEnt;
    if (effectsBusy > 0) { calm = BEATS.PAUSE_AFTER_EFFECT; return; }
    if (calm > 0) { calm -= dt; return; }
    if (mode === 'none' || b.pinned !== null || b.override !== null) return;
    if (mode === 'won') {
      amb.cheer -= dt;
      if (amb.cheer <= 0) {
        const free = freeHeroes();
        if (free.length) { clip(free[Math.floor(Math.random() * free.length)], 'cheer'); amb.cheer = rollSeconds(BEATS.CHEER_EVERY, Math.random()); } else amb.cheer = 0.5;
      }
      return;
    }
    amb.hero -= dt; amb.boss -= dt;
    if (amb.hero <= 0) {
      const free = freeHeroes();
      if (free.length) { strike(free[amb.turn++ % free.length], { light: true }); amb.hero = rollSeconds(BEATS.HERO_EVERY, Math.random()); } else amb.hero = 0.4;
    }
    if (amb.boss <= 0) {
      const free = freeHeroes();
      if (free.length && b.clip === 'idle') { counter(free[Math.floor(Math.random() * free.length)]); amb.boss = rollSeconds(BEATS.BOSS_EVERY, Math.random()); } else amb.boss = 0.5;
    }
  }

  // ---------- focus / anchors ----------
  const focusPoint = (t) => {
    if (t?.kind === 'player') { const e = players.get(t.id); return e && { v: worldOf(e, 0.95) }; }
    if (t?.kind === 'boss' && bossEnt && bossEnt.id === t.id) return { v: worldOf(bossEnt, bossEnt.height * 0.5) };
    return null;
  };
  // Glide to a target: the camera turns its orbit target to it and the framing blends to the target centred in the free
  // rectangle (see setInsets), zoomed so the character (or the whole boss) fills most of it with its neighbours in view.
  // focus(null) returns to the stage view.
  function focus(target) {
    if (!stage) return;
    const f = focusPoint(target);
    if (!f) { resetCamera(true); return; }
    focusTarget = target;
    const c = cam(), keepD = camSpr.settled ? camera.position.distanceTo(controls.target) : camSpr.goal.d;
    focusDist = clamp(keepD, Math.min(c.minDistance, keepD), c.maxDistance);
    focusFit = focusFrameOf(target);
    const g = frameGoal(); if (g) { frSpr.set(g); if (reducedMotion) frSpr.snap(); }
    // keep the orbit angle and zoom the viewer has now (or is gliding to), clamped to the stage's limits: only the target changes
    startCameraMove(f.v, focusDist, true);
  }
  // CSS-pixel position inside the canvas of a part of a target, or null when it is off screen / unknown.
  //   { kind: 'player', id, part } part: 'tag' (default: just above the head, where a name tag goes), 'head' (top of the
  //   head), 'feet' (where it stands); { kind: 'plinth', id: <player id> } the centre of that player's plinth front (the numeral; 'podium' is the old name);
  //   { kind: 'boss', part } 'tag' (above its hearts), 'head', 'feet'.
  function anchor(t) {
    const part = t?.part ?? 'tag';
    let v;
    if (t?.kind === 'player' && players.has(t.id)) {
      const e = players.get(t.id);
      v = part === 'plate' ? new THREE.Vector3(e.spot.x, e.spot.y, e.spot.z + PODIUM_FRONT - 0.05) // the plinth's front edge: a name plate that leaves the head and the numeral clear
        : worldOf(e, part === 'feet' ? 0 : part === 'head' ? e.headY : (e.isMe ? Math.max(e.headY + 0.34, 2.3 + 0.3) : e.headY + 0.1));
    } else if ((t?.kind === 'plinth' || t?.kind === 'podium') && players.has(t.id)) {
      const s = players.get(t.id).spot;
      v = new THREE.Vector3(s.x, s.y * (t.part === 'base' ? 0.08 : 0.5), s.z + PODIUM_FRONT); // the numeral; part 'base': the foot of the plinth front
    } else if (t?.kind === 'boss' && bossEnt) v = worldOf(bossEnt, part === 'feet' ? 0 : part === 'head' ? bossEnt.height : bossEnt.height + 0.75);
    else return null;
    v.project(camera);
    if (v.z > 1) return null;
    const r = canvas.getBoundingClientRect();
    return { x: (v.x * 0.5 + 0.5) * r.width, y: (-v.y * 0.5 + 0.5) * r.height };
  }

  // ---------- frame loop ----------
  let last = performance.now(), frozen = false;
  function frame() {
    if (disposed || !env) return;
    const now = performance.now();
    const raw = frozen ? 0 : Math.min((now - last) / 1000, 0.5), dt = Math.min(raw, 0.1);
    last = now;
    step(dt, raw); // camera glides run on real elapsed time, so a slow machine does not stretch them
    renderer.render(scene, camera);
  }
  function step(dt, glideDt = dt) {
    time += dt;
    const camPos = camera.position;
    // hover
    if (pointer && !pointer.buttons && (pickDirty || ++pickTick % 8 === 0)) { pickDirty = false; setHover(pick(pointer.x, pointer.y)); } // on pointer moves, and now and then while figures move under it
    tickMove(glideDt);
    frSpr.step(glideDt);
    if (liftNow !== null && liftNow !== liftGoal) { liftNow += (liftGoal - liftNow) * (1 - Math.exp(-1.5 * dt)); if (Math.abs(liftGoal - liftNow) < 1e-3) liftNow = liftGoal; setLift(liftNow); } // the models' own light follows the daylight
    applyView();
    controls.update();
    env.update(dt, time);
    const pulse = reducedMotion ? 1 : 0.75 + 0.25 * Math.sin(time * 4);
    const ease = 1 - Math.exp(-6 * dt);
    const mode = combatMode(bossEnt);
    ambientTick(dt, mode);
    updateClash(dt, mode);
    stage.players.forEach((t, i) => {
      const cur = plinthAt[i];
      if (!cur || (cur.x === t.x && cur.z === t.z)) return;
      if (reducedMotion || Math.hypot(t.x - cur.x, t.z - cur.z) < 1e-3) cur.set(t.x, 0, t.z); else cur.x += (t.x - cur.x) * ease, cur.z += (t.z - cur.z) * ease;
      stage.plinths?.[i]?.position.set(cur.x, 0, cur.z);
    });
    for (const e of players.values()) {
      if (!reducedMotion && !e.driven && e.pos.distanceToSquared(e.spot) > 1e-6) e.pos.lerp(e.spot, ease);
      e.group.position.copy(e.pos); e.group.position.y += e.hop;
      e.hovered = same(hoverTarget, { kind: 'player', id: e.id });
      if (e.char) {
        // a voxel hero: its clip runs on dt (still under reduced motion), a strike turns it a little towards the boss
        const rest = mode === 'fight' ? 'stance' : 'idle';
        // weapons up while there is a fight, relaxed otherwise. Under reduced motion the stance is a still pose, and the leader is held mid-swing
        // (the blow landing), so even a still picture shows a fight.
        const held = reducedMotion && mode === 'fight' && e.place === 1;
        if (e.rest !== rest || e.held !== held) {
          e.rest = rest; e.held = held; e.aim = held ? 0.25 : 0;
          if (!reducedMotion) clip(e, rest);
          else if (held) { e.char.play('stance'); e.char.setReducedMotion(false); e.char.pose('attack', { k: 0.62 }); }
          else { e.char.setReducedMotion(true); e.char.pose(rest, { t: 0 }); }
        }
        e.yaw = approachAngle(e.yaw, e.face + e.aim, (reducedMotion ? 10 : 5) * dt);
        e.char.root.rotation.y = e.yaw;
        e.char.update(reducedMotion ? 0 : dt);
        prepareMaterials(e.char.root, e.boost); // re-meshed bones bring new materials
        const g = e.hovered ? 0.16 : 0;
        e.boost.value = g;
        if (g !== e.glowK) { e.glowK = g; setOutlineColor(e.char.root, e.hovered ? '#ffffff' : INK); } // hover: a lighter body and a white outline
      } else if (e.stand) { // a placeholder figure: no clips, but it takes the hover look like the real thing
        e.stand.root.rotation.y = e.yaw = approachAngle(e.yaw, e.face + e.aim, (reducedMotion ? 10 : 5) * dt);
        e.boost.value = e.hovered ? 0.16 : 0;
      }
      e.ring.visible = e.selected; e.ring.material.opacity = 0.55 + 0.4 * pulse;
      e.hover.visible = e.hovered && !e.selected;
      e.marker.position.y = Math.max(2.3, e.headY + 0.3) + (reducedMotion ? 0 : Math.sin(time * 3) * 0.06);
      e.aura?.update(dt, time);
    }
    if (bossEnt) {
      const b = bossEnt, target = b.pinned ?? (b.beaten ? 1 : 0);
      b.blend += Math.sign(target - b.blend) * Math.min(Math.abs(target - b.blend), dt * 2);
      const want = Math.min(3, b.override ?? (b.beaten ? 0 : b.remaining));
      if (want !== b.n) showBossState(b, want);
      b.hovered = same(hoverTarget, { kind: 'boss', id: b.id });
      // clips: one-shots (hit, defeated) run on their own clock and return to idle; a beaten boss holds its defeated pose
      b.clipT += dt;
      if (b.clip !== 'idle' && b.clip !== 'defeated' && clipK(b.clip, b.clipT) >= 1) b.clip = 'idle';
      const defeated = b.clip === 'defeated' || (b.n === 0 && b.clip === 'idle');
      if (reducedMotion) b.vox.pose(defeated ? { clip: 'defeated', t: 0, k: 1 } : { clip: 'idle', t: 0, k: 0 });
      else if (defeated) b.vox.pose({ clip: 'defeated', t: time, k: b.clip === 'defeated' ? clipK('defeated', b.clipT) : 1 });
      else b.vox.pose({ clip: b.clip, t: time, k: clipK(b.clip, b.clipT) });
      const g = (b.hovered ? 0.16 : 0) + b.flash * 0.25 + (b.n === 0 ? BEATEN_LIT : 0);
      if (Math.abs(g - b.glowK) > 1e-3) { b.glowK = g; b.vox.glow(g); }
      if (b.hovered !== b.hoverLook) { b.hoverLook = b.hovered; b.vox.setOutlineColor(b.hovered ? '#ffffff' : rimOf(b)); }
      // a voxel boss hovers (or not) in its own animate(): fx.float is a hint for the particles only, so the scene adds no bob
      b.back += ((b.n === 0 ? -BEATEN_BACK : 0) - b.back) * (reducedMotion ? 1 : 1 - Math.exp(-3 * dt));
      b.group.position.z = bossSpot().z + b.back;
      b.inner.position.y = 0;
      b.inner.rotation.y = bossFaceYaw(); // turned towards the heroes, in three-quarter view
      b.inner.position.x = b.shake > 0 ? Math.sin(time * 70) * 0.09 * b.shake : 0;
      b.shake = Math.max(0, b.shake - dt * 1.6); b.flash = Math.max(0, b.flash - dt * 3);
      b.ring.visible = b.selected; b.ring.material.opacity = 0.55 + 0.4 * pulse;
      b.hover.visible = b.hovered && !b.selected;
      b.glow?.pulse((reducedMotion ? 1 : 0.8 + 0.2 * Math.sin(time * 2)) * (1 - b.blend * (1 - BEATEN_GLOW)));
      b.ambient?.update(reducedMotion || b.blend > 0.5 ? 0 : dt);
      b.bar.visible = !b.idle; // an idle boss (no goals this month) has no fight, so no hearts
      b.hearts.set(b.remaining, b.total);
    }
    for (const g of facing) g.quaternion.copy(camera.quaternion);
    for (let i = transients.length - 1; i >= 0; i--) {
      const t = transients[i];
      if (!t.update(dt)) { t.end?.(); transients.splice(i, 1); }
    }
  }

  // ---------- debug hooks (preview page, screenshots, tests) ----------
  const EFFECT_SECONDS = { hit: 1.25, beaten: 2.6, promotion: 2, unlock: 1.2, swing: 1.0, counter: 1.3 };
  // Puts the camera at the given angles/distance around its target, ignoring the stage's limits (until the next reset).
  function setView({ azimuth, polar, distance } = {}) {
    if (!stage) return;
    const s = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target));
    Object.assign(controls, { minDistance: 0, maxDistance: Infinity, minPolarAngle: 0, maxPolarAngle: Math.PI, minAzimuthAngle: -Infinity, maxAzimuthAngle: Infinity });
    focusTarget = null; camSpr.stop();
    placeCamera(controls.target, distance ?? s.radius, polar ?? s.phi, azimuth ?? s.theta);
    controls.update();
  }
  // Starts an effect and stops the world p (0..1) of the way through it; the picture stays still from then on.
  function freeze(effect, p = 0.5) {
    const seconds = (reducedMotion ? 0.6 : EFFECT_SECONDS[effect?.type] ?? 1) * clamp(p, 0, 1);
    play(effect);
    frozen = true;
    const n = Math.max(1, Math.ceil(seconds * 30));
    for (let i = 0; i < n; i++) step(seconds / n);
    step(0);
  }

  function resize() {
    const w = Math.max(1, canvas.clientWidth), h = Math.max(1, canvas.clientHeight);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    lastView = '';
    refit(true); applyView();
  }
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
  ro?.observe(canvas);
  resize();
  setState(state);
  renderer.setAnimationLoop(frame);

  return {
    setState,
    setSky(next) { setState({ sky: next }); },
    setInsets,
    // Finish any camera glide and focus blend now (tests and the layout check, which cannot wait for frames).
    settle() { // finish the camera glide and the framing blend now
      if (!camSpr.settled) { camSpr.snap(); const s = camSpr.value; placeCamera(V3(s.tx, s.ty, s.tz), s.d, s.p, s.a); applyCameraLimits(focusTarget ? Math.min(cam().minDistance, s.d) : cam().minDistance); }
      frSpr.snap(); applyView(); controls.update();
    },
    framing() { return { insets, fit, focus: focusFit, f: focusBlend(), target: focusTarget }; }, // debug / tests
    layout() { return ring && { ...ring, bossWidth: bossEnt?.width ?? null, plinths: ring.plinths.map((p) => ({ ...p })), players: stage.players.map((p) => ({ ...p })) }; }, // the ring layout in use (debug / tests)
    on(event, fn) { if (!listeners.has(event)) listeners.set(event, new Set()); listeners.get(event).add(fn); return () => listeners.get(event)?.delete(fn); },
    play,
    focus,
    resize,
    anchor,
    pick, // (clientX, clientY) -> { kind, id } | null: what a click there would select
    // Debug/tests: where the camera is, as { polar, azimuth, distance } around the orbit target.
    setView,
    freeze,
    // debug / tests: what the last frame drew and what is alive on the GPU (renderer.info)
    stats() { const { render, memory, programs } = renderer.info; return { calls: render.calls, triangles: render.triangles, geometries: memory.geometries, textures: memory.textures, programs: programs?.length ?? 0 }; },
    cameraState() { const s = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target)); return { polar: s.phi, azimuth: s.theta, distance: s.radius }; },
    dispose() {
      if (disposed) return;
      disposed = true;
      renderer.setAnimationLoop(null);
      ro?.disconnect();
      canvas.removeEventListener('pointerdown', onDown); canvas.removeEventListener('wheel', grabCamera); canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp); canvas.removeEventListener('pointerleave', onLeave); canvas.removeEventListener('dblclick', onDbl);
      for (const t of transients.splice(0)) t.end?.(); // resolves pending play() promises
      for (const e of players.values()) disposePlayer(e);
      players.clear();
      if (bossEnt) disposeBoss(bossEnt);
      if (env) { trimGuestPlinths(3); scene.remove(env.root); env.dispose(); }
      markerTex.dispose();
      controls.dispose();
      renderer.dispose();
      listeners.clear();
    },
  };
}

// No WebGL: same API, draws nothing, so the shell can still run.
function inertScene() {
  const listeners = new Map();
  return {
    supported: false,
    setState() {}, setSky() {}, setInsets() {}, settle() {}, on(ev, fn) { if (!listeners.has(ev)) listeners.set(ev, new Set()); listeners.get(ev).add(fn); return () => listeners.get(ev).delete(fn); },
    async play() {}, focus() {}, resize() {}, anchor() { return null; }, pick() { return null; }, setView() {}, freeze() {}, stats() { return null; }, cameraState() { return null; }, layout() { return null; }, dispose() { listeners.clear(); },
  };
}
