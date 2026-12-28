// Texture factory: bakes the pixel painters in paint.js once per scheme and wraps them as crisp three.js textures
// (nearest filtering, no mipmaps). Textures are cached; dispose() frees them.
import { toCanvas } from '../../pixel/engine.js';
import * as P from './paint.js';

const REPEAT = new Set(['fog1', 'fog2', 'fog3']);

// name -> (isLight) => baked sprite. Names ending in a digit/letter variant are independent textures.
const PAINT = {
  horizon: P.horizon, moon: P.moon,
  fog1: () => P.fogTile(1), fog2: () => P.fogTile(2), fog3: () => P.fogTile(3), beam: () => P.beam(), glow: () => P.glow(),
  flame0: () => P.flames(false)[0], flame1: () => P.flames(false)[1], wispA: () => P.wisps()[0], wispB: () => P.wisps()[1],
  batA: (L) => P.bats(L)[0], batB: (L) => P.bats(L)[1],
};

export function createTextures(THREE) {
  const cache = new Map();
  const get = (name, scheme = 'dark') => {
    const key = name + ':' + scheme;
    let t = cache.get(key);
    if (!t) {
      const paint = PAINT[name];
      if (!paint) throw new Error('haunted: unknown texture ' + name);
      const b = paint(scheme === 'light');
      t = new THREE.CanvasTexture(toCanvas(b));
      t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false;
      t.colorSpace = THREE.SRGBColorSpace;
      if (REPEAT.has(name)) t.wrapS = t.wrapT = THREE.RepeatWrapping;
      cache.set(key, t);
    }
    return t;
  };
  return { get, dispose: () => { for (const t of cache.values()) t.dispose(); cache.clear(); } };
}
