// Models for what stands in a home: furniture, trophies and armor stands from the art registries, and the neutral
// placeholder block for anything that has no art yet. OWNER: home-world worker. Contract: docs/ranked-game-home.md.
//
//   const props = createProps({ THREE, reducedMotion, makeFigure, skyMaterial? })
//     skyMaterial: the shared sky of sky-view.js; a piece whose art says sky: { x: [x0, x1], y: [y0, y1], z } (voxels, model space) gets a pane of it over
//     its painted-in view (the furniture window), so the window shows the real sky
//   props.build(obj, { loadout? }) -> { group, animate(state) | null, light | null, seats: [seat spec] | null, art, placeholder }
//   props.seatSpecs(ref) -> the art's seat spec(s) for a furniture id (no building), or null
//   props.dispose()
// The group stands on y = 0, centred on the footprint, facing +z (rot 0): the world only moves and turns it. Static models are
// built once per ref and cloned (geometry and materials are shared); a piece with animate() is built per instance.
// A stand's figure comes from makeFigure(obj) -> Character (the mannequin wearing the stand's outfit); its update() is
// returned as part of animate().
import { buildModel } from '../voxel/model.js';
import { Grid3, fill, Box, Cyl } from '../voxel/engine.js';
import { VOXEL } from '../voxel/contract.js';
import { furnitureById } from '../game/furniture.js';
import { footprintOf, STAND } from '../game/home.js';
import { furnitureArt } from './art/furniture/index.js';
import { hallArt } from '../hall/art/index.js';
import { trophyArt } from './art/trophies/index.js';

// Multi-seat art also exposes .seat for old single-seat previews.
const cushions = (art) => art?.seats ?? art?.seat ?? null;

const standModules = import.meta.glob('./art/stand.js', { eager: true });
const standArt = Object.values(standModules)[0]?.default ?? null;

// Heights (cells) of the placeholder blocks, by category: so a bed does not read as a wardrobe.
const HEIGHT = { seating: 0.55, tables: 0.75, storage: 1.3, lighting: 1.5, plants: 1.0, rugs: 0.04, features: 1.4, decor: 0.8 };
const COLOUR = { floor: '#9a9186', rug: '#8c7d99', wall: '#a39a8c' };

function boxModel(w, d, h, colour, lift = 0) {
  const vw = Math.max(4, Math.round(w * 32) - 6), vd = Math.max(4, Math.round(d * 32) - 6), vh = Math.max(2, Math.round(h * 32));
  const g = Grid3(vw, vh, vd);
  fill(g, colour, Box(0, 0, 0, vw, vh, vd));
  return { parts: { main: { grid: g, pivot: [vw / 2, -lift * 32, vd / 2], at: [0, 0, 0] } } };
}

// Wall pieces: back on the wall plane (z = 0), centred along x, bottom at y = 0, protruding toward +z.
function wallBlock(w, h, colour) {
  const vw = Math.round(w * 32) - 6, vh = Math.round(h * 32) - 6, g = Grid3(vw, vh, 6);
  fill(g, colour, Box(0, 0, 0, vw, vh, 6));
  return { parts: { main: { grid: g, pivot: [vw / 2, -3, 0], at: [0, 0, 0] } } };
}

// The stand's base and pole when art/stand.js is not there yet: a round plinth and a pole, in wood.
function standFallback() {
  const g = Grid3(24, 54, 24);
  fill(g, '#6b4a2f', Cyl('y', 12, 12, 10.5, 0, 3));
  fill(g, '#8a6240', Cyl('y', 12, 12, 8, 3, 5));
  fill(g, '#8a6240', Cyl('y', 12, 12, 2, 5, 54));
  return { parts: { main: { grid: g, pivot: [12, 0, 12], at: [0, 0, 0] } } };
}
function trophyFallback() {
  const g = Grid3(26, 40, 26);
  fill(g, '#6f6a72', Box(2, 0, 2, 24, 14, 24));
  fill(g, '#d9b24c', Cyl('y', 13, 13, 5, 14, 26));
  fill(g, '#f0cf6a', Cyl('y', 13, 13, 9, 26, 40));
  return { parts: { main: { grid: g, pivot: [13, 0, 13], at: [0, 0, 0] } } };
}

