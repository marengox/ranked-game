// Turn a part hierarchy (voxel grids with pivots) into three.js objects, and animate it. Used by bosses (and
// available to characters). OWNER (after the foundation): vox-rig worker; keep the API.
//
// Model = {
//   parts: { [name]: { grid, pivot: [x, y, z], at: [x, y, z], parent?: name } },
//     grid:  a Grid3 (src/voxel/engine.js)
//     pivot: the voxel-space point in this grid that is the joint (rotations happen about it)
//     at:    where that joint sits in the parent's space (voxels; for a root part: model space, ground at y = 0)
//   ramps?: { [key]: [highlight, base, mid, shadow, outline] }   // model-specific materials (parts may carry their own too)
//   animate?(parts, { clip, t, k }),   // set parts[name].rotation / .position (offsets from rest) each frame;
//                                      // clip: 'idle' | 'hit' | 'attack' | 'defeated', t: seconds, k: 0..1 for one-shots
// }
import { toMesh, meshFromBuffers, RAMPS } from './engine.js';

// opts.ramps: extra ramps below the model's (e.g. an item module's); a part's own ramps win over the model's.
export function buildModel(THREE, model, { scale, ramps: extra } = {}) {
  const root = new THREE.Group(), parts = {}, rest = {};
  const names = Object.keys(model.parts);
  for (const name of names) {
    const p = model.parts[name], joint = new THREE.Group();
    joint.name = name;
    const mesh = p.buffers ? meshFromBuffers(THREE, p.buffers)
      : toMesh(THREE, p.grid, { scale, origin: p.pivot, ramps: { ...RAMPS, ...extra, ...model.ramps, ...p.ramps } });
    joint.add(mesh);
    parts[name] = joint;
  }
  for (const name of names) {
    const p = model.parts[name], joint = parts[name];
    joint.position.set(p.at[0] * scale, p.at[1] * scale, p.at[2] * scale);
    (p.parent ? parts[p.parent] : root).add(joint);
    rest[name] = { position: joint.position.clone(), rotation: joint.rotation.clone(), scale: joint.scale.clone() };
  }
  return {
    root, parts,
    // Reset every part to its rest pose, then let the model's animate() offset it.
    pose(state) {
      for (const name of names) { const j = parts[name], r = rest[name]; j.position.copy(r.position); j.rotation.copy(r.rotation); j.scale.copy(r.scale); }
      model.animate?.(parts, state, { scale });
    },
    dispose() { root.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); }); },
  };
}
