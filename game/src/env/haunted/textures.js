// Texture factory: bakes the pixel painters in paint.js once per scheme and wraps them as crisp three.js textures
// (nearest filtering, no mipmaps). Textures are cached; dispose() frees them.
import { toCanvas } from '../../pixel/engine.js';
import * as P from './paint.js';

const REPEAT = new Set(['brick', 'stoneBlocks', 'graveBlocks', 'daisSide', 'fog1', 'fog2', 'fog3']);

// name -> (isLight) => baked sprite. Names ending in a digit/letter variant are independent textures.
const PAINT = {
  brick: P.brick, stoneBlocks: (L) => P.stoneBlocks(L, true), graveBlocks: (L) => P.stoneBlocks(L, false), floor: P.floor,
  front1: (L) => P.podiumFront(L, 1, 24), front2: (L) => P.podiumFront(L, 2, 20), front3: (L) => P.podiumFront(L, 3, 15),
  top1: (L) => P.podiumTop(L, 1), top2: (L) => P.podiumTop(L, 2), top3: (L) => P.podiumTop(L, 3),
  daisTop: (L) => P.dais(L).base, runeGlow: (L) => P.dais(L).glow,
  daisSide: P.daisSide, horizon: P.horizon, windowArt: P.windowArt, door: P.door, moon: P.moon, sky: P.sky,
  fog1: () => P.fogTile(1), fog2: () => P.fogTile(2), fog3: () => P.fogTile(3), beam: () => P.beam(), glow: () => P.glow(),
  flame0: () => P.flames(false)[0], flame1: () => P.flames(false)[1], wispA: () => P.wisps()[0], wispB: () => P.wisps()[1],
  batA: (L) => P.bats(L)[0], batB: (L) => P.bats(L)[1], lantern: () => P.lanternGlass(),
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
