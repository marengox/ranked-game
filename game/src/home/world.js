// The home world: a three.js scene built from a home document (src/game/home.js). It owns the renderer, the lights, the room
// shells, the objects, the camera rig, picking, the ghost and the selection that edit mode uses, and the characters standing
// in it. The player controller (controller.js) and the HUD (hud.js) are separate; index.js wires them. OWNER: home-world worker.
// The API is documented in src/home/README.md.
import * as THREE from 'three';
import { createRooms } from './rooms.js';
import { createProps } from './props.js';
import { createCameraRig } from './camera-rig.js';
import { buildNav, seatsOf, placementOf, levelY, rayPlaneY, rayWall, cellAt } from './grid.js';
import { mountOf, STOREY } from '../game/home.js';
import { VOXEL } from '../voxel/contract.js';
import { skyLook, blendLook, mixColor, schemeSky } from './sky-look.js';
import { createSkyView } from './sky-view.js';

const MAX_LAMPS = 6;
const FIRE = 0xff8a3a;      // lamps and the fireplace tint towards this after dark
const SKY_BLEND = 1.8;      // seconds a change of sky takes to blend
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const sameJson = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function createWorld({ canvas, container = canvas.parentElement, home, scheme = 'dark', reducedMotion = false, makeFigure = null }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 120);
  const rig = createCameraRig({ THREE, camera, dom: canvas, reducedMotion });
  const skyView = createSkyView({ THREE, reducedMotion });
  const rooms = createRooms({ THREE, skyMaterial: skyView.material });
  const props = createProps({ THREE, reducedMotion, makeFigure, skyMaterial: skyView.material });

  const roomGroup = new THREE.Group(), objectGroup = new THREE.Group(), charGroup = new THREE.Group(), overlay = new THREE.Group();
  scene.add(roomGroup, objectGroup, charGroup, overlay);

  // ---- lights ----
  const hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1), sun = new THREE.DirectionalLight(0xffffff, 1);
  sun.position.set(-5, 11, 7);
  scene.add(hemi, sun, sun.target);
  const lamps = Array.from({ length: MAX_LAMPS }, () => { const l = new THREE.PointLight(0xffc880, 0, 6, 2); l.userData.base = 0; scene.add(l); return l; });
  let lampSources = []; // { light spec, group, phase }

  // ---- state ----
  let current = home, disposed = false, editMode = false, wallMode = 'auto', time = 0, last = 0;
  let nav, seats, spaceSig, level = home.spaces[0].level, framed = null;
  const spaces = new Map(); // id -> { space, built, group, alpha: { n, e, s, w }, objects: Set }
  const objects = new Map(); // uid -> { obj, sig, place, group, built, wall? }
  const listeners = new Map(), frameFns = new Set(), characters = new Set();
  const emit = (ev, payload) => listeners.get(ev)?.forEach((fn) => fn(payload));
  const on = (ev, fn) => { if (!listeners.has(ev)) listeners.set(ev, new Set()); listeners.get(ev).add(fn); return () => listeners.get(ev)?.delete(fn); };
  let followPoint = null;

  // ---- sky ----
  // The look (sky-look.js) the room is lit with: setSky picks a target, the current look blends towards it over SKY_BLEND seconds (at once under
  // reduced motion and for the first sky), and every frame the light, the lamps and the window's picture follow the current look.
  let skyNow = schemeSky(scheme), skyTarget = skyLook(skyNow), look = skyTarget, lookFrom = null, blendT = 1, skyGiven = false, flash = 0;
  const bg = new THREE.Color();
  function applyLook() {
    const f = 1 + flash * 1.4;
    bg.set(look.bg); scene.background = bg;
    hemi.color.set(look.hemi.sky); hemi.groundColor.set(look.hemi.ground); hemi.intensity = look.hemi.intensity * f;
    sun.color.set(look.sun.color); sun.intensity = look.sun.intensity * (1 + flash * 0.8);
    sun.position.set(...look.sun.at);
    tuneLamps();
    skyView.set(look);
  }
  function setSky(next, fromScheme = false) {
    if (!next || typeof next !== 'object') return;
    skyNow = next; skyTarget = next.look ?? skyLook(next);
    if (!skyGiven || reducedMotion) { look = skyTarget; blendT = 1; lookFrom = null; }
    else { lookFrom = look; blendT = 0; }
    if (!fromScheme) skyGiven = true;
    applyLook();
  }
  function stepSky(dt) {
    if (blendT < 1 && lookFrom) {
      blendT = Math.min(1, blendT + dt / SKY_BLEND);
      const e = blendT * blendT * (3 - 2 * blendT);
      look = blendT >= 1 ? skyTarget : blendLook(lookFrom, skyTarget, e);
      if (blendT >= 1) lookFrom = null;
      applyLook();
    }
    const fl = skyView.update(dt, time);
    if (fl !== flash) { flash = fl; applyLook(); }
  }
  // The old two-state scheme ('dark' | 'light'): night, or a clear day.
  function setScheme(name) { setSky(schemeSky(name === 'light' ? 'light' : 'dark'), true); }

  // ---- rooms ----
  function rebuildRooms() {
    for (const r of spaces.values()) { roomGroup.remove(r.group); r.built.dispose(); }
    spaces.clear();
    for (const space of current.spaces) {
      const built = rooms.build(space, nav.stairs), group = new THREE.Group();
      group.position.set(space.origin[0], levelY(space.level), space.origin[1]);
      group.add(built.group);
      roomGroup.add(group);
      spaces.set(space.id, { space, built, group, alpha: { n: 1, e: 1, s: 1, w: 1 }, bounds: new THREE.Box3(new THREE.Vector3(space.origin[0], levelY(space.level), space.origin[1]), new THREE.Vector3(space.origin[0] + space.size[0], levelY(space.level) + STOREY, space.origin[1] + space.size[1])) });
    }
    roomGroup.updateMatrixWorld(true);
  }

  // The grid shown in edit mode: one line set over every floor.
  let gridLines = null;
  function buildGrid() {
    if (gridLines) { overlay.remove(gridLines); gridLines.geometry.dispose(); gridLines.material.dispose(); }
    const pts = [];
    for (const s of current.spaces) {
      if (s.level !== level) continue;
      const [ox, oz] = s.origin, y = levelY(s.level) + 0.012;
      for (let x = 0; x <= s.size[0]; x++) pts.push(ox + x, y, oz, ox + x, y, oz + s.size[1]);
      for (let z = 0; z <= s.size[1]; z++) pts.push(ox, y, oz + z, ox + s.size[0], y, oz + z);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    gridLines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.22, depthWrite: false }));
    gridLines.visible = editMode;
    gridLines.name = 'grid';
    overlay.add(gridLines);
  }

  // ---- objects ----
  const objSig = (o) => JSON.stringify([o.kind, o.ref, o.space, o.at, o.rot, o.wall, o.y, o.data?.loadout]);
  function applyTransform(entry) {
    const p = entry.place;
    entry.group.position.set(p.x, p.y, p.z);
    entry.group.rotation.y = p.yaw;
    entry.group.updateMatrixWorld(true);
  }
  function addObject(obj) {
    const place = placementOf(current, obj);
    if (!place) return;
    const built = props.build(obj);
    built.group.userData.uid = obj.uid;
    const entry = { obj, sig: objSig(obj), place, group: built.group, built, wall: mountOf(obj) === 'wall' ? { space: obj.space, wall: obj.wall } : null };
    objectGroup.add(built.group);
    applyTransform(entry);
    objects.set(obj.uid, entry);
  }
  function removeObject(uid) {
    const e = objects.get(uid);
    if (!e) return;
    objectGroup.remove(e.group);
    e.built.dispose();
    objects.delete(uid);
  }
  function syncObjects(spacesSame) {
    const want = new Map(current.objects.map((o) => [o.uid, o]));
    for (const uid of [...objects.keys()]) if (!want.has(uid)) removeObject(uid);
    for (const [uid, o] of want) {
      const e = objects.get(uid);
      if (!e) { addObject(o); continue; }
      const sig = objSig(o);
      if (spacesSame && sig === e.sig) { e.obj = o; continue; }
      const sameLook = e.obj.kind === o.kind && e.obj.ref === o.ref && sameJson(e.obj.data?.loadout, o.data?.loadout);
      if (!sameLook) { removeObject(uid); addObject(o); continue; }
      e.obj = o; e.sig = sig; e.place = placementOf(current, o); e.wall = mountOf(o) === 'wall' ? { space: o.space, wall: o.wall } : null;
      if (e.place) applyTransform(e); else removeObject(uid);
    }
  }

  // ---- lamps ----
  function assignLamps() {
    lampSources = [];
    for (const e of objects.values()) {
      const l = e.built.light;
      if (!l || e.place.level !== level) continue;
      const pos = new THREE.Vector3(...l.at).applyMatrix4(e.group.matrixWorld);
      lampSources.push({ spec: l, pos, phase: Math.random() * 6.28 });
    }
    // too many: keep the ones nearest the middle of the first space
    const room = current.spaces.find(s => s.level === level), mid = new THREE.Vector3(room.origin[0] + room.size[0] / 2, levelY(level) + 1, room.origin[1] + room.size[1] / 2);
    lampSources.sort((a, b) => a.pos.distanceToSquared(mid) - b.pos.distanceToSquared(mid));
    lamps.forEach((light, i) => {
      const src = lampSources[i];
      light.userData.src = src ?? null;
      if (src) { light.position.copy(src.pos); light.userData.phase = src.phase; }
    });
    tuneLamps();
  }
  // Lamps and the fireplace follow the sky: faint by day, strong after dark, warmer and reaching further (look.lamp).
  function tuneLamps() {
    const l = look.lamp;
    for (const light of lamps) {
      const src = light.userData.src;
      if (!src) { light.intensity = 0; light.userData.base = 0; continue; }
      light.color.set(mixColor(new THREE.Color(src.spec.color).getHex(), FIRE, l.warm));
      light.distance = src.spec.distance * l.reach;
      light.userData.base = src.spec.intensity * l.gain * 5.5;
      light.intensity = light.userData.base;
    }
  }

  // ---- seats, navigation ----
  function refreshNav() {
    const scale = (ref) => {
      const art = props.seatSpecs(ref);
      if (!art) return null;
      const k = (props.voxelOf?.(ref) ?? VOXEL) / VOXEL;
      const fix = (s) => ({ ...s, at: s.at.map((v) => v * k) });
      return Array.isArray(art) ? art.map(fix) : fix(art);
    };
    seats = seatsOf(current, scale);
    nav = buildNav(current);
  }

  // ---- wall cut-away ----
  const camPos = new THREE.Vector3();
  function updateWalls(dt) {
    camera.getWorldPosition(camPos);
    for (const r of spaces.values()) {
      if (!r.group.visible) continue;
      const b = r.bounds;
      const outside = { n: b.min.z - camPos.z, s: camPos.z - b.max.z, w: b.min.x - camPos.x, e: camPos.x - b.max.x };
      for (const wall of ['n', 'e', 's', 'w']) {
        const side = r.built.walls[wall];
        if (!side) continue;
        // Both faces of a shared wall obscure the adjoining space. Keep the
        // sill and threshold, raising only the room being decorated.
        const cut = side.linked && !(editMode && r.space.id === framed);
        const target = wallMode === 'all' ? 1 : wallMode === 'none' || cut ? 0 : 1 - smooth(-0.4, 0.9, outside[wall]);
        const a = r.alpha[wall], next = reducedMotion ? target : a + Math.sign(target - a) * Math.min(Math.abs(target - a), dt * 5);
        if (next === a && r.applied?.[wall] === a) continue;
        r.alpha[wall] = next;
        (r.applied ??= {})[wall] = next;
        side.material.opacity = next;
        side.material.transparent = next < 0.995;
        side.material.depthWrite = next > 0.6;
        const show = next > 0.02;
        for (const m of side.meshes) m.visible = show;
        for (const x of side.extras) x.visible = next > 0.5;
        for (const e of objects.values()) if (e.wall && e.wall.space === r.space.id && e.wall.wall === wall) e.group.visible = next > 0.5;
      }
    }
  }
  const wallShown = (spaceId, wall) => (spaces.get(spaceId)?.alpha[wall] ?? 0) > 0.5;

  // Rendering, interaction and the editor share one cutaway. Only the
  // controller changes an occupant's floor; a preview changes the view alone.
  function showFloor(rebuild) {
    if (rebuild) buildGrid();
    for (const r of spaces.values()) { r.group.visible = r.space.level === level; r.applied = null; }
    for (const e of objects.values()) e.group.visible = e.place.level === level;
    for (const c of characters) c.holder.visible = c.level === level;
    assignLamps();
    updateWalls(1);
    fitBox(selBox, selected); fitBox(hoverBox, hovered && hovered !== selected ? hovered : null);
  }
  function setLevel(next) {
    if (next === level || !current.spaces.some(s => s.level === next)) return;
    level = next;
    clearGhost(); setHover(null); setMarker(null);
    showFloor(true);
  }

  // ---- characters ----
  const shadowGeo = new THREE.CircleGeometry(0.3, 18), shadowMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28, depthWrite: false });
  function addCharacter(character, { shadow = true } = {}) {
    const holder = new THREE.Group();
    holder.add(character.root);
    let blob = null;
    if (shadow) { blob = new THREE.Mesh(shadowGeo, shadowMat); blob.rotation.x = -Math.PI / 2; blob.position.y = 0.015; blob.renderOrder = 1; holder.add(blob); }
    charGroup.add(holder);
    const entry = { character, holder, blob, level: 0 };
    holder.visible = level === 0;
    characters.add(entry);
    return {
      character, holder,
      // place the holder; the character's own root stays at its feet inside it
      set(x, y, z, yaw, floor = y / STOREY) {
        entry.level = floor;
        holder.visible = floor === level;
        holder.position.set(x, y, z);
        if (yaw !== undefined) character.root.rotation.y = yaw;
      },
      showShadow(v) { if (blob) blob.visible = v; },
      remove() { characters.delete(entry); charGroup.remove(holder); character.dispose?.(); },
    };
  }

  // ---- picking ----
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  function setRay(clientX, clientY) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    return ray;
  }
  const visibleChain = (o) => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };
  function pickObject() {
    const hits = ray.intersectObjects(objectGroup.children.filter(o => o.visible), true);
    for (const h of hits) {
      if (h.object.name === 'outline' || !visibleChain(h.object)) continue;
      for (let p = h.object; p; p = p.parent) if (p.userData.uid) return { uid: p.userData.uid, t: h.distance };
    }
    return null;
  }
  // pick(clientX, clientY) -> { object, space, cell, wall, point } | null. See README.
  function pick(clientX, clientY) {
    setRay(clientX, clientY);
    const o = ray.ray.origin, d = ray.ray.direction;
    const hit = pickObject();
    const p = rayPlaneY(o, d, levelY(level));
    const floor = p && cellAt(current, p.x, p.z, level);
    const shown = [...spaces.values()].filter(r => r.group.visible);
    const wall = rayWall(current, o, d, { spaceIds: shown.map(r => r.space.id) });
    const wallOk = wall && wallShown(wall.space, wall.wall) ? wall : null;
    const step = !editMode && ray.intersectObjects(shown.flatMap(r => r.built.stairs), true)[0];
    let stair = null;
    if (step && (!hit || step.distance < hit.t)) {
      for (let node = step.object; node; node = node.parent) {
        if (node.userData.stair) { stair = node.userData.stair; break; }
      }
    }
    if (!hit && !stair && !wallOk && !p) return null;
    return {
      ground: p ? { x: p.x, z: p.z } : null,
      stair,
      object: stair ? null : hit?.uid ?? null,
      space: floor?.space ?? wallOk?.space ?? null,
      cell: floor?.cell ?? null,
      point: floor ? { x: p.x, y: p.y, z: p.z } : null,
      wall: wallOk ? { wall: wallOk.wall, along: wallOk.along, y: wallOk.y } : null,
      wallSpace: wallOk?.space ?? null,
    };
  }

  // ---- ghost (edit mode) ----
  const ghost = { group: null, key: null, built: null, cells: null, mats: {} };
  const ghostMat = (valid) => ghost.mats[valid ? 'ok' : 'bad'] ??= new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.62, depthWrite: false, color: valid ? 0xa8ffb8 : 0xff9a9a, emissive: valid ? 0x144a22 : 0x5a1414 });
  const cellMat = (valid) => ghost.mats[valid ? 'cok' : 'cbad'] ??= new THREE.MeshBasicMaterial({ color: valid ? 0x5dff8a : 0xff5d5d, transparent: true, opacity: 0.38, depthWrite: false, side: THREE.DoubleSide });
  function clearGhost() {
    if (ghost.group) { overlay.remove(ghost.group); ghost.built?.dispose(); ghost.cells?.geometry.dispose(); }
    ghost.group = ghost.key = ghost.built = ghost.cells = null;
  }
  // setGhost(g | null): g = { kind, ref, space, at, rot, wall?, y?, valid, loadout? }
  function setGhost(g) {
    if (!g || !current.spaces.some((s) => s.id === g.space && s.level === level)) { clearGhost(); return; }
    const obj = { uid: '__ghost', kind: g.kind ?? 'furniture', ref: g.ref, space: g.space, at: g.at, rot: g.rot ?? 0, wall: g.wall, y: g.y, data: { loadout: g.loadout ?? {} } };
    const key = `${obj.kind}:${obj.ref}:${JSON.stringify(g.loadout ?? {})}`;
    if (ghost.key !== key) {
      clearGhost();
      const built = props.build(obj, { figure: false }), group = new THREE.Group();
      group.add(built.group);
      built.group.traverse((m) => { if (m.isMesh) { if (m.name === 'outline') m.visible = false; else { m.material = ghostMat(true); m.userData.ghost = true; } } });
      ghost.group = group; ghost.key = key; ghost.built = built;
      overlay.add(group);
    }
    const place = placementOf({ ...current, objects: [] }, obj);
    if (!place) return;
    ghost.group.children[0].position.set(place.x, place.y, place.z);
    ghost.group.children[0].rotation.y = place.yaw;
    const valid = g.valid !== false;
    ghost.group.traverse((m) => { if (m.userData.ghost) m.material = ghostMat(valid); });
    // the cells under it
    if (ghost.cells) { ghost.group.remove(ghost.cells); ghost.cells.geometry.dispose(); ghost.cells = null; }
    const geo = new THREE.BufferGeometry(), pos = [];
    const quad = (a, b, c, e) => pos.push(...a, ...b, ...c, ...a, ...c, ...e);
    if (mountOf(obj) === 'wall') {
      const [w, h] = [place.w, place.h];
      const cos = Math.cos(place.yaw), sin = Math.sin(place.yaw);
      const P = (along, y) => [place.x + (along - w / 2) * cos + 0.03 * sin, place.y + y, place.z - (along - w / 2) * sin + 0.03 * cos];
      quad(P(0, 0), P(w, 0), P(w, h), P(0, h));
    } else {
      const [w, d] = [place.w, place.d], x0 = place.x - w / 2, z0 = place.z - d / 2, y = place.y + 0.02;
      for (let i = 0; i < w; i++) for (let j = 0; j < d; j++) quad([x0 + i + 0.04, y, z0 + j + 0.04], [x0 + i + 0.96, y, z0 + j + 0.04], [x0 + i + 0.96, y, z0 + j + 0.96], [x0 + i + 0.04, y, z0 + j + 0.96]);
    }
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    ghost.cells = new THREE.Mesh(geo, cellMat(valid));
    ghost.cells.frustumCulled = false;
    ghost.group.add(ghost.cells);
  }

  // ---- selection and hover (outline boxes) ----
  const boxLines = (color, opacity) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(new Array(24 * 3).fill(0), 3));
    const l = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthTest: false, depthWrite: false }));
    l.renderOrder = 5; l.visible = false; l.frustumCulled = false;
    overlay.add(l);
    return l;
  };
  const selBox = boxLines(0xffe27a, 1), hoverBox = boxLines(0xffffff, 0.55);
  const tmpBox = new THREE.Box3();
  function fitBox(line, uid, pad = 0.04) {
    const e = uid && objects.get(uid);
    if (!e?.group.visible) { line.visible = false; return; }
    tmpBox.makeEmpty();
    e.group.traverse((m) => { if (m.isMesh && m.name !== 'outline' && m.geometry) { m.geometry.boundingBox ?? m.geometry.computeBoundingBox(); const b = m.geometry.boundingBox.clone().applyMatrix4(m.matrixWorld); tmpBox.union(b); } });
    if (tmpBox.isEmpty()) { line.visible = false; return; }
    tmpBox.expandByScalar(pad);
    const { min: a, max: b } = tmpBox, v = [[a.x, a.y, a.z], [b.x, a.y, a.z], [b.x, a.y, b.z], [a.x, a.y, b.z], [a.x, b.y, a.z], [b.x, b.y, a.z], [b.x, b.y, b.z], [a.x, b.y, b.z]];
    const edges = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]];
    const arr = line.geometry.attributes.position.array;
    edges.forEach(([i, j], k) => { arr.set(v[i], k * 6); arr.set(v[j], k * 6 + 3); });
    line.geometry.attributes.position.needsUpdate = true;
    line.visible = true;
  }
  let selected = null, hovered = null;
  const setSelected = (uid) => { selected = uid && objects.has(uid) ? uid : null; fitBox(selBox, selected); };
  const setHover = (uid) => { if (uid === hovered) return; hovered = uid && objects.has(uid) ? uid : null; fitBox(hoverBox, hovered && hovered !== selected ? hovered : null); };

  // ---- the walk target marker ----
  const marker = new THREE.Mesh(new THREE.RingGeometry(0.16, 0.24, 20), new THREE.MeshBasicMaterial({ color: 0xffe27a, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide }));
  marker.rotation.x = -Math.PI / 2; marker.visible = false; marker.renderOrder = 2;
  overlay.add(marker);
  const setMarker = (p) => { if (!p) { marker.visible = false; return; } marker.position.set(p.x, (p.y ?? 0) + 0.03, p.z); marker.visible = true; marker.scale.setScalar(1); };

  // ---- insets: the part of the canvas panels cover; the view is shifted so the room sits in what is left ----
  const insetNow = { left: 0, right: 0, top: 0, bottom: 0 }, insetGoal = { left: 0, right: 0, top: 0, bottom: 0 };
  function applyInsets(dt) {
    const k = reducedMotion ? 1 : 1 - Math.exp(-dt * 8);
    let moved = false;
    for (const key of Object.keys(insetNow)) { const d = insetGoal[key] - insetNow[key]; if (Math.abs(d) > 0.3) { insetNow[key] += d * k; moved = true; } else if (d) { insetNow[key] = insetGoal[key]; moved = true; } }
    if (!moved) return;
    const W = renderer.domElement.clientWidth || 1, H = renderer.domElement.clientHeight || 1, dx = (insetNow.left - insetNow.right) / 2, dy = (insetNow.top - insetNow.bottom) / 2;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) camera.clearViewOffset(); else camera.setViewOffset(W, H, -dx, -dy, W, H);
  }
  // ---- resize, frame ----
  function resize() {
    const w = Math.max(1, container.clientWidth), h = Math.max(1, container.clientHeight);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  let raf = 0;
  function frame(now) {
    if (disposed) return;
    const dt = Math.min(0.1, last ? (now - last) / 1000 : 0.016);
    last = now; time += dt;
    stepSky(dt);
    for (const fn of frameFns) fn(dt, time);
    rig.update(dt, followPoint);
    applyInsets(dt);
    updateWalls(dt);
    const state = { t: time, dt };
    for (const e of objects.values()) if (e.group.visible) e.built.animate?.(state);
    for (const c of characters) if (c.holder.visible) c.character.update(dt);
    if (!reducedMotion) {
      for (const l of lamps) if (l.userData.base) l.intensity = l.userData.base * (1 + 0.035 * Math.sin(time * 9 + l.userData.phase) + 0.02 * Math.sin(time * 23.7 + l.userData.phase * 2));
      if (marker.visible) marker.scale.setScalar(1 + 0.15 * Math.sin(time * 7));
    }
    if (selBox.visible) selBox.material.opacity = reducedMotion ? 1 : 0.7 + 0.3 * Math.sin(time * 5);
    renderer.render(scene, camera);
    raf = requestAnimationFrame(frame);
  }

  // ---- public ----
  const world = {
    THREE, canvas, container, renderer, scene, camera, rig,
    get home() { return current; },
    get nav() { return nav; },
    get level() { return level; },
    setLevel,
    get seats() { return seats; },
    get editMode() { return editMode; },
    get scheme() { return skyNow.scheme === 'light' ? 'light' : 'dark'; },
    get sky() { return skyNow; },
    get look() { return look; },
    get skyCanvas() { return skyView.canvas; }, // the window's picture (debug, tests)
    // Replace the home document and re-render what changed (rooms when a space changed, objects by uid).
    setHome(next) {
      if (!next?.spaces?.length) throw new Error('setHome: a home needs at least one space');
      const spacesSame = spaceSig === JSON.stringify(next.spaces);
      current = next;
      refreshNav();
      if (!spacesSame) { spaceSig = JSON.stringify(next.spaces); rebuildRooms(); }
      syncObjects(spacesSame);
      if (!current.spaces.some(s => s.level === level)) setLevel(current.spaces[0].level);
      else showFloor(!spacesSame);
      emit('home', current);
    },
    pick,
    pickObjectAt(clientX, clientY) { setRay(clientX, clientY); return pickObject()?.uid ?? null; },
    setGhost,
    setSelected,
    setHover,
    setEditMode(on) {
      editMode = Boolean(on);
      if (gridLines) gridLines.visible = editMode;
      rig.controls.follow = !editMode;
      // left-drag still orbits over empty floor in edit mode: the edit UI swallows presses that hit a piece or a piece in hand
      rig.controls.orbit = [0, 1, 2];
      emit('editmode', editMode);
    },
    setWallMode(mode) { wallMode = ['auto', 'all', 'none'].includes(mode) ? mode : 'auto'; for (const r of spaces.values()) r.applied = null; },
    setScheme,
    setSky: (sky) => setSky(sky), // setSky(sky): the Sky of docs/ranked-game.md; the window's picture, the ambient and sun light and the lamps follow it
    // setInsets({ left, right, top, bottom }): CSS px of the canvas covered by panels; the room is framed in the rest
    setInsets(i = {}) { for (const key of Object.keys(insetGoal)) insetGoal[key] = Math.max(0, Number(i[key]) || 0); },
    setMarker,
    setFollow(p) { followPoint = p; },
    setCameraView(view, opts) { rig.set(view, opts); },
    // Centre the view on a space and zoom to fit it in the part of the canvas the insets leave free.
    frameRoom(spaceId, { animate = false } = {}) {
      const s = current.spaces.find(x => x.id === spaceId && x.level === level) ?? current.spaces.find(x => x.level === level);
      framed = s.id;
      const c = { x: s.origin[0] + s.size[0] / 2, y: levelY(s.level) + 0.6, z: s.origin[1] + s.size[1] / 2 };
      const W = canvas.clientWidth || 1, H = canvas.clientHeight || 1, freeW = Math.max(200, W - insetGoal.left - insetGoal.right), freeH = Math.max(200, H - insetGoal.top - insetGoal.bottom);
      rig.set({ target: c, distance: rig.fit(s.size[0], s.size[1], STOREY, freeW / freeH) * Math.max(1, H / freeH) }, { animate });
    },
    cellToWorld(spaceId, x, z) { const s = current.spaces.find((q) => q.id === spaceId); return s ? { x: s.origin[0] + x + 0.5, y: levelY(s.level), z: s.origin[1] + z + 0.5 } : null; },
    occupancy(spaceId) {
      const s = current.spaces.find((q) => q.id === spaceId), out = [];
      if (!s) return out;
      for (let x = 0; x < s.size[0]; x++) for (let z = 0; z < s.size[1]; z++) { const uid = nav.objectAt(s.level, s.origin[0] + x, s.origin[1] + z); if (uid) out.push({ cell: [x, z], uid }); }
      return out;
    },
    objectEntry: (uid) => objects.get(uid) ?? null,
    objectScreenPoint(uid) { // CSS px of the top of an object, for tags and panels
      const e = objects.get(uid);
      if (!e || e.place.level !== level) return null;
      const v = new THREE.Vector3(e.place.x, e.place.y + 1.2, e.place.z).project(camera), r = canvas.getBoundingClientRect();
      return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height, behind: v.z > 1 };
    },
    // CSS px of a world point (for HUD tags and tests)
    project(x, y, z) { const v = new THREE.Vector3(x, y, z).project(camera), r = canvas.getBoundingClientRect(); return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height, behind: v.z > 1 }; },
    addCharacter,
    onFrame(fn) { frameFns.add(fn); return () => frameFns.delete(fn); },
    onTap(fn) { return rig.onTap((e) => { if (!editMode) fn(e); }); },
    on,
    emit,
    onWalkBlocked(fn) { return on('walkBlocked', fn); },
    resize,
    dispose() {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(raf);
      removeEventListener('resize', resize);
      ro?.disconnect();
      clearGhost();
      for (const uid of [...objects.keys()]) removeObject(uid);
      for (const c of [...characters]) { charGroup.remove(c.holder); c.character.dispose?.(); }
      characters.clear();
      for (const r of spaces.values()) r.built.dispose();
      spaces.clear();
      [selBox, hoverBox, gridLines].forEach((l) => { l?.geometry.dispose(); l?.material.dispose(); });
      marker.geometry.dispose(); marker.material.dispose(); shadowGeo.dispose(); shadowMat.dispose();
      Object.values(ghost.mats).forEach((m) => m.dispose());
      rooms.dispose(); props.dispose(); rig.dispose(); skyView.dispose();
      listeners.clear(); frameFns.clear();
      renderer.setAnimationLoop(null);
      renderer.dispose();
      renderer.forceContextLoss?.();
    },
  };
  let ro = null;
  if (typeof ResizeObserver === 'function') { ro = new ResizeObserver(() => resize()); ro.observe(container); }
  addEventListener('resize', resize);
  resize();
  applyLook();
  world.setHome(home);
  world.frameRoom(current.spaces[0].id);
  rig.snap(rig.state().target);
  // Render after openHome has added its actors, without waiting for an animation
  // frame: the browser can pause RAF until a doorway transition is ready.
  world.ready = Promise.resolve().then(() => frame(performance.now()));
  return world;
}
