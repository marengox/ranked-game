// Catalog thumbnails, browser only: furniture, trophies and the armor stand rendered from their voxel art (one shared small
// WebGL renderer, an isometric camera, drawn one per frame so opening the catalog never stalls), room style swatches taken
// from the style tiles, and a drawn placeholder block for anything whose art has not landed. OWNER: home-edit.
//   thumbInto(img, { kind, ref, footprint, mount, name })   sets a placeholder now and the rendered picture when it is ready
//   styleSwatchUrl('floor' | 'walls', id) -> data URL (tile colours, or a hand-picked fallback colour pair)
import * as THREE from 'three';
import { buildModel } from '../../voxel/model.js';
import { createCharacter } from '../../voxel/character.js';
import { VOXEL } from '../../voxel/contract.js';
import { RAMPS } from '../../pixel/engine.js';
import { furnitureArt } from '../art/furniture/index.js';
import { trophyArt } from '../art/trophies/index.js';
import { floorStyle, wallStyle } from '../art/styles/index.js';

const SIZE = 112; // CSS px of a thumbnail box; rendered at 2x
const standModules = import.meta.glob('../art/stand.js', { eager: true });
const standArt = () => Object.values(standModules)[0]?.default ?? null;
const artOf = (kind, ref) => (kind === 'furniture' ? furnitureArt(ref) : kind === 'trophy' ? trophyArt(ref) : standArt());

const cache = new Map();   // key -> data URL
const waiting = new Map(); // key -> [img]
const queue = [];
let renderer = null, running = false;

function ensureRenderer() {
  if (renderer) return renderer;
  const canvas = document.createElement('canvas');
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1); renderer.setSize(SIZE * 2, SIZE * 2, false); renderer.setClearColor(0x000000, 0);
  return renderer;
}

// One model through the isometric camera, fitted to the frame. Returns a data URL, or null when the art cannot be built.
function renderModel(art, key) {
  const r = ensureRenderer();
  let model = null, built = null;
  try {
    model = art.build({ THREE });
    built = buildModel(THREE, model, { scale: art.voxel ?? VOXEL });
  } catch (err) { console.warn('home-edit: thumbnail art failed for ' + key, err); return null; }
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8298, 2.0));
  const sun = new THREE.DirectionalLight(0xfff4e4, 2.6); sun.position.set(-2, 4, 3); scene.add(sun);
  const rim = new THREE.DirectionalLight(0x9cc8ff, 1.0); rim.position.set(3, 2, -3); scene.add(rim);
  scene.add(built.root);
  if (art.figureAt) { // the armor stand holds a mannequin figure
    try { const c = createCharacter({ THREE, player: 'cleo', loadout: {}, reducedMotion: true, mannequin: true }), vx = art.voxel ?? VOXEL; c.root.position.set(art.figureAt[0] * vx, art.figureAt[1] * vx, art.figureAt[2] * vx); c.update(0); built.root.add(c.root); } catch { /* the stand alone */ }
  }
  built.pose?.({ clip: 'idle', t: 0, k: 0, reduced: true });
  built.root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(built.root), centre = box.getCenter(new THREE.Vector3());
  const dir = new THREE.Vector3(0.78, 0.62, 1).normalize();
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 50);
  cam.position.copy(centre).addScaledVector(dir, 10); cam.lookAt(centre); cam.updateMatrixWorld(true);
  const inv = cam.matrixWorldInverse, pts = [];
  for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) pts.push(new THREE.Vector3(x, y, z).applyMatrix4(inv));
  const minX = Math.min(...pts.map((p) => p.x)), maxX = Math.max(...pts.map((p) => p.x)), minY = Math.min(...pts.map((p) => p.y)), maxY = Math.max(...pts.map((p) => p.y));
  const half = Math.max(maxX - minX, maxY - minY) / 2 * 1.04 || 0.5, cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  cam.left = cx - half; cam.right = cx + half; cam.top = cy + half; cam.bottom = cy - half; cam.updateProjectionMatrix();
  r.render(scene, cam);
  const url = r.domElement.toDataURL('image/png');
  built.dispose?.();
  return url;
}

