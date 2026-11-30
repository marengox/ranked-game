// Dev page: /pages/home-art.html. Shows the home art (furniture, trophies, the armor stand) and the room styles from the
// registries (src/home/art/*/index.js), on a floor with a wall behind, lit like a scene. Every home artist uses it.
//   One piece:  ?piece=<id>          a furniture id (src/game/furniture.js), a trophy id (src/game/trophies.js) or armor-stand
//               &rot=0..3            quarter turns about +y, as the world does (the piece faces +z = south, towards the camera, at 0;
//                                    rot 1 faces east, rot 3 faces west)
//               &wy=<cells>          height of a wall piece's bottom (default 1)
//               &floor=<id>&walls=<id>   room styles (default oak-planks, plaster); &walls=none hides the wall
//               &ref=1               a character standing beside it, for scale (44 voxels tall)
//               &sit=1               with ref: the character on the piece's seat anchor (plays 'sit' when the rig has it)
//               &anchors=1           mark the seat anchor(s) (yellow, with the facing) and the light position (orange)
//               &fp=0                hide the footprint outline
//   A grid:     no piece, or ?set=furniture|wall|trophies|stand|styles|all (default all but styles); a label under every
//               piece (click to open it), red where the art is missing. ?set=styles shows every floor and wall style.
//               &cat=<category> keeps one furniture category (seating, tables, storage, lighting, plants, rugs, decor, features).
//   Camera:     &az=<radians, 0 = from the front/south>&pol=<radians from straight up>&dist=<units>&turntable=1
//   Look:       &scheme=dark|light   &t=<seconds> freezes animation   &reduced=1 reduced motion (also prefers-reduced-motion)
//   Keys:       left / right = previous / next piece, R = rotate.   window.__homeArt = { ready, scene, camera, pieces }.
// Floors are instanced from the style's tile (one cell, top surface at y = 0); a wall tile stands with its inner face on
// z = 0 (the tile's back 4 voxels at z -4..0), one cell wide, 3 cells tall. A missing wall style draws as a plain slab.
// OWNER: home-art-furniture-a. Generic on purpose: trophies, stand and wall styles show up by themselves when they land.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Grid3, RAMPS, toMesh } from '../../voxel/engine.js';
import { buildModel } from '../../voxel/model.js';
import { VOXEL } from '../../voxel/contract.js';
import { FURNITURE, FLOOR_STYLES, WALL_STYLES } from '../../game/furniture.js';
import { TROPHIES } from '../../game/trophies.js';
import { STOREY } from '../../game/home.js';
import { furnitureArt, furnitureArtIds } from './furniture/index.js';
import { trophyArt, trophyArtIds } from './trophies/index.js';
import { floorStyle, wallStyle } from './styles/index.js';

const standMods = import.meta.glob('./stand.js', { eager: true });
const standMod = Object.values(standMods)[0] ?? null;
const standArt = standMod ? (standMod.default ?? standMod) : null;

