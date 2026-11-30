// Thumbnails for the Appearance tab: one small voxel head per option (a hairstyle, an eye shape, glasses, ...), rendered
// with the real character in one shared offscreen WebGL canvas, one picture per animation frame so the tab never stalls, and
// cached by look. Each option is drawn on the player's current draft with just that option changed, so the grid shows what
// you would get. Where WebGL or the character is not available the thumbnails are null and the buttons show their names.
//   createThumbs({ player, scheme }) -> { request(field, appearance, cb) -> cancel(), clear(), destroy(), get ok }
//     cb(dataUrl | null) is called once per request (maybe at once, from the cache).
import * as THREE from 'three';
import { createCharacter } from '../../voxel/character.js';
import { appearanceKey } from '../../game/appearance.js';

const W = 144, H = 96;         // CSS px of a thumbnail picture, 3:2 (drawn at 2x)
const FRAMES = {               // head framing per field: centre height (world units), view height, yaw (radians)
  hair: { y: 1.17, h: 0.94, yaw: 0.5 },
  hairColor: { y: 1.17, h: 0.94, yaw: 0.5 },
  facial: { y: 1.06, h: 0.6, yaw: 0 },
  eyewear: { y: 1.1, h: 0.56, yaw: 0 },
  eyes: { y: 1.09, h: 0.46, yaw: 0 },
  brows: { y: 1.1, h: 0.46, yaw: 0 },
  extras: { y: 1.07, h: 0.62, yaw: 0 },
  skin: { y: 1.1, h: 0.8, yaw: 0.3 },
};
const FALLBACK_FRAME = FRAMES.skin;
const nextFrame = () => new Promise((resolve) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(() => resolve()) : setTimeout(resolve, 16)));

export function createThumbs({ player, scheme = 'dark' } = {}) {
  let renderer, scene, camera, char, ok = true, disposed = false;
  const cache = new Map(), queue = [];
  let pumping = false;

  try {
    const canvas = Object.assign(document.createElement('canvas'), { width: W * 2, height: H * 2 });
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(1); renderer.setSize(W * 2, H * 2, false); renderer.setClearColor(0x000000, 0);
    scene = new THREE.Scene();
    camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 20);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8298, 2.0));
    const key = new THREE.DirectionalLight(0xfff4e4, 2.6); key.position.set(-2.5, 4, 5); scene.add(key);
    const rim = new THREE.DirectionalLight(0x9cc8ff, 1.0); rim.position.set(3, 3, -4); scene.add(rim);
    void scheme;
  } catch (err) { ok = false; console.warn('ranked-game: appearance thumbnails are not available', err); }

  function build(appearance) {
    if (char) { scene.remove(char.root); char.dispose(); char = null; }
    char = createCharacter({ THREE, player, appearance, reducedMotion: true });
    scene.add(char.root);
    char.update(0);
  }
  function draw(field, appearance) {
    if (!char) build(appearance);
    else if (typeof char.setAppearance === 'function') char.setAppearance(appearance);
    else build(appearance); // a character that takes its look only when built
    const f = FRAMES[field] ?? FALLBACK_FRAME, half = f.h / 2;
    camera.left = -half * (W / H); camera.right = half * (W / H); camera.top = half; camera.bottom = -half; camera.updateProjectionMatrix();
    camera.position.set(0, f.y, 6); camera.lookAt(0, f.y, 0);
    char.root.rotation.y = f.yaw;
    renderer.render(scene, camera);
    return renderer.domElement.toDataURL('image/png');
  }

  async function pump() {
    if (pumping) return;
    pumping = true;
    while (queue.length && !disposed) {
      await nextFrame();
      const job = queue.shift();
      if (!job || job.cancelled || disposed) continue;
      let url = null;
      try { url = draw(job.field, job.appearance); } catch (err) { console.warn('ranked-game: a thumbnail failed', err); }
      cache.set(job.key, url);
      job.cb(url);
    }
    pumping = false;
  }

  return {
    get ok() { return ok; },
    request(field, appearance, cb) {
      const key = `${field}|${appearanceKey(appearance)}`;
      if (!ok || disposed) { cb(null); return () => {}; }
      if (cache.has(key)) { cb(cache.get(key)); return () => {}; }
      const job = { key, field, appearance, cb, cancelled: false };
      queue.push(job); pump();
      return () => { job.cancelled = true; };
    },
    clear() { queue.length = 0; cache.clear(); },
    destroy() {
      if (disposed) return;
      disposed = true; queue.length = 0; cache.clear();
      if (char) { char.dispose(); char = null; }
      scene?.traverse((o) => { o.geometry?.dispose(); for (const m of Array.isArray(o.material) ? o.material : o.material ? [o.material] : []) m.dispose?.(); });
      renderer?.dispose(); renderer?.forceContextLoss();
    },
  };
}
