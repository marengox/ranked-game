import * as THREE from 'three';
import { VOXEL } from '../voxel/contract.js';
import { createRoutine } from '../world/villagers.js';
import { createWardrobe } from './villagers-art.js';
import { residentName, talk } from './villagers-dialogue.js';

const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const tile = n => Math.floor(n / 64);

// Index the workplaces, not the players. Plan walks only near the viewer.
// A route can stray 24 cells from its workplace before it has to turn back.
function neighbourhood(district) {
  const tiles = new Map();
  function add(venue) {
    if (venue.kind === 'fair') return;
    const key = tile(venue.x) + ',' + tile(venue.z);
    if (!tiles.has(key)) tiles.set(key, []);
    tiles.get(key).push({ venue, target: {
      id: `villager-${venue.id}`, name: residentName(venue), radius: 2.4,
    } });
  }
  district.venues?.forEach(add);
  const f = district.fountain;
  if (f) add({
    id: 'fountain', kind: 'fountain', name: 'Swallow Fountain', village: 0,
    x: f.x - 3.5, z: f.z + 2, front: { x: 0, z: 1 },
  });
  let cx, cz, local;
  return ({ x, z }) => {
    if (cx === tile(x) && cz === tile(z)) return local;
    cx = tile(x);
    cz = tile(z);
    local = [];
    for (let i = cx - 1; i <= cx + 1; i++) for (let j = cz - 1; j <= cz + 1; j++) {
      const block = tiles.get(i + ',' + j);
      if (block) local.push(...block);
    }
    return local;
  };
}

function animate(figure, pose, dt, time, light, reduced, viewer, ground) {
  const { root, left, right, sleeve, hand, head, shadow } = figure;
  const walk = pose.phase === 'walk', rest = pose.phase === 'rest';
  const gait = walk ? Math.sin(time * 8) : 0;
  const swing = gait * (reduced ? 0.22 : 0.44);
  figure.seat.visible = rest;
  figure.body.position.y = rest ? -6 * VOXEL : 0;
  left.rotation.x = rest ? -1.2 : swing;
  right.rotation.x = rest ? -1.2 : -swing;
  sleeve.rotation.x = -swing;
  hand.rotation.x = swing * 0.5 - (rest ? 0.28 : 0.46);
  const close = !walk && distance(viewer, pose) < 3;
  const yaw = close ? Math.atan2(viewer.x - pose.x, viewer.z - pose.z) : pose.yaw;
  const turn = yaw - root.rotation.y;
  root.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * (reduced ? 1 : 1 - Math.exp(-12 * dt));
  const y = THREE.MathUtils.damp(root.position.y, ground, 22, dt);
  root.position.set(pose.x, Math.abs(y - ground) < 0.001 ? ground : y, pose.z);
  shadow.position.y = ground + 0.015 - root.position.y;
  if (figure.lantern && !rest) hand.rotation.x -= 0.65 * light;
  if (reduced) return;
  const beat = Math.sin(time * 2.1);
  head.rotation.y = close ? 0 : Math.sin(time * 0.9) * (walk ? 0.07 : 0.25);
  head.rotation.x = rest && !close ? 0.25 + 0.05 * beat : beat * 0.04;
  if (!walk && !rest) {
    hand.rotation.x -= 0.1 * beat;
    // A short greeting, then back to the job.
    const greeting = (time % 9 + 9) % 9;
    if (close && greeting < 1.5) sleeve.rotation.z = 2.3 * Math.sin(greeting * Math.PI / 1.5);
    else sleeve.rotation.z = 0;
  } else sleeve.rotation.z = 0;
}

export function createVillagers({
  district, scene, reducedMotion = false, now = Date.now, sunLongitude = 0,
  openPanel, notify, visitVenue,
}) {
  const local = neighbourhood(district), wardrobe = createWardrobe();
  const root = new THREE.Group(), visible = new Map(), targets = [];
  scene.add(root);
  let viewer, close, disposed = false;

  function update(dt, pose, look) {
    if (disposed) return;
    viewer = pose;
    const ms = now();
    for (const person of local(pose)) {
      const { venue, target } = person;
      if (distance(venue, pose) > 63) continue;
      if (person.at === undefined) person.at = createRoutine(district, venue, sunLongitude);
      if (!person.at) continue;
      const state = person.at(ms);
      target.x = state.x;
      target.z = state.z;
      if (distance(state, pose) > 28) continue;
      person.pose = state;
      const ground = district.height(state.x, state.z);
      if (!visible.has(target.id)) {
        const figure = wardrobe.dress(venue.kind);
        figure.lantern = venue.kind === 'fountain';
        figure.root.name = target.name;
        figure.root.userData.interactionId = target.id;
        figure.root.position.y = ground;
        figure.root.rotation.y = state.yaw;
        root.add(figure.root);
        person.figure = figure;
        visible.set(target.id, person);
        targets.push(target);
      }
      target.y = ground;
      const time = ms / 1000 + venue.x + venue.z * 0.37;
      animate(person.figure, state, dt, time, look?.night ?? 0, reducedMotion, pose, ground);
    }
    for (const [id, person] of visible) {
      if (distance(person.target, pose) <= 28) continue;
      person.figure.root.removeFromParent();
      person.figure = null;
      visible.delete(id);
      targets.splice(targets.indexOf(person.target), 1);
    }
  }

  function nearby(pose) {
    let best = null, range = Infinity;
    for (const target of targets) {
      const d = distance(target, pose);
      if (d <= target.radius && d < range) {
        best = target;
        range = d;
      }
    }
    return best;
  }

  function use(target) {
    const person = visible.get(target?.id);
    if (!person || distance(viewer, person.target) > person.target.radius) return false;
    const { venue } = person;
    function atWork(state) {
      return visitVenue && venue.kind !== 'fountain' && state.phase === 'work' &&
        distance(viewer, venue) <= (venue.radius ?? 2.4);
    }
    function visit() {
      if (!close || disposed) return;
      close();
      if (atWork(person.at(now()))) visitVenue(venue);
      else notify?.(`Find the counter at ${venue.name}.`);
    }
    close?.();
    close = talk(person, district, openPanel, atWork(person.pose) ? visit : null, () => { close = null; });
    return true;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    close?.();
    root.removeFromParent();
    root.clear();
    wardrobe.dispose();
    visible.clear();
    targets.length = 0;
  }
  return { root, targets, update, nearby, use, dispose };
}