export function createProps({ THREE, reducedMotion = false, makeFigure = null, skyMaterial = null } = {}) {
  const skyGeos = new Map(); // art key -> PlaneGeometry (one per window art, shared by its instances)
  const cache = new Map(); // key -> { proto: Group, scale, art, placeholder }
  const warned = new Set();
  const warn = (key, e) => { if (!warned.has(key)) { warned.add(key); console.warn(`home: art for "${key}" failed, showing a block:`, e); } };

  const artOf = (obj) => (obj.kind === 'furniture' ? (furnitureArt(obj.ref) ?? hallArt(obj.ref)) : obj.kind === 'trophy' ? trophyArt(obj.ref) : standArt);
  const keyOf = (obj) => {
    const d = obj.data;
    const variant = d && (d.tint || d.trim || d.emblem) ? `:${d.tint ?? ''}|${d.trim ?? ''}|${d.emblem ?? ''}` : '';
    return `${obj.kind}:${obj.ref}${variant}`;
  };

  function placeholderModel(obj) {
    if (obj.kind === 'trophy') return trophyFallback();
    if (obj.kind === 'stand') return standFallback();
    const def = furnitureById(obj.ref), mount = def?.mount ?? 'floor';
    if (mount === 'wall') return wallBlock(def.footprint[0], def.footprint[1], COLOUR.wall);
    const [w, d] = def?.footprint ?? [1, 1];
    return boxModel(w, d, HEIGHT[def?.category] ?? 0.8, COLOUR[mount] ?? COLOUR.floor);
  }

  // Build (or fetch) the model for an object: { model, scale, art, placeholder }
  function modelFor(obj) {
    const art = artOf(obj);
    if (art?.build) {
      try {
        const opts = obj.data ? { THREE, ...obj.data } : { THREE };
        return { model: art.build(opts), scale: art.voxel ?? VOXEL, art, placeholder: false };
      } catch (e) { warn(keyOf(obj), e); }
    }
    return { model: placeholderModel(obj), scale: VOXEL, art: null, placeholder: true };
  }
  const hasMotion = (m) => Boolean(m.art?.animate || m.model?.animate);

  // The outline hulls get their viewport height from onBeforeRender, which Object3D.clone() does not copy: copy it across.
  function cloneModel(proto) {
    const copy = proto.clone(true), a = [], b = [];
    proto.traverse((o) => a.push(o)); copy.traverse((o) => b.push(o));
    a.forEach((o, i) => { if (o.onBeforeRender !== b[i].onBeforeRender && o.isMesh) b[i].onBeforeRender = o.onBeforeRender; });
    return copy;
  }
  function lightOf(art, scale) {
    const l = art?.light;
    if (!l) return null;
    // distance: world units, or voxels when large (the trophies write 90)
    return { color: l.color ?? 0xffc880, intensity: l.intensity ?? 1, distance: (l.distance ?? 6) > 20 ? l.distance * scale : (l.distance ?? 6), at: [(l.at?.[0] ?? 0) * scale, (l.at?.[1] ?? 40) * scale, (l.at?.[2] ?? 0) * scale] };
  }
  // A lamp piece with no art of its own still gives a light, so rooms read warm while the art lands.
  function placeholderLight(obj) {
    const def = obj.kind === 'furniture' ? furnitureById(obj.ref) : null;
    if (!def?.light) return null;
    return { color: 0xffc27a, intensity: 1, distance: 6, at: def.mount === 'wall' ? [0, 1.2, 0.3] : [0, 1.3, 0] };
  }

  function build(obj, { loadout, figure: withFigure = true } = {}) {
    const key = keyOf(obj);
    let entry = cache.get(key);
    const group = new THREE.Group();
    group.name = key;
    let animate = null, built = null;
    const fresh = () => {
      const m = modelFor(obj);
      return { ...m, built: buildModel(THREE, m.model, { scale: m.scale, ramps: m.model.ramps }) };
    };
    if (!entry) {
      const m = modelFor(obj);
      if (hasMotion(m)) entry = { ...m, animated: true };
      else { const b = buildModel(THREE, m.model, { scale: m.scale, ramps: m.model.ramps }); entry = { ...m, animated: false, proto: b.root, dispose: () => b.dispose() }; }
      cache.set(key, entry);
    }
    let shown;
    if (entry.animated) {
      shown = fresh();
      built = shown.built;
      group.add(built.root);
      const art = shown.art;
      animate = (state) => {
        if (reducedMotion) { built.pose({ clip: 'idle', t: 0, k: 0, reduced: true }); return; }
        built.pose({ clip: 'idle', t: state.t, k: 0 });
        art?.animate?.(built.parts, { t: state.t, reduced: reducedMotion });
      };
      if (reducedMotion) built.pose({ clip: 'idle', t: 0, k: 0, reduced: true });
      shown.dispose = () => built.dispose();
    } else {
      group.add(cloneModel(entry.proto));
      shown = entry;
    }
    let figure = null;
    if (obj.kind === 'stand' && makeFigure && withFigure) {
      try {
        figure = makeFigure({ ...obj, data: { ...obj.data, loadout: loadout ?? obj.data?.loadout ?? {} } });
        if (figure) {
          const at = shown.art?.figureAt ?? [0, 3, 0];
          figure.root.position.set(at[0] * shown.scale, at[1] * shown.scale, at[2] * shown.scale);
          group.add(figure.root);
        }
      } catch (e) { warn('stand figure', e); }
    }
    // the real sky in front of a window's painted one
    if (skyMaterial && shown.art?.sky) {
      const s = shown.art.sky, k = shown.scale, key = keyOf(obj);
      if (!skyGeos.has(key)) skyGeos.set(key, new THREE.PlaneGeometry((s.x[1] - s.x[0]) * k, (s.y[1] - s.y[0]) * k));
      const pane = new THREE.Mesh(skyGeos.get(key), skyMaterial);
      pane.position.set(((s.x[0] + s.x[1]) / 2 - (shown.art.sky.origin?.[0] ?? 16)) * k, ((s.y[0] + s.y[1]) / 2) * k, s.z * k);
      pane.name = 'sky';
      group.add(pane);
    }
    const motion = animate;
    const anim = motion || figure ? (state) => { motion?.(state); figure?.update(state.dt); } : null;
    return {
      group, animate: anim, art: shown.art, placeholder: shown.placeholder, figure,
      light: lightOf(shown.art, shown.scale) ?? (shown.placeholder ? placeholderLight(obj) : null),
      seats: cushions(shown.art),
      dispose() { figure?.dispose(); if (entry.animated) shown.dispose?.(); },
    };
  }

  return {
    build,
    seatSpecs: (ref) => cushions(furnitureArt(ref) ?? hallArt(ref)),
    voxelOf: (ref) => (furnitureArt(ref) ?? hallArt(ref))?.voxel ?? VOXEL,
    footprint: (obj) => footprintOf(obj),
    isStand: (obj) => obj.kind === 'stand' && obj.ref === STAND,
    dispose() { for (const e of cache.values()) e.dispose?.(); cache.clear(); for (const g of skyGeos.values()) g.dispose(); skyGeos.clear(); },
  };
}
