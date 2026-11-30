// HUD portraits: each hero's head and shoulders, seen from the front, rendered from the same voxel character the stage shows
// by one small shared offscreen renderer (one WebGL context for all portraits) and handed out as image data URLs. The boss panel's
// icon is rendered the same way from the voxel boss (bossIconUrl). There is no 2D path: null means no WebGL or a model that cannot
// be built (logged); the HUD then shows a neutral tile.
//   portraitUrl(player, loadout, appearance?) -> 'data:image/png;base64,...' | null
//   Results are cached per player, loadout and appearance; a hero's character is rebuilt only when its gear changes.
//   disposePortraits() frees the renderer and the characters (tests, hot reload).
import * as THREE from 'three';
import { createCharacter } from '../voxel/character.js';
import { loadoutKey } from './logic.js';
import { voxelBoss } from '../voxel/bosses/index.js';
import { createVoxelBoss } from './voxels.js';

import { appearanceKey } from './appearance-key.js';

export const PORTRAIT_PX = 128;
const VIEW = 1.0; // world units seen across the portrait (30 voxels: the head and the shoulders, the front view)

let gl = null, failed = false;
const cache = new Map(), actors = new Map();

function ensureRenderer() {
  if (gl || failed) return gl;
  try {
    const canvas = Object.assign(document.createElement('canvas'), { width: PORTRAIT_PX, height: PORTRAIT_PX });
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(1);
    renderer.setSize(PORTRAIT_PX, PORTRAIT_PX, false);
    renderer.setClearColor(0x000000, 0);
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8298, 2.1));
    const key = new THREE.DirectionalLight(0xfff4e4, 2.6); key.position.set(-2.5, 4, 5); scene.add(key);
    const camera = new THREE.OrthographicCamera(-VIEW / 2, VIEW / 2, VIEW / 2, -VIEW / 2, 0.1, 20);
    gl = { renderer, scene, camera };
  } catch (err) {
    failed = true;
    console.warn('ranked-game: no WebGL, the portraits show neutral tiles', err);
  }
  return gl;
}

function actorFor(player, loadout, appearance) {
  let a = actors.get(player);
  if (!a) {
    const char = createCharacter({ THREE, player, loadout, ...(appearance ? { appearance } : null) });
    char.update(0);
    a = { char };
    gl.scene.add(char.root);
    actors.set(player, a);
  } else {
    a.char.setLoadout(loadout);
    if (appearance) a.char.setAppearance?.(appearance);
  }
  return a;
}

export function portraitUrl(player, loadout = {}, appearance = null) {
  const key = player + ':' + loadoutKey(loadout) + ':' + appearanceKey(appearance);
  if (cache.has(key)) return cache.get(key);
  if (!ensureRenderer()) return null;
  let url = null;
  try {
    const a = actorFor(player, loadout, appearance);
    for (const [id, other] of actors) other.char.root.visible = id === player;
    a.char.root.rotation.y = 0;
    a.char.root.position.set(0, 0, 0);
    a.char.update(0);
    const top = Math.max(0.9, a.char.bounds().height), { camera, renderer, scene } = gl;
    camera.position.set(0, top - VIEW * 0.42, 6);
    camera.lookAt(0, top - VIEW * 0.42, 0);
    camera.updateMatrixWorld();
    renderer.render(scene, camera);
    url = renderer.domElement.toDataURL('image/png');
  } catch (err) {
    console.error('ranked-game: portrait of ' + player + ' failed', err);
  }
  cache.set(key, url);
  return url;
}

// The boss as a small idle picture for the state with `remaining` heroes still to strike (3 = full strength, 0 = beaten), seen a little
// from the side and above, fitted into the square. null when there is no WebGL or the model cannot be built.
export function bossIconUrl(id, remaining = 3) {
  const key = 'boss:' + id + ':' + remaining;
  if (cache.has(key)) return cache.get(key);
  if (!ensureRenderer()) return null;
  let url = null, boss = null;
  try {
    const mod = voxelBoss(id);
    if (!mod) throw new Error('no voxel module for boss ' + id);
    boss = createVoxelBoss(mod);
    boss.show(remaining);
    boss.pose({ clip: remaining === 0 ? 'defeated' : 'idle', t: 0, k: remaining === 0 ? 1 : 0 });
    const { camera, renderer, scene } = gl, box = boss.view.box, c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
    const span = Math.max(size.x, size.y, size.z * 0.6) * 1.1, saved = [camera.left, camera.right, camera.top, camera.bottom];
    for (const a of actors.values()) a.char.root.visible = false;
    scene.add(boss.root);
    camera.left = -span / 2; camera.right = span / 2; camera.top = span / 2; camera.bottom = -span / 2; camera.updateProjectionMatrix();
    camera.position.set(c.x + Math.sin(0.4) * 8, c.y + 2.2, c.z + Math.cos(0.4) * 8);
    camera.lookAt(c);
    camera.updateMatrixWorld();
    renderer.render(scene, camera);
    url = renderer.domElement.toDataURL('image/png');
    scene.remove(boss.root);
    [camera.left, camera.right, camera.top, camera.bottom] = saved; camera.updateProjectionMatrix();
  } catch (err) {
    console.error('ranked-game: boss icon of ' + id + ' failed', err);
  }
  try { boss?.dispose(); } catch { /* already gone */ }
  cache.set(key, url);
  return url;
}

export function disposePortraits() {
  for (const a of actors.values()) a.char.dispose();
  actors.clear(); cache.clear();
  gl?.renderer.dispose(); gl = null; failed = false;
}