const q = new URLSearchParams(location.search);
const num = (k, d) => (q.has(k) ? Number(q.get(k)) : d);
const scheme = q.get('scheme') === 'light' ? 'light' : 'dark';
const reduced = q.get('reduced') === '1' || (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
document.documentElement.classList.toggle('light', scheme === 'light');

// ---- what can be shown ----
const catalog = [
  ...FURNITURE.map((f) => ({ id: f.id, kind: 'furniture', group: f.category, mount: f.mount, footprint: f.footprint, name: f.name, art: furnitureArt(f.id) })),
  ...TROPHIES.map((t) => ({ id: t.id, kind: 'trophy', group: 'trophies', mount: 'floor', footprint: [1, 1], name: t.name, art: trophyArt(t.id) })),
  { id: 'armor-stand', kind: 'stand', group: 'stand', mount: 'floor', footprint: [1, 1], name: 'Armor stand', art: standArt?.build ? standArt : null },
];
for (const id of furnitureArtIds()) if (!catalog.some((c) => c.id === id)) catalog.push({ id, kind: 'furniture', group: 'other', mount: 'floor', footprint: [1, 1], name: id, art: furnitureArt(id) });
for (const id of trophyArtIds()) if (!catalog.some((c) => c.id === id)) catalog.push({ id, kind: 'trophy', group: 'other', mount: 'floor', footprint: [1, 1], name: id, art: trophyArt(id) });
const byId = new Map(catalog.map((c) => [c.id, c]));

const floorId = q.get('floor') ?? 'oak-planks', wallId = q.get('walls') ?? 'plaster';
const pieceId = q.get('piece');

// ---- stage ----
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
const scene = new THREE.Scene();
scene.background = new THREE.Color(scheme === 'light' ? 0xcfc8dc : 0x15121c);
scene.add(new THREE.HemisphereLight(scheme === 'light' ? 0xffffff : 0xc8c0ff, 0x302838, scheme === 'light' ? 1.8 : 1.3));
const sun = new THREE.DirectionalLight(0xfff2dd, 1.6); sun.position.set(3, 6, 5); scene.add(sun);
const info = document.getElementById('info'), labels = document.getElementById('labels'), bar = document.getElementById('bar');
const tags = []; // { el, at: Vector3 }
const warn = [];

// ---- helpers ----
const href = (params) => { const u = new URLSearchParams(q); for (const [k, v] of Object.entries(params)) (v == null ? u.delete(k) : u.set(k, v)); return '?' + u; };
const asTile = (g, origin, ramps) => { const m = toMesh(THREE, g, { scale: VOXEL, origin, outline: false, ramps: { ...RAMPS, ...ramps } }); return { geometry: m.geometry, material: m.material }; };
// A grid of identical tiles: one InstancedMesh. cells = [[x, z], ...] world cells (min corner).
function addTiles(tile, cells, y = 0) {
  const mesh = new THREE.InstancedMesh(tile.geometry, tile.material, cells.length), m = new THREE.Matrix4();
  cells.forEach(([x, z], i) => { m.makeTranslation(x, y, z); mesh.setMatrixAt(i, m); });
  mesh.instanceMatrix.needsUpdate = true; mesh.frustumCulled = false;
  scene.add(mesh);
  return mesh;
}
const rect = (x0, z0, w, d) => { const out = []; for (let z = z0; z < z0 + d; z++) for (let x = x0; x < x0 + w; x++) out.push([x, z]); return out; };
function floorTiles(id) {
  const mod = floorStyle(id);
  let g = null;
  try { g = mod?.tile?.() ?? null; } catch (e) { warn.push('floor ' + id + ': ' + e.message); }
  if (!g) { if (!mod) warn.push('floor ' + id + ': no art'); g = Grid3(32, 4, 32); g.v.fill('#6a5a74'); }
  return asTile(g, [0, 4, 0], mod?.ramps);
}
function wallTiles(id) {
  const mod = wallStyle(id);
  let g = null;
  try { g = mod?.tile?.() ?? null; } catch (e) { warn.push('wall ' + id + ': ' + e.message); }
  if (!g) { if (!mod) warn.push('wall ' + id + ': no art (plain slab)'); g = Grid3(32, STOREY * 32, 4); g.v.fill('#e4d8c0'); }
  return asTile(g, [0, 0, 4], mod?.ramps); // the inner face (grid z = 4) is on world z = 0
}
// a wall of w cells starting at cell x0, its inner face on z (addTiles puts the tile's min corner at (x, z))
function addWall(tile, x0, w, z) { return addTiles(tile, Array.from({ length: w }, (_, i) => [x0 + i, z]), 0); }

// A piece in the scene. Returns { group, built, art, seat, light, tris }.
function addPiece(entry, { x0 = 0, z0 = 0, rot = 0, wy = 1, centreX, lights = true } = {}) {
  const art = entry.art;
  const out = { entry, group: new THREE.Group(), built: null, art, error: null, tris: 0, hull: 0 };
  const [fw, fd] = entry.footprint, swap = rot % 2 === 1, W = swap ? fd : fw, D = swap ? fw : fd;
  out.W = W; out.D = D;
  if (!art) {
    out.error = 'no art';
    const box = new THREE.Mesh(new THREE.BoxGeometry(fw * 0.8, 0.5, fd * 0.8), new THREE.MeshBasicMaterial({ color: 0xaa4455, wireframe: true }));
    box.position.y = 0.25; out.group.add(box);
  } else {
    try {
      const model = art.build({ THREE });
      out.built = buildModel(THREE, model, { scale: art.voxel ?? VOXEL });
      out.group.add(out.built.root);
      out.group.traverse((o) => {
        if (o.isMesh && o.geometry.index) { if (o.name === 'outline') out.hull += o.geometry.index.count / 3; else out.tris += o.geometry.index.count / 3; }
      });
    } catch (e) { out.error = 'build failed: ' + e.message; console.error(entry.id, e); }
  }
  const s = art?.voxel ?? VOXEL;
  if (entry.mount === 'wall') out.group.position.set(centreX ?? x0 + fw / 2, wy, 0.0);
  else { out.group.position.set(x0 + W / 2, 0, z0 + D / 2); out.group.rotation.y = rot * Math.PI / 2; } // the world's convention: rot r = r * 90 degrees about +y (rot 1 faces east)
  scene.add(out.group);
  if (art?.light && lights) { // single piece only: a grid of lights would be too many for one scene
    const l = art.light, pl = new THREE.PointLight(l.color ?? 0xffcc88, l.intensity ?? 1, (l.distance ?? 120) * s);
    pl.position.set(...l.at.map((v) => v * s)); out.group.add(pl); out.light = l;
  }
  out.scale = s;
  return out;
}
function footprintLine(x0, z0, W, D) {
  const pts = [[0, 0], [W, 0], [W, D], [0, D]].map(([a, b]) => new THREE.Vector3(x0 + a, 0.012, z0 + b));
  const line = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: scheme === 'light' ? 0x553366 : 0xb8a0ff }));
  scene.add(line);
}
function tag(text, at, { missing = false, to = null } = {}) {
  const el = document.createElement(to ? 'a' : 'div');
  if (to) el.href = to;
  el.textContent = text; if (missing) el.className = 'missing';
  labels.append(el); tags.push({ el, at });
}

