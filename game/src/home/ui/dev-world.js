// DEV ONLY (the dev page src/home/ui/dev.html): a small stand-in for home-world's world with the same edit-mode API, so edit mode can be
// driven and screenshotted without the real home. Boxes stand in for furniture without art. Not shipped (only index.html builds).
import * as THREE from 'three';
import { footprintOf, STOREY, wallLength, mountOf } from '../../game/home.js';
import { furnitureById } from '../../game/furniture.js';
import { buildModel } from '../../voxel/model.js';
import { VOXEL } from '../../voxel/contract.js';
import { createCharacter } from '../../voxel/character.js';
import { furnitureArt } from '../art/furniture/index.js';
import { trophyArt } from '../art/trophies/index.js';
const standArt = Object.values(import.meta.glob('../art/stand.js', { eager: true }))[0]?.default ?? null;
import { styleSwatchUrl } from './thumbs.js';

const FLOOR = { 'oak-planks': 0xb98a52, 'birch-parquet': 0xe2c795, 'stone-tiles': 0x8d8a99, 'checker-marble': 0xcfcbc4, 'plum-carpet': 0x7a3a6a, straw: 0xd8c25a };
const WALLC = { plaster: 0xe6dcc8, stone: 0x8a8794, 'wood-panel': 0x8c5e36, brick: 0xa64a38, 'striped-paper': 0xd7b6c8, logs: 0x7b5230 };
const WALL_POSE = { n: (a, w, y, len, d) => [[a + w / 2, y, 0], 0], s: (a, w, y, len, d) => [[a + w / 2, y, d], Math.PI], w: (a, w, y) => [[0, y, a + w / 2], Math.PI / 2], e: (a, w, y, len) => [[len, y, a + w / 2], -Math.PI / 2] };

