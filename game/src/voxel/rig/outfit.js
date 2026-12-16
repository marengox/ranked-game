// No Three objects, voxel grids or executable item callbacks cross the worker seam.
import { VOXEL } from '../contract.js';
import { geometryBuffers, RAMPS } from '../engine.js';
import { composeGrids, GRID_BONES } from './compose.js';
import { anchorOf, jointRest, GRIDS } from './skeleton.js';
import { bbox } from './kit.js';

// Rest pose in world units; include attached models but not held items.
export function outfitBounds(comp) {
  let top = 0, rad = 0;
  const take = (joint, g, origin) => {
    const b = bbox(g);
    if (!b) return;
    top = Math.max(top, joint[1] + b.y1 - origin[1]);
    rad = Math.max(rad, Math.abs(joint[0] + b.x0 - origin[0]), Math.abs(joint[0] + b.x1 - origin[0]), Math.abs(joint[2] + b.z0 - origin[2]), Math.abs(joint[2] + b.z1 - origin[2]));
  };
  for (const bone of GRID_BONES) take(jointRest(bone), comp.grids[bone], GRIDS[bone].origin);
  for (const a of comp.attached) {
    const an = anchorOf(a.anchor), j = jointRest(an.bone).map((v, i) => v + an.at[i]);
    if (a.model.parts) for (const p of Object.values(a.model.parts)) take(j.map((v, i) => v + (p.at?.[i] ?? 0)), p.grid, p.pivot ?? [0, 0, 0]);
    else take(j, a.model, a.at);
  }
  return { height: top * VOXEL, radius: Math.max(rad, 4) * VOXEL };
}

export function itemModel(entry, kind) {
  if (entry.model.parts) return entry.model;
  const pivot = kind === 'held' ? entry.grip : entry.at;
  return { parts: { main: { grid: entry.model, pivot, at: [0, 0, 0] } } };
}

// A job owns all its arrays. Transfer them rather than copying a character's
// full grids (including thousands of material strings) onto the draw thread.
export function bakeOutfit(options) {
  const comp = composeGrids(options);
  const transfer = [];
  function mesh(grid, origin, ramps) {
    const data = geometryBuffers(grid, { origin, scale: VOXEL, ramps });
    for (const value of Object.values(data)) if (ArrayBuffer.isView(value)) transfer.push(value.buffer);
    return data;
  }
  function modelFor(entry, kind) {
    const model = itemModel(entry, kind), parts = {};
    for (const [name, part] of Object.entries(model.parts)) {
      const ramps = { ...RAMPS, ...entry.ramps, ...model.ramps, ...part.ramps };
      parts[name] = { at: part.at, parent: part.parent, buffers: mesh(part.grid, part.pivot, ramps) };
    }
    const { slot, id, anchor, rotate } = entry;
    return { slot, id, anchor, rotate, model: { parts } };
  }
  const bones = {};
  for (const bone of GRID_BONES) bones[bone] = mesh(comp.grids[bone], GRIDS[bone].origin, comp.ramps);
  const outfit = {
    bones, bounds: outfitBounds(comp), appearance: comp.appearance,
    blink: comp.blink && mesh(comp.blink.head, GRIDS.head.origin, comp.ramps),
    held: comp.held.map(entry => modelFor(entry, 'held')),
    attached: comp.attached.map(entry => modelFor(entry, 'attached')),
  };
  return { outfit, transfer };
}