// ---- layouts ----
const actors = [], pieces = [];
let target = new THREE.Vector3(0, 0.5, 2), dist0 = 6, character = null;

if (pieceId && byId.has(pieceId)) {
  const entry = byId.get(pieceId), rot = ((num('rot', 0) % 4) + 4) % 4;
  const wallMount = entry.mount === 'wall';
  const roomW = 9, x0r = -4, roomD = 7;
  addTiles(floorTiles(floorId), rect(x0r, 0, roomW, roomD));
  if (wallId !== 'none') addWall(wallTiles(wallId), x0r, roomW, 0);
  const swap = rot % 2 === 1, [fw, fd] = entry.footprint, W = swap ? fd : fw, D = swap ? fw : fd;
  const px = Math.round(-W / 2 * 2) / 2, pz = 0;
  const p = addPiece(entry, { x0: px, z0: pz, rot, wy: num('wy', 1), centreX: 0 });
  pieces.push(p);
  if (!wallMount && q.get('fp') !== '0') footprintLine(px, pz, W, D);
  // frame the piece: the centre of its bounding box, the distance from its size
  const box = new THREE.Box3().setFromObject(p.group), size = box.getSize(new THREE.Vector3()), mid = box.getCenter(new THREE.Vector3());
  target.copy(mid); dist0 = 2.2 + Math.max(size.x, size.y * 1.3, size.z) * 1.9;
  // markers (a light's `at` is in centred model voxels, its `distance` in voxels: docs/ranked-game-home.md)
  if (q.get('anchors') === '1' && p.art) {
    const mk = (pos, color, r = 0.05) => { const m = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 8), new THREE.MeshBasicMaterial({ color, depthTest: false })); m.position.copy(pos); m.renderOrder = 9; p.group.add(m); return m; };
    const sa = p.art.seats ?? (p.art.seat ? [p.art.seat] : []);
    for (const seat of sa) {
      const at = new THREE.Vector3(...seat.at.map((v) => v * p.scale));
      mk(at, 0xffe040);
      const dir = new THREE.Vector3(Math.sin(seat.facing ?? 0), 0, Math.cos(seat.facing ?? 0)).multiplyScalar(0.3);
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([at, at.clone().add(dir)]), new THREE.LineBasicMaterial({ color: 0xffe040, depthTest: false })); line.renderOrder = 9; p.group.add(line);
    }
    if (p.art.light) mk(new THREE.Vector3(...p.art.light.at.map((v) => v * p.scale)), 0xff7040, 0.06);
  }
  // a character for scale, or sitting
  if (q.get('ref') === '1' || q.get('sit') === '1') {
    const { createCharacter } = await import('../../voxel/character.js');
    const { defaultLoadout } = await import('../../game/catalog.js');
    const c = createCharacter({ THREE, player: q.get('player') ?? 'cleo', loadout: defaultLoadout(), reducedMotion: reduced });
    const seat = p.art?.seat;
    if (q.get('sit') === '1' && seat) {
      c.root.position.copy(p.group.position);
      const a = new THREE.Vector3(...seat.at.map((v) => v * p.scale)).applyAxisAngle(new THREE.Vector3(0, 1, 0), p.group.rotation.y);
      c.root.position.add(a).y -= 14 * VOXEL;
      c.root.rotation.y = p.group.rotation.y + (seat.facing ?? 0);
      Promise.resolve(c.play?.('sit')).catch(() => {});
    } else c.root.position.set(px + W + 0.8, 0, pz + D / 2 + 0.2);
    scene.add(c.root); character = c;
    actors.push({ update: (dt) => c.update(dt) });
  }
  const stat = p.error ? p.error : 'tris ' + Math.round(p.tris) + ' (+' + Math.round(p.hull) + ' outline)';
  const u = p.art?.light ? ' · light' : '', s = p.art?.seat ? ' · seat' + (p.art.seats ? 's ' + p.art.seats.length : '') : '', an = p.art?.animate ? ' · animated' : '';
  info.textContent = pieceId + ' (' + entry.kind + ', ' + entry.mount + ' ' + entry.footprint.join('x') + ') ' + stat + s + u + an + (warn.length ? '\n' + warn.join('\n') : '');
} else {
  // ---- the grid ----
  const set = q.get('set') ?? 'all', cat = q.get('cat');
  const rot = ((num('rot', 0) % 4) + 4) % 4;
  const want = (c) => (cat ? c.group === cat : set === 'all' ? true : set === 'furniture' ? c.kind === 'furniture' : set === 'wall' ? c.mount === 'wall' : set === 'trophies' ? c.kind === 'trophy' : set === 'stand' ? c.kind === 'stand' : false);
  const MAXW = 18;
  let minX = 0, maxX = 0, maxZ = 0;
  if (set === 'styles') {
    // every floor style as a 5 x 4 patch, and every wall style as a 5-cell wall
    let x = 0;
    const wallZ = 0, floorZ0 = 1.5;
    for (const f of FLOOR_STYLES) {
      addTiles(floorTiles(f.id), rect(x, 2, 5, 4));
      tag(f.id, new THREE.Vector3(x + 2.5, 0, 6.1), { to: href({ floor: f.id, set: 'styles' }) });
      x += 6;
    }
    maxX = x - 1; maxZ = 6;
    x = 0;
    for (const w of WALL_STYLES) {
      addWall(wallTiles(w.id), x, 5, -3.0 + 0);
      tag(w.id, new THREE.Vector3(x + 2.5, 0, -2.95), { to: href({ walls: w.id, set: 'styles' }) });
      x += 6;
    }
    minX = 0; target.set(maxX / 2, 1, 1); dist0 = Math.max(maxX, 12) * 0.85; void wallZ; void floorZ0;
  } else {
    const list = catalog.filter(want);
    const rows = [];
    const sections = [list.filter((c) => c.mount === 'wall'), list.filter((c) => c.mount !== 'wall')];
    let z = 0;
    const groups = [];
    for (const sec of sections) {
      let x = 0, rowD = 0, row = [];
      const flush = () => { if (row.length) { groups.push({ row, z, depth: rowD }); z += rowD + 2.0; row = []; x = 0; rowD = 0; } };
      for (const c of sec) {
        const swap = c.mount !== 'wall' && rot % 2 === 1, [fw, fd] = c.footprint, W = swap ? fd : fw, D = c.mount === 'wall' ? 0.6 : (swap ? fw : fd);
        if (x + W > MAXW) flush();
        row.push({ c, x, W, D }); x += W + 0.6; rowD = Math.max(rowD, D); maxX = Math.max(maxX, x);
      }
      flush();
    }
    maxZ = z;
    // the wall rows first (furthest), a wall behind each piece
    addTiles(floorTiles(floorId), rect(-1, 0, Math.ceil(maxX) + 2, Math.ceil(maxZ) + 1));
    const wt = wallId === 'none' ? null : wallTiles(wallId);
    for (const { row, z: gz, depth } of groups) {
      for (const { c, x, W, D } of row) {
        const wallMount = c.mount === 'wall';
        if (wallMount && wt) addWall(wt, Math.floor(x), Math.ceil(W + 0.6), gz);
        const p = addPiece(c, { x0: x, z0: gz, rot: wallMount ? 0 : rot, wy: 0.9, centreX: x + W / 2, lights: false });
        if (wallMount) p.group.position.z = gz;
        pieces.push(p);
        tag(c.id.replace(/^trophy-/, ''), new THREE.Vector3(x + W / 2, 0, gz + (wallMount ? 0.9 : D + 0.15)), { missing: !!p.error, to: href({ piece: c.id, set: null, cat: null }) });
        void depth;
      }
    }
    target.set(maxX / 2, 0.5, maxZ / 2); dist0 = Math.max(maxX * 1.15, maxZ * 1.6, 8);
    const missing = pieces.filter((p) => p.error).map((p) => p.entry.id), made = pieces.length - missing.length;
    info.textContent = made + ' pieces with art, ' + missing.length + ' without' + (warn.length ? '\n' + warn.join('\n') : '') + ' · tris ' + Math.round(pieces.reduce((n, p) => n + p.tris, 0));
  }
  if (set === 'styles') info.textContent = 'floor styles: ' + FLOOR_STYLES.filter((f) => floorStyle(f.id)).length + '/' + FLOOR_STYLES.length + ', wall styles: ' + WALL_STYLES.filter((w) => wallStyle(w.id)).length + '/' + WALL_STYLES.length + (warn.length ? '\n' + warn.join('\n') : '');
}

