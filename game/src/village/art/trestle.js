// Nitocris's Kingfisher crossing. Both rows of timber sit *outside* the
// plank lips. The walkable boards themselves belong to streamed terrain.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { toGeometry } from '../../voxel/engine.js';
import { VOXEL } from '../../voxel/contract.js';
import sill from './trestle/sill.js';
import newel from './trestle/newel.js';
import upright from './trestle/upright.js';
import rail from './trestle/rail.js';

// One shared geometry per deck size, facing +Z. Keep posts on both banks
// aligned, shortening just the final rail on an even-length crossing.
export function trestleGeometry({ width, length }) {
  const parts = [], shapes = new Map();
  for (const side of [1, -1]) {
    function add(model, z, run) {
      const key = model.id + (run ?? '');
      if (!shapes.has(key)) {
        const { grid, pivot } = model.build(run).parts.detail;
        shapes.set(key, toGeometry(THREE, grid, {
          origin: pivot, scale: VOXEL, ao: false, outline: false, eps: 0,
        }));
      }
      const part = shapes.get(key).clone();
      if (side < 0) part.rotateY(Math.PI);
      parts.push(part.translate(side * width / 2, 0, z - length / 2));
    }
    for (let z = 0.5; z < length; z++) add(sill, z);
    const end = length - 0.5;
    add(newel, 0.5);
    for (let a = 0.5; a < end; a += 2) {
      const b = Math.min(a + 2, end);
      add(rail, (a + b) / 2, b - a);
      add(b === end ? newel : upright, b);
    }
  }
  const merged = mergeGeometries(parts);
  for (const shape of shapes.values()) shape.dispose();
  for (const part of parts) part.dispose();
  return merged;
}
