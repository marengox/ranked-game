// Actors own world placement and yaw. Add only local transforms after the
// character's normal clip update, so gear, blinking and labels still follow.
import * as THREE from 'three';
import { VOXEL } from '../voxel/contract.js';
import { toGeometry } from '../voxel/engine.js';
import { horse, skiff, wake } from './art/travel.js';

const templates = new Map();

// Lazy: neighbours on foot don't need a horse meshed for them. Instances
// share geometry and material, not motion or visibility.
function attach(root, build, name) {
  let template = templates.get(build);
  if (!template) {
    const material = new THREE.MeshLambertMaterial({ vertexColors: true });
    const parts = {};
    for (const [key, { grid, pivot, at }] of Object.entries(build().parts)) {
      const geometry = toGeometry(THREE, grid, {
        origin: pivot, scale: VOXEL, ao: false, outline: false, eps: 0,
      });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = key;
      mesh.position.fromArray(at).multiplyScalar(VOXEL);
      mesh.castShadow = mesh.receiveShadow = build !== wake;
      parts[key] = mesh;
    }
    template = { parts, material, users: 0 };
    templates.set(build, template);
  }
  template.users++;
  const node = new THREE.Group();
  node.name = name;
  root.add(node);
  const parts = {};
  for (const [key, mesh] of Object.entries(template.parts)) {
    parts[key] = mesh.clone();
    node.add(parts[key]);
  }
  if (build === wake) node.add(parts.foam.clone());
  function dispose() {
    node.removeFromParent();
    if (--template.users) return;
    templates.delete(build);
    for (const mesh of Object.values(template.parts)) mesh.geometry.dispose();
    template.material.dispose();
  }
  return { node, parts, dispose };
}

// A leg pivots 20 voxels above a seven-voxel hoof. While one diagonal
// pair bears the rider's weight, lift the other clear for the return swing.
function diagonal(front, rear, angle, lift, swing) {
  const reach = 20 * Math.cos(angle) + 3.5 * Math.abs(Math.sin(angle));
  front.rotation.x = rear.rotation.x = angle;
  front.position.y = rear.position.y = (reach + 4 * Math.max(0, swing)) * VOXEL - lift;
}

function trot({ node, parts }, rider, t, stride) {
  const step = stride * Math.sin(t * 14);
  const lift = Math.abs(step) * 0.048;
  node.position.y = lift;
  const swing = stride * Math.cos(t * 14);
  diagonal(parts.foreLeft, parts.hindRight, step * 0.59, lift, -swing);
  diagonal(parts.foreRight, parts.hindLeft, -step * 0.59, lift, swing);
  parts.muzzle.rotation.x = 0.035 * Math.sin(t * 2) - step * 0.085;
  parts.tail.rotation.z = 0.13 * Math.sin(3 * t) + 0.18 * step;
  parts.tail.rotation.x = 0.25 * stride;
  rider.root.position.y = 22 * VOXEL + lift;
  rider.legL.rotation.set(-0.36, 0, 0.82);
  rider.legR.rotation.set(-0.36, 0, -0.82);
  rider.torso.rotation.x = 0.09 * stride;
  rider.armL.rotation.set(-1.02 - step * 0.06, 0, -0.18);
  rider.armR.rotation.set(-1.02 - step * 0.06, 0, 0.18);
}

function row({ node, parts }, rider, t, stride) {
  const stroke = stride * Math.sin(5.5 * t);
  const catchPhase = stride * Math.cos(5.5 * t);
  const dip = 0.39 + catchPhase * 0.15;
  node.position.y = 0.024 * Math.sin(2.8 * t);
  node.rotation.z = 0.034 * Math.sin(2 * t);
  parts.oarLeft.rotation.set(0, stroke * 0.39, -dip);
  parts.oarRight.rotation.set(0, -stroke * 0.39, dip);
  rider.root.position.y = VOXEL + node.position.y;
  rider.legL.rotation.set(-1.17, 0, 0.1);
  rider.legR.rotation.set(-1.17, 0, -0.1);
  rider.torso.rotation.x = stroke * 0.18;
  rider.armL.rotation.set(-0.7 - stroke * 0.33 - catchPhase * 0.14, 0, 0);
  rider.armR.rotation.copy(rider.armL.rotation);
}

function swim(rider, t, stride, depth) {
  const stroke = Math.sin(t * 7) * stride, sweep = Math.cos(t * 7) * stride;
  rider.root.position.y = (-22 * VOXEL + Math.sin(3.4 * t) * 0.026) * depth;
  rider.torso.rotation.x = 0.12 + 0.33 * stride;
  rider.head.rotation.x = -rider.torso.rotation.x;
  rider.armL.rotation.set(-1.44 - stroke * 1.2, 0, 1 + sweep * 0.43);
  rider.armR.rotation.set(-1.44 + stroke * 1.2, 0, -1 + sweep * 0.43);
}

function ripple({ node }, boat, t, stride) {
  for (let i = 0; i < 2; i++) {
    const mesh = node.children[i];
    const k = (t * 2.1 + i / 2) % 1;
    mesh.scale.set((boat ? 1 : 0.56) * (1 + 0.48 * k), 1 - k, 1 - k);
    mesh.position.set(0, 0.012, (boat ? 0.12 : 0) - k * (0.64 + stride));
  }
}

// One per detailed actor; update after character.update, including on foot.
export function createTravelVisual({ root, character, reducedMotion }) {
  const rider = { root: character.root };
  for (const name of ['armL', 'armR', 'legL', 'legR', 'torso', 'head']) rider[name] = character.bone(name);
  let mount, boat, foam, t = 0, depth = 0, previous;
  function update(dt, { travel, mode }) {
    if (travel !== previous) {
      if (travel === 'mount') mount ??= attach(root, horse, 'horse');
      if (travel === 'boat') boat ??= attach(root, skiff, 'skiff');
      const wet = travel === 'boat' || travel === 'swim';
      if (wet) foam ??= attach(root, wake, 'wake');
      if (mount) mount.node.visible = travel === 'mount';
      if (boat) boat.node.visible = travel === 'boat';
      if (foam) foam.node.visible = wet;
      rider.root.position.y = 0;
      previous = travel;
    }
    // Enter and leave the water over a few frames. A freshly dressed peer
    // (dt=0) and reduced motion both start at the finished pose.
    if (travel === 'swim' || depth) {
      const step = reducedMotion || !dt ? 1 : dt * 16;
      if (travel === 'swim') depth = Math.min(1, depth + step);
      else {
        depth = travel ? 0 : Math.max(0, depth - step);
        rider.root.position.y = depth ? -22 * VOXEL * depth : 0;
      }
    }
    if (!travel) return;
    if (!reducedMotion) t += dt;
    const stride = mode === 'walk' && !reducedMotion ? 1 : 0;
    if (travel === 'mount') trot(mount, rider, t, stride);
    if (travel === 'boat') row(boat, rider, t, stride);
    if (travel === 'swim') swim(rider, t, stride, depth);
    if (foam?.node.visible) ripple(foam, travel === 'boat', t, stride);
  }

  function dispose() {
    mount?.dispose();
    boat?.dispose();
    foam?.dispose();
    mount = boat = foam = undefined;
    rider.root.position.y = 0;
  }
  return { update, dispose };
}