// ---- the bar ----
{
  const link = (label, params, on) => { const a = document.createElement('a'); a.textContent = label; a.href = href(params); if (on) a.className = 'on'; bar.append(a); return a; };
  link('grid', { piece: null, set: null, cat: null }, !pieceId && q.get('set') !== 'styles');
  link('styles', { piece: null, set: 'styles' }, q.get('set') === 'styles');
  for (const s of ['furniture', 'wall', 'trophies', 'stand']) link(s, { piece: null, set: s, cat: null }, !pieceId && q.get('set') === s);
  const sel = document.createElement('select');
  sel.append(new Option('piece...', ''));
  const groups = new Map();
  for (const c of catalog) { if (!groups.has(c.group)) groups.set(c.group, []); groups.get(c.group).push(c); }
  for (const [g, list] of groups) { const og = document.createElement('optgroup'); og.label = g; for (const c of list) og.append(new Option(c.id + (c.art ? '' : ' (no art)'), c.id)); sel.append(og); }
  sel.value = pieceId ?? '';
  sel.onchange = () => { if (sel.value) location.search = href({ piece: sel.value }); };
  bar.append(sel);
  if (pieceId) { link('rot -', { rot: (num('rot', 0) + 3) % 4 }); link('rot +', { rot: (num('rot', 0) + 1) % 4 }); link('ref', { ref: q.get('ref') === '1' ? null : 1 }, q.get('ref') === '1'); link('anchors', { anchors: q.get('anchors') === '1' ? null : 1 }, q.get('anchors') === '1'); }
  const pick = (label, list, key, cur) => { const s = document.createElement('select'); s.title = label; for (const x of list) s.append(new Option(label + ' ' + x.id, x.id)); s.value = cur; s.onchange = () => { location.search = href({ [key]: s.value }); }; bar.append(s); };
  pick('floor', FLOOR_STYLES, 'floor', floorId);
  pick('walls', [...WALL_STYLES, { id: 'none' }], 'walls', wallId);
  link(scheme === 'dark' ? 'light' : 'dark', { scheme: scheme === 'dark' ? 'light' : 'dark' });
}
addEventListener('keydown', (e) => {
  const order = catalog.map((c) => c.id), i = order.indexOf(pieceId);
  if (e.key === 'ArrowRight' && i >= 0) location.search = href({ piece: order[(i + 1) % order.length] });
  if (e.key === 'ArrowLeft' && i >= 0) location.search = href({ piece: order[(i + order.length - 1) % order.length] });
  if (e.key === 'r') location.search = href({ rot: (num('rot', 0) + 1) % 4 });
});