// ---- the drawn placeholder: an isometric block with the piece's footprint, wall pieces as a panel ----
const TINT = { furniture: ['#c8a06a', '#a07a46', '#7c5a32'], trophy: ['#f0cf6a', '#d2a62e', '#9a741a'], stand: ['#b9b2cf', '#8f88ab', '#6a6488'] };
function placeholderUrl({ kind, footprint = [1, 1], mount = 'floor' }) {
  const key = `ph:${kind}:${footprint}:${mount}`;
  if (cache.has(key)) return cache.get(key);
  const c = Object.assign(document.createElement('canvas'), { width: SIZE * 2, height: SIZE * 2 }), g = c.getContext('2d');
  const [top, left, right] = TINT[kind] ?? TINT.furniture, u = 52;
  const [w, d] = mount === 'wall' ? [footprint[0], 0.18] : footprint, h = mount === 'wall' ? footprint[1] * 0.9 : mount === 'rug' ? 0.08 : kind === 'furniture' ? 0.85 : 1.4;
  const iso = (x, y, z) => [c.width / 2 + (x - z) * u, c.height * 0.62 + (x + z) * u * 0.5 - y * u * 1.1];
  const ox = -w / 2, oz = -d / 2;
  const poly = (pts, fill) => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fillStyle = fill; g.fill(); g.lineWidth = 3; g.strokeStyle = 'rgba(0,0,0,.55)'; g.lineJoin = 'round'; g.stroke(); };
  poly([iso(ox, 0, oz + d), iso(ox + w, 0, oz + d), iso(ox + w, h, oz + d), iso(ox, h, oz + d)], left);
  poly([iso(ox + w, 0, oz + d), iso(ox + w, 0, oz), iso(ox + w, h, oz), iso(ox + w, h, oz + d)], right);
  poly([iso(ox, h, oz), iso(ox + w, h, oz), iso(ox + w, h, oz + d), iso(ox, h, oz + d)], top);
  const url = c.toDataURL('image/png');
  cache.set(key, url);
  return url;
}

function pump() {
  if (running) return;
  running = true;
  const step = () => {
    const job = queue.shift();
    if (!job) { running = false; return; }
    const url = cache.get(job.key) ?? renderModel(job.art, job.key);
    if (url) cache.set(job.key, url);
    for (const img of waiting.get(job.key) ?? []) if (url && img.isConnected !== false) img.src = url;
    waiting.delete(job.key);
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

export function thumbInto(img, item) {
  const key = `${item.kind}:${item.ref}`, art = artOf(item.kind, item.ref);
  img.alt = ''; img.draggable = false;
  if (cache.has(key)) { img.src = cache.get(key); return; }
  img.src = placeholderUrl(item);
  if (!art?.build) return;
  if (waiting.has(key)) { waiting.get(key).push(img); return; }
  waiting.set(key, [img]);
  queue.push({ key, art });
  pump();
}
export const hasArt = (kind, ref) => !!artOf(kind, ref)?.build;

// ---- room style swatches ----
const FALLBACK = {
  'floor:oak-planks': ['#b98a52', '#9a6e3c'], 'floor:birch-parquet': ['#e2c795', '#c9a96e'], 'floor:stone-tiles': ['#8d8a99', '#706d7c'],
  'floor:checker-marble': ['#ece8e0', '#3c3a46'], 'floor:plum-carpet': ['#7a3a6a', '#612c54'], 'floor:straw': ['#d8c25a', '#b79f3a'],
  'walls:plaster': ['#e6dcc8', '#d3c7ae'], 'walls:stone': ['#8a8794', '#6c6978'], 'walls:wood-panel': ['#8c5e36', '#6e4524'],
  'walls:brick': ['#a64a38', '#7e3426'], 'walls:striped-paper': ['#d7b6c8', '#b98aa6'], 'walls:logs': ['#7b5230', '#5a3a20'],
};
const colorOf = (m) => {
  if (!m) return null;
  if (typeof m === 'string' && m[0] === '#') return m;
  return RAMPS[m]?.[1] ?? null;
};
export function styleSwatchUrl(kind, id) {
  const key = `sw:${kind}:${id}`;
  if (cache.has(key)) return cache.get(key);
  const S = 32, c = Object.assign(document.createElement('canvas'), { width: S, height: S }), g = c.getContext('2d');
  const art = kind === 'floor' ? floorStyle(id) : wallStyle(id);
  let painted = false;
  try {
    const grid = art?.tile?.();
    if (grid) {
      const { w, h, d, v } = grid, at = (x, y, z) => v[(z * h + y) * w + x];
      for (let a = 0; a < S; a++) for (let b = 0; b < S; b++) {
        let m = 0;
        if (kind === 'floor') { for (let y = h - 1; y >= 0 && !m; y--) m = at(Math.min(a, w - 1), y, Math.min(b, d - 1)); }
        else { const y = Math.min(h - 1, Math.max(0, Math.round(h * 0.5) + (S / 2 - b))); for (let z = d - 1; z >= 0 && !m; z--) m = at(Math.min(a, w - 1), y, z); }
        const col = colorOf(m);
        if (col) { g.fillStyle = col; g.fillRect(a, b, 1, 1); painted = true; }
      }
    }
  } catch { painted = false; }
  if (!painted) {
    const [p, q] = FALLBACK[`${kind === 'floor' ? 'floor' : 'walls'}:${id}`] ?? ['#8f88ab', '#6a6488'];
    g.fillStyle = p; g.fillRect(0, 0, S, S); g.fillStyle = q;
    for (let i = 0; i < S; i += 8) g.fillRect(0, i + 7, S, 1), g.fillRect(i + (kind === 'floor' ? 0 : 4), 0, 1, S);
  }
  const url = c.toDataURL('image/png');
  cache.set(key, url);
  return url;
}
