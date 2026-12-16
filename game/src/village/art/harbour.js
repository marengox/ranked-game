import * as THREE from 'three';
import { VOXEL } from '../../voxel/contract.js';
import { toGeometry } from '../../voxel/engine.js';
import pennant from './harbour/pennant.js';
import bitts from './harbour/bitts.js';
import fishbox from './harbour/fishbox.js';
import tilt from './harbour/tilt.js';

// Nitocris's Gullhaven. The pier and quay share a level deck at y=0.
export function createHarbour() {
  const root = new THREE.Group();
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });

  function place(model, x, z, yaw) {
    const { grid, pivot } = model.build().parts.detail;
    const geometry = toGeometry(THREE, grid, {
      origin: pivot, scale: VOXEL, ao: false, outline: false, eps: 0,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = model.id;
    mesh.position.set(x, 0, z);
    mesh.rotation.y = yaw;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.updateMatrix();
    mesh.matrixAutoUpdate = false;
    root.add(mesh);
  }

  // Face the tide scale and rope back toward shore, the stall out to sea.
  place(pennant, -16.5, 52.5, Math.PI);
  place(bitts, -10.5, 52.5, Math.PI);
  place(fishbox, -17.5, 37.5, 0);
  place(tilt, -9, 37.5, 0);

  function dispose() {
    root.removeFromParent();
    for (const mesh of root.children) mesh.geometry.dispose();
    root.clear();
    material.dispose();
  }
  return { root, dispose };
}