// ---- camera and loop ----
const camera = new THREE.PerspectiveCamera(35, 1, 0.05, 400);
const controls = new OrbitControls(camera, canvas);
controls.target.copy(target);
const az = num('az', pieceId ? 0.45 : 0), pol = num('pol', pieceId ? 1.0 : 0.95), dist = num('dist', dist0);
camera.position.set(target.x + Math.sin(pol) * Math.sin(az) * dist, target.y + Math.cos(pol) * dist, target.z + Math.sin(pol) * Math.cos(az) * dist);
controls.autoRotate = q.get('turntable') === '1';
controls.update();
const resize = () => { const w = canvas.clientWidth, h = canvas.clientHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); };
addEventListener('resize', resize); resize();

const frozen = q.has('t') || reduced;
let t = num('t', 0), last = performance.now(), frames = 0;
const v = new THREE.Vector3();
const api = { ready: false, scene, camera, pieces, renderer };
window.__homeArt = api;
renderer.setAnimationLoop((now) => {
  const dt = frozen ? 0 : Math.min(0.1, (now - last) / 1000); last = now; t += dt;
  for (const p of pieces) if (p.built) { p.built.pose({ clip: 'idle', t, k: 0, time: t, reduced }); p.art.animate?.(p.built.parts, { t, reduced }); }
  for (const a of actors) a.update(dt);
  controls.update();
  renderer.render(scene, camera);
  const w = canvas.clientWidth, h = canvas.clientHeight;
  for (const { el, at } of tags) { v.copy(at).project(camera); el.style.left = ((v.x + 1) / 2 * w) + 'px'; el.style.top = ((1 - v.y) / 2 * h + 2) + 'px'; el.style.display = v.z < 1 ? '' : 'none'; }
  if (++frames === 3) api.ready = true;
});
void character;
