// Village actors use cell coordinates directly: yaw 0 faces +Z.
// setPeers replaces the entire snapshot. Only update(dt in seconds, localPose) advances time.
import * as THREE from 'three';
import { createCrowd } from './crowd.js';
import { createCharacter } from '../voxel/character.js';

// Paint once per arrival or name change. A world-space sprite follows the avatar, tests depth against
// buildings and needs neither per-frame text layout nor a DOM overlay.
function nameplate(name, height) {
  const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d');
  const font = 'bold 34px system-ui, sans-serif';
  ctx.font = font;
  let label = name;
  const text = Array.from(name).slice(0, 20);
  while (text.length && ctx.measureText(label).width > 280) {
    text.pop();
    label = text.join('') + '…';
  }
  canvas.width = Math.ceil(ctx.measureText(label).width) + 38;
  canvas.height = 56;
  ctx.font = font;
  ctx.fillStyle = 'rgba(26, 43, 43, 0.88)';
  ctx.beginPath();
  ctx.roundRect(0, 0, canvas.width, canvas.height, 16);
  ctx.fill();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fff2cf';
  ctx.fillText(label, canvas.width / 2, canvas.height / 2);

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthWrite: false, toneMapped: false }));
  sprite.scale.set(canvas.width / 144, canvas.height / 144, 1);
  sprite.center.set(0.5, 0);
  sprite.position.y = height + 0.28;
  return sprite;
}

// Keep detailed neighbours sticky. A full wardrobe involves meshing every
// bone, so do not rebuild rigs on every packet, camera turn or rank tie.
const NEIGHBOURS = 5;

