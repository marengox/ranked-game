// The 3D side of the voxel actors: outline colours, glow, a boss wrapper (states, clips, measuring) and hit testing helpers.
// Characters come from src/voxel/character.js (createCharacter), bosses from src/voxel/bosses/<id>.js through
// buildModel (src/voxel/model.js). The scene (index.js) owns when things happen; this file owns how a model is handled.
import * as THREE from 'three';
import { buildModel } from '../voxel/model.js';
import { BOSS_VOXEL } from '../voxel/contract.js';
import { stateKey } from './logic.js';

// The engine gives every voxel mesh an inverted-hull outline as a child named 'outline' (src/voxel/engine.js outline()). The scene only
// recolours them: a hero's is dark, a boss's is a rim tinted by its glow, and a hovered figure's is white.
const noRaycast = () => {};
export const isHull = (o) => o.name === 'outline';
export function setOutlineColor(root, color) {
  root.traverse((o) => { if (isHull(o) && o.material?.color) o.material.color.set(color); });
}

// One material system for every voxel model (heroes and bosses), so the scene and the models never fight over a material.
//   - The models own their materials: a boss's glow (emissive, unlit meshes, colour gain) and its own hit flash, a hero's hit flash
//     (character.js). The scene never writes material.emissive or material.color of a model.
//   - The scene owns two shader terms that it adds ON TOP, through onBeforeCompile (prepareMaterials):
//       uLift   a self-lift: the environments' lights are tuned for their own stone and grass, and dim ones (a lava cave, a night
//               tower) would leave a hero in the dark. Lit voxel materials add uLift x their own colour as light, so they read in
//               any theme. One value for the whole scene, set per theme and colour scheme (setLift). Unlit parts do not take it
//               (a glow is already as bright as its author wants it).
//     uBoost  a white add-on for hover and scene-driven flashes, one uniform object per model ({ value }), applied to lit and unlit
//             materials alike, so a hovered or flashing boss brightens all of it, glows included, and a model's own glow or flash
//             composes with it instead of being overwritten.
//   prepareMaterials() is cheap to call again each frame: it only patches materials it has not seen (models create some lazily, such
//   as the glow meshes of a boss on its first pose, or a hero's re-meshed bones after setLoadout).
const LIFT = { uLift: { value: 0.2 } };
export function setLift(v) { LIFT.uLift.value = v; }
export const createBoost = () => ({ value: 0 });
const BOOST_TERM = 'vec3(uBoost)';
function patch(m, boost) {
  m.userData.voxelBoost = boost;
  if (m.userData.voxelPatched) return;
  m.userData.voxelPatched = true;
  const lit = Boolean(m.emissive);
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uLift = LIFT.uLift;
    shader.uniforms.uBoost = m.userData.voxelBoost;
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uLift;\nuniform float uBoost;');
    shader.fragmentShader = lit
      ? shader.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * uLift + ${BOOST_TERM};`)
      : shader.fragmentShader.replace('#include <opaque_fragment>', `outgoingLight += ${BOOST_TERM};\n#include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => (lit ? 'voxel-lit' : 'voxel-unlit');
  m.needsUpdate = true;
}
// Patch every material under root (outline hulls excluded: they have their own colour and never light up) with the lift and the
// model's boost; opts.fog false keeps a boss readable through the fog (also for materials created later).
export function prepareMaterials(root, boost, { fog } = {}) {
  root.traverse((o) => {
    if (isHull(o)) { o.raycast = noRaycast; return; } // outlines never take part in picking
    for (const m of Array.isArray(o.material) ? o.material : o.material ? [o.material] : []) {
      if (!m.isMeshLambertMaterial && !m.isMeshBasicMaterial) continue;
      patch(m, boost);
      if (fog !== undefined && m.fog !== fog) { m.fog = fog; m.needsUpdate = true; }
    }
  });
}
export function setFog(root, fog) { root.traverse((o) => { for (const m of Array.isArray(o.material) ? o.material : o.material ? [o.material] : []) if (m.fog !== fog) { m.fog = fog; m.needsUpdate = true; } }); }

export function disposeModel(root) {
  root.traverse((o) => { o.geometry?.dispose(); for (const m of Array.isArray(o.material) ? o.material : o.material ? [o.material] : []) m.dispose?.(); });
}

// The ground footprint and height of a posed model, in world units (from its bounding boxes at rest).
export function measure(root) {
  root.updateWorldMatrix(true, true);
  const box = new THREE.Box3().setFromObject(root), size = box.getSize(new THREE.Vector3());
  return { width: Math.max(size.x, size.z), height: Math.max(0.1, box.max.y), depthZ: size.z, widthX: size.x, box };
}

// Rays that miss the box are not tested against the triangles (a boss has thousands of them).
const _box = new THREE.Box3();
export function rayHit(raycaster, root, pad = 0.12) {
  root.updateWorldMatrix(true, true);
  _box.setFromObject(root).expandByScalar(pad);
  if (!raycaster.ray.intersectsBox(_box)) return null;
  const hit = raycaster.intersectObject(root, true).find((h) => !isHull(h.object));
  return hit ?? null;
}