export function createDevWorld({ container, home, reducedMotion = false }) {
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none';
  container.appendChild(canvas);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(36, 1, 0.1, 100);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8298, 1.9));
  const sun = new THREE.DirectionalLight(0xfff0dc, 2.4); sun.position.set(-4, 9, 7); scene.add(sun);
  const roomG = new THREE.Group(), objG = new THREE.Group(), gridG = new THREE.Group(); scene.add(roomG, objG, gridG);
  let cur = home, editing = false, selected = null, ghostG = null, ghostKey = '', ghostSel = null, az = 0, polar = 0.85, dist = 17.5, raf = 0;
  const entries = new Map(), raycaster = new THREE.Raycaster(), box = new THREE.Box3();
  const selBox = new THREE.Box3Helper(new THREE.Box3(), 0xffe066); selBox.visible = false; scene.add(selBox);
  const room = () => cur.spaces[0];

  function shell(h) {
    roomG.clear();
    const s = h.spaces[0], [W, D] = s.size;
    const floor = new THREE.Mesh(new THREE.BoxGeometry(W, 0.1, D), new THREE.MeshLambertMaterial({ color: FLOOR[s.style.floor] ?? 0x888888 }));
    floor.position.set(W / 2, -0.05, D / 2); roomG.add(floor);
    const wm = new THREE.MeshLambertMaterial({ color: WALLC[s.style.walls] ?? 0xdddddd });
    const slab = (w, h2, x, y, z, rotY, mat = wm) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h2, 0.12), mat); m.position.set(x, y, z); m.rotation.y = rotY; roomG.add(m); };
    slab(W, STOREY, W / 2, STOREY / 2, -0.06, 0); slab(D, STOREY, -0.06, STOREY / 2, D / 2, Math.PI / 2); slab(D, STOREY, W + 0.06, STOREY / 2, D / 2, Math.PI / 2);
    for (const op of s.openings) if (op.wall === 's') { /* the south wall is cut away to see in */ }
    slab(W, 0.25, W / 2, 0.125, D + 0.06, 0);
  }
  function buildObject(o) {
    const g = new THREE.Group(), wall = mountOf(o) === 'wall', fp = wall ? furnitureById(o.ref).footprint : footprintOf(o);
    const art = o.kind === 'furniture' ? furnitureArt(o.ref) : o.kind === 'trophy' ? trophyArt(o.ref) : null;
    let built = null;
    const art2 = o.kind === 'stand' ? standArt : art;
    if (art2?.build) { try { built = buildModel(THREE, art2.build({ THREE }), { scale: art2.voxel ?? VOXEL }); g.add(built.root); } catch { built = null; } }
    if (!built) {
      const [w, d] = fp, h = wall ? fp[1] * 0.8 : o.kind === 'stand' ? 0.1 : 0.7;
      const m = new THREE.Mesh(new THREE.BoxGeometry(wall ? w * 0.9 : w * 0.9, h, wall ? 0.15 : d * 0.9), new THREE.MeshLambertMaterial({ color: o.kind === 'trophy' ? 0xd2a62e : mountOf(o) === 'rug' ? 0x6a4a8a : 0xa07a46 }));
      m.position.set(0, h / 2, wall ? 0.08 : 0); g.add(m);
    }
    if (o.kind === 'stand') {
      try { const c = createCharacter({ THREE, player: 'cleo', loadout: o.data?.loadout ?? {}, reducedMotion: true, mannequin: true }); c.update(0); const at = standArt?.figureAt ?? [0, 0, 0], vx = standArt?.voxel ?? VOXEL; c.root.position.set(at[0] * vx, at[1] * vx, at[2] * vx); g.add(c.root); g.userData.char = c; } catch { /* no character */ }
    }
    if (wall) {
      const [pos, rot] = WALL_POSE[o.wall](o.at[0], fp[0], o.y ?? 0, wallLength(room(), 'e') && room().size[0], room().size[1]);
      g.position.set(...pos); g.rotation.y = rot;
    } else {
      g.position.set(o.at[0] + fp[0] / 2, 0, o.at[1] + fp[1] / 2); g.rotation.y = (o.rot ?? 0) * Math.PI / 2;
    }
    g.updateMatrixWorld(true);
    const hull = new THREE.Box3().setFromObject(g);
    g.userData = { ...g.userData, uid: o.uid, hull: hull.clone() };
    return g;
  }
  function renderObjects() {
    const seen = new Set();
    for (const o of cur.objects) {
      seen.add(o.uid);
      const k = JSON.stringify(o) + JSON.stringify(room().size);
      const e = entries.get(o.uid);
      if (e?.k === k) continue;
      if (e) { objG.remove(e.g); }
      const g = buildObject(o); objG.add(g); entries.set(o.uid, { k, g });
    }
    for (const [uid, e] of entries) if (!seen.has(uid)) { objG.remove(e.g); entries.delete(uid); }
    if (selected) markSelected();
  }
  function markSelected() {
    const e = selected && entries.get(selected);
    selBox.visible = !!e; if (e) { selBox.box.copy(e.g.userData.hull).expandByScalar(0.04); }
  }
  function drawGrid() {
    gridG.clear();
    if (!editing) return;
    const [W, D] = room().size, pts = [];
    for (let x = 0; x <= W; x++) pts.push(x, 0.01, 0, x, 0.01, D);
    for (let z = 0; z <= D; z++) pts.push(0, 0.01, z, W, 0.01, z);
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    gridG.add(new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.28 })));
  }
  function place() {
    const [W, D] = room().size, tx = W / 2, tz = D / 2 + 0.5;
    camera.position.set(tx + Math.sin(az) * dist * Math.cos(polar), dist * Math.sin(polar), tz + Math.cos(az) * dist * Math.cos(polar));
    camera.lookAt(tx, 0.9, tz);
  }
  function resize() { const w = container.clientWidth || 1280, h = container.clientHeight || 720; renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1)); renderer.setSize(w, h, false); camera.aspect = w / h; camera.setViewOffset(w, h, -50, 30, w, h); camera.updateProjectionMatrix(); }
  const ro = new ResizeObserver(resize); ro.observe(container); resize();
  // a stub orbit on left drag over empty space
  let orbit = null;
  canvas.addEventListener('pointerdown', (e) => { if (e.button === 0) { orbit = { x: e.clientX, az }; canvas.setPointerCapture(e.pointerId); } });
  canvas.addEventListener('pointermove', (e) => { if (orbit) { az = Math.max(-0.9, Math.min(0.9, orbit.az - (e.clientX - orbit.x) * 0.006)); } });
  canvas.addEventListener('pointerup', () => { orbit = null; });

  const ndc = (x, y) => { const r = canvas.getBoundingClientRect(); return new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1); };
  const world = {
    canvas,
    get home() { return cur; },
    setHome(h) { const restyle = JSON.stringify(h.spaces) !== JSON.stringify(cur.spaces); cur = h; if (restyle) { shell(cur); drawGrid(); } renderObjects(); },
    setEditMode(on) { editing = !!on; drawGrid(); },
    setSelected(uid) { selected = uid; if (!uid) selBox.visible = false; else markSelected(); },
    setGhost(g) {
      if (!g) { if (ghostG) { scene.remove(ghostG); ghostG = null; ghostKey = ''; } return; }
      const key = JSON.stringify([g.kind, g.ref, g.at, g.rot, g.wall, g.y, g.loadout]);
      const valid = g.valid;
      if (key !== ghostKey) {
        if (ghostG) scene.remove(ghostG);
        ghostG = buildObject({ uid: '__ghost__', kind: g.kind, ref: g.ref, space: g.space, at: g.at, rot: g.rot, wall: g.wall, y: g.y, data: { loadout: g.loadout } });
        scene.add(ghostG); ghostKey = key;
        ghostG.traverse((o) => { if (o.material) { o.material = o.material.clone(); o.material.transparent = true; o.material.opacity = 0.62; o.material.depthWrite = false; } });
      }
      ghostG.traverse((o) => { if (o.material?.color) o.material.color.set(valid ? 0x7dff9a : 0xff6a6a); if (o.material?.emissive) o.material.emissive.set(valid ? 0x103a1a : 0x4a1010); });
    },
    pick(cx, cy) {
      raycaster.setFromCamera(ndc(cx, cy), camera);
      const s = room(), [W, D] = s.size, ray = raycaster.ray;
      const planeHit = (n, c) => { const p = new THREE.Plane(n, -c), v = new THREE.Vector3(); return ray.intersectPlane(p, v) ? { v, t: v.distanceTo(ray.origin) } : null; };
      const fl = planeHit(new THREE.Vector3(0, 1, 0), 0);
      const cell = fl && fl.v.x >= 0 && fl.v.x < W && fl.v.z >= 0 && fl.v.z < D ? [Math.floor(fl.v.x), Math.floor(fl.v.z)] : null;
      let wall = null, wt = Infinity;
      for (const [w, n, c] of [['n', [0, 0, 1], 0], ['w', [1, 0, 0], 0], ['e', [-1, 0, 0], W]]) {
        const h = planeHit(new THREE.Vector3(...n), w === 'e' ? -c : c);
        if (!h || h.v.y < 0 || h.v.y >= STOREY || h.v.x < -0.01 || h.v.x > W + 0.01 || h.v.z < -0.01 || h.v.z > D + 0.01) continue;
        const along = Math.floor(w === 'n' ? h.v.x : h.v.z);
        if (along < 0 || along >= wallLength(s, w)) continue;
        if (h.t < wt) { wt = h.t; wall = { wall: w, along, y: Math.floor(h.v.y) }; }
      }
      let object = null, ot = Infinity;
      for (const [uid, e] of entries) { const hit = ray.intersectBox(e.g.userData.hull, new THREE.Vector3()); if (hit) { const t = hit.distanceTo(ray.origin); if (t < ot) { ot = t; object = uid; } } }
      if (!cell && !wall && !object) return null;
      return { object, space: s.id, cell, wall };
    },
    onWalkBlocked() {}, dispose() { cancelAnimationFrame(raf); ro.disconnect(); renderer.dispose(); canvas.remove(); },
  };
  shell(cur); renderObjects(); place();
  const loop = () => { raf = requestAnimationFrame(loop); place(); renderer.render(scene, camera); };
  loop();
  Object.defineProperty(world, 'cellScreen', { value: (x, z, y = 0) => { const v = new THREE.Vector3(x, y, z).project(camera), r = canvas.getBoundingClientRect(); return [r.left + (v.x + 1) / 2 * r.width, r.top + (1 - v.y) / 2 * r.height]; } });
  void reducedMotion;
  return world;
}