export function createVillageActors({ scene, me, game, names, reducedMotion, district, camera, createTravelVisual }) {
  const shadowGeo = new THREE.CircleGeometry(0.31, 20);
  const shadowMat = new THREE.MeshBasicMaterial({ color: 0x211824, transparent: true, opacity: 0.24, depthWrite: false });
  const peers = new Map();
  let disposed = false, crowd, generation = 0, untilReview = 0;
  let worker, fitting, ready;
  const local = me ? actorFor(me) : null;
  if (local) dress(local);

  function actorFor(id, pose) {
    const position = new THREE.Vector3(pose?.x, 0, pose?.z);
    const actor = {
      id, position, yaw: pose?.yaw ?? 0, target: pose && { ...pose }, remaining: 0,
      surface: undefined, phase: 0, stride: 0, rig: null, generation,
    };
    if (pose) ground(actor, pose, 0, true);
    return actor;
  }

  function outfitFor(id) {
    return { player: id, appearance: game?.appearances?.[id], loadout: game?.loadouts?.[id] };
  }

  // One job in flight, never a queue of players we already walked past. The
  // batch keeps drawing the current pose until the next selection accepts it.
  function requestOutfit(actor) {
    if (worker === null || typeof Worker === 'undefined') return false;
    if (fitting) return true;
    try {
      if (!worker) {
        worker = new Worker(new URL('../voxel/rig/outfit-worker.js', import.meta.url), { type: 'module' });
        worker.onmessage = ({ data }) => {
          if (disposed) return;
          if (peers.get(fitting.id) === fitting) ready = { actor: fitting, outfit: data };
          fitting = null;
          untilReview = 0;
        };
        worker.onerror = worker.onmessageerror = useInline;
      }
      fitting = actor;
      worker.postMessage(outfitFor(actor.id));
      return true;
    } catch (error) {
      useInline(error);
      return false;
    }
  }

  function useInline(error) {
    console.warn('Village: preparing outfits locally because the worker failed', error);
    worker?.terminate();
    worker = fitting = null;
    untilReview = 0;
  }

  function dress(actor, outfit) {
    const { id, target } = actor;
    const character = createCharacter({ THREE, ...outfitFor(id), reducedMotion, outfit });
    const root = new THREE.Group(), shadow = new THREE.Mesh(shadowGeo, shadowMat);
    shadow.rotation.x = -Math.PI / 2;
    shadow.renderOrder = 1;
    root.userData.playerId = id;
    root.add(character.root, shadow);
    actor.rig = { root, character, shadow, speed: 0 };
    if (target) syncName(actor);
    scene.add(root);
    if (target) animate(actor, target, 0, 0);
  }

  function releaseMarker(marker) {
    if (!marker) return;
    marker.removeFromParent();
    marker.material.map.dispose();
    marker.material.dispose(); // Three owns the shared Sprite geometry.
  }

  function syncName({ id, rig }) {
    if (!rig) return;
    const name = names.get(id) || 'Player';
    if (rig.name === name) return;
    releaseMarker(rig.marker);
    rig.name = name;
    rig.marker = nameplate(name, rig.character.bounds().height);
    rig.labelY = rig.marker.position.y;
    rig.root.add(rig.marker);
  }

  function release(actor) {
    if (!actor.rig) return;
    const { root, character, marker, travel } = actor.rig;
    root.removeFromParent();
    travel?.dispose();
    character.dispose();
    releaseMarker(marker);
    actor.rig = null;
  }

  function animate(actor, pose, dt, speed) {
    const rig = actor.rig, { root, character, shadow, marker } = rig;
    root.position.copy(actor.position);
    root.rotation.y = actor.yaw;
    if (pose.travel) speed = 0;
    shadow.visible = pose.travel !== 'boat' && pose.travel !== 'swim';
    shadow.position.y = actor.surface + 0.015 - actor.position.y;
    if (Math.abs(rig.speed - speed) > 0.01 || !!rig.speed !== !!speed) {
      character.play(speed ? 'walk' : 'idle', { speed });
      rig.speed = speed;
    }
    character.update(dt);
    if (pose.travel && !rig.travel) rig.travel = createTravelVisual?.({ root, character, reducedMotion });
    rig.travel?.update(dt, pose);
    if (marker) marker.position.y = rig.labelY + character.root.position.y;
  }

  // Sample where the person is drawn, not at their next presence packet.
  // Only the feet ease between treads; contact shadows stay on the surface.
  function ground(actor, pose, dt, moved) {
    const p = actor.position, first = actor.surface === undefined;
    if (moved || first) {
      const site = district?.site?.(p.x, p.z);
      actor.surface = site?.y ?? district?.height(p.x, p.z) ?? 0;
      actor.water = (site?.surface ?? district?.ground(p.x, p.z)) === 'water';
    }
    const feet = actor.surface - (actor.water && !pose.travel ? 0.2 : 0);
    if (first || (actor.water && pose.travel) || Math.abs(feet - p.y) < 0.001) p.y = feet;
    else {
      const step = THREE.MathUtils.damp(p.y, feet, 22, dt) - p.y;
      p.y += THREE.MathUtils.clamp(step, -6 * dt, 6 * dt);
    }
  }

  function advance(actor, pose, dt) {
    const { position: p, remaining } = actor;
    const dx = pose.x - p.x, dz = pose.z - p.z;
    const fraction = remaining > dt ? dt / remaining : 1;
    const y = p.y, yaw = actor.yaw, stride = actor.stride;
    if (fraction === 1) {
      p.x = pose.x;
      p.z = pose.z;
      actor.yaw = pose.yaw;
    } else {
      p.x += dx * fraction;
      p.z += dz * fraction;
      const turn = pose.yaw - actor.yaw;
      actor.yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * fraction;
    }
    ground(actor, pose, dt, dx || dz);
    actor.remaining = Math.max(0, remaining - dt);
    const distance = pose.mode === 'walk' && dt > 0 ? Math.sqrt(dx * dx + dz * dz) * fraction : 0;
    if (actor.rig) {
      animate(actor, pose, dt, distance ? distance / dt : 0);
      return false;
    }
    actor.phase += distance * 5;
    actor.stride = distance ? Math.sin(actor.phase) : 0;
    return dx || dz || y !== p.y || yaw !== actor.yaw || stride !== actor.stride;
  }

  function pack() {
    let size = 0;
    for (const actor of peers.values()) if (!actor.rig) size++;
    if (crowd && (!size || size > crowd.capacity)) {
      crowd.dispose();
      crowd = null;
    }
    if (!size) return;
    crowd ??= createCrowd({ scene, game, reducedMotion, shadowMat, capacity: Math.max(32, THREE.MathUtils.ceilPowerOfTwo(size)) });
    crowd.sync(peers);
  }

  function chooseDetails(rosterChanged) {
    let changed = rosterChanged;
    const small = peers.size <= NEIGHBOURS;
    const focus = local?.surface !== undefined ? local.position : camera?.position;
    const candidates = [];
    for (const actor of peers.values()) {
      const p = actor.position;
      const distance = focus ? Math.sqrt((p.x - focus.x) ** 2 + (p.z - focus.z) ** 2) : 0;
      // Bias towards the eye at the same walking distance, but don't
      // demote everyone at a gathering just because the camera zooms out.
      const eye = camera ? Math.min(20, p.distanceTo(camera.position)) : 0;
      actor.priority = distance + 0.1 * eye - (actor.rig ? 3 : 0);
      if (small || actor.priority <= 20) candidates.push(actor);
    }
    if (!small) candidates.sort((a, b) => a.priority - b.priority);
    const chosen = new Set(candidates.slice(0, NEIGHBOURS));
    for (const actor of peers.values()) {
      if (actor.rig && !chosen.has(actor)) {
        release(actor);
        changed = true;
      }
    }
    // Compare the actor, not just the ID: a reconnect is a new arrival.
    if (ready) {
      if (chosen.has(ready.actor)) {
        dress(ready.actor, ready.outfit);
        changed = true;
      }
      ready = null;
    }
    // Without module workers keep the old synchronous budget. Otherwise
    // every promotion, including a new snapshot, is prepared off-thread.
    let budget = !crowd || small ? NEIGHBOURS : 1;
    untilReview = 0.4;
    for (const actor of chosen) if (!actor.rig) {
      if (requestOutfit(actor)) break;
      if (!budget) {
        untilReview = 0.08;
        break;
      }
      dress(actor);
      budget--;
      changed = true;
    }
    if (changed) pack();
    return changed;
  }

  function setPeers(snapshot) {
    if (disposed) return;
    generation++;
    let changed = false, travelChanged = false;
    for (const pose of snapshot) {
      const id = pose.id;
      if (!id || id === me) continue;
      const actor = peers.get(id);
      if (!actor) {
        peers.set(id, actorFor(id, pose));
        changed = true;
        continue;
      }
      actor.generation = generation;
      const target = actor.target;
      // Fill one movement sample; never extrapolate through a missing packet.
      if (target.x !== pose.x || target.z !== pose.z || target.yaw !== pose.yaw) actor.remaining = 0.15;
      if (!actor.rig && target.travel !== pose.travel) travelChanged = true;
      target.x = pose.x;
      target.z = pose.z;
      target.yaw = pose.yaw;
      target.mode = pose.mode;
      target.travel = pose.travel;
      target.activity = pose.activity;
    }
    for (const [id, actor] of peers) if (actor.generation !== generation) {
      release(actor);
      peers.delete(id);
      changed = true;
    }
    if (changed) chooseDetails(true);
    else if (travelChanged) crowd.sync(peers);
  }

  return {
    ready: Promise.resolve(),
    setPeers,
    syncNames() { peers.forEach(syncName); },
    counts() {
      const self = local?.rig ? 1 : 0, instanced = crowd?.count ?? 0;
      const total = peers.size + self;
      return { total, local: self, peers: peers.size, detailed: total - instanced, instanced };
    },
    update(dt, pose) {
      if (disposed) return;
      if (local) advance(local, pose, dt);
      let moving = false;
      for (const actor of peers.values()) if (advance(actor, actor.target, dt)) moving = true;
      untilReview -= dt;
      if (crowd && untilReview <= 0 && chooseDetails(false)) return;
      if (moving) crowd?.update();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      worker?.terminate();
      worker = fitting = ready = null;
      if (local) release(local);
      peers.forEach(release);
      peers.clear();
      crowd?.dispose();
      crowd = null;
      shadowGeo.dispose();
      shadowMat.dispose();
    },
  };
}