// A voxel boss module (src/voxel/bosses/<id>.js) as a scene object: every state built once, one shown at a time.
//   -> { root, show(n) -> state key shown, pose({ clip, t, k }), width, height, glowColor, dispose() }
// A state whose build throws is dropped (the next higher one stands in); it throws only when no state builds.
export function createVoxelBoss(mod, { outlineColor = '#e8e0ff', stand = 1 } = {}) {
  const scale = mod.voxel ?? BOSS_VOXEL, root = new THREE.Group(), views = new Map(), boost = createBoost();
  for (const key of Object.keys(mod.states ?? {}).map(Number)) {
    try {
      const def = mod.states[key], model = typeof def === 'function' ? def({ THREE }) : def;
      const built = buildModel(THREE, model, { scale });
      built.pose({ clip: 'idle', t: 0, k: 0 });
      prepareMaterials(built.root, boost, { fog: false }); // the lift and boost; a boss stays readable through the fog
      setOutlineColor(built.root, outlineColor);
      built.root.visible = false;
      root.add(built.root);
      views.set(key, { key, built, ...measure(built.root) });
    } catch (err) { console.warn(`ranked-game: boss ${mod.id} state ${key} failed to build`, err); }
  }
  if (!views.size) throw new Error(`voxel boss ${mod.id} has no buildable state`);
  const keys = [...views.keys()];
  let cur = null;
  // The scene may stand a boss bigger than it was drawn: stand is a factor, or (width, height of its full state as drawn) => factor.
  // Every state shares it, so a boss never changes size when a hero strikes.
  const drawn = views.get(stateKey(keys, 3)), factor = typeof stand === 'function' ? stand(drawn.width, drawn.height) : stand;
  if (factor !== 1) { root.scale.setScalar(factor); for (const v of views.values()) Object.assign(v, measure(v.built.root)); }
  const full = views.get(stateKey(keys, 3));
  return {
    root, width: full.width, height: full.height,
    get view() { return cur; },
    show(n) {
      const v = views.get(stateKey(keys, n));
      if (v === cur) return v.key;
      if (cur) cur.built.root.visible = false;
      cur = v; v.built.root.visible = true;
      return v.key;
    },
    // pose the shown state with the model's own animation, then patch whatever materials it created (lazily) while posing
    pose(state) { if (!cur) return; cur.built.pose(state); prepareMaterials(cur.built.root, boost, { fog: false }); },
    // hover / scene flash: a white add-on over everything, on top of the model's own glow and flash (never written to its materials)
    glow(k) { boost.value = k; },
    setOutlineColor(c) { for (const v of views.values()) setOutlineColor(v.built.root, c); },
    dispose() { for (const v of views.values()) v.built.dispose(); views.clear(); root.clear(); },
  };
}

// ---- neutral placeholders: what stands in when a voxel model fails to build (the scene logs the error; there is no 2D fallback) ----
// A plain two-block figure (body and head, two dark eyes) in a flat colour, lit like the models. Same shape as the real thing: a hero's is a
// group at the feet, a boss's has the createVoxelBoss interface, so the rest of the scene does not care which one it holds.
function figure({ w, h, color }) {
  const g = new THREE.Group(), mat = new THREE.MeshLambertMaterial({ color }), dark = new THREE.MeshLambertMaterial({ color: '#1a1424' });
  const body = new THREE.Mesh(new THREE.BoxGeometry(w, h * 0.58, w * 0.62), mat); body.position.y = h * 0.29;
  const head = new THREE.Mesh(new THREE.BoxGeometry(w * 0.78, h * 0.34, w * 0.62), mat); head.position.y = h * 0.58 + h * 0.17;
  g.add(body, head);
  for (const dx of [-0.2, 0.2]) { const eye = new THREE.Mesh(new THREE.BoxGeometry(w * 0.12, h * 0.06, 0.02), dark); eye.position.set(dx * w, h * 0.75, w * 0.31 + 0.011); g.add(eye); }
  return g;
}
export function createPlaceholderHero(color = '#8a8498') {
  const root = figure({ w: 0.62, h: 1.4, color });
  return { root, dispose() { disposeModel(root); root.clear(); } };
}
export function createPlaceholderBoss(id, color = '#7a5aa8') {
  const root = new THREE.Group(), body = figure({ w: 2.6, h: 3.0, color }), boost = createBoost();
  root.add(body);
  prepareMaterials(root, boost, { fog: false });
  const view = { key: 3, built: { root: body }, ...measure(body) };
  return {
    root, width: view.width, height: view.height, placeholder: true,
    get view() { return view; },
    show() { return 3; }, pose() {}, glow(k) { boost.value = k; }, setOutlineColor() {},
    dispose() { disposeModel(root); root.clear(); },
  };
}
