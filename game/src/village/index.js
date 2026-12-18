// The scene owns the canvas and the one animation loop. Routing, admission and
// the shared clock stay outside: onMove reports pose changes, never a heartbeat.
import * as THREE from 'three';
import { createVillageView } from './view.js';
import { createVillageArt } from './art/index.js';
import { createVillageActors } from './actors.js';
import { createVillageInput } from './input.js';
import { createVillageLife } from './life.js';
import { createTravelVisual } from './travel-visual.js';
import { mountHud } from './hud.js';
import '../hud/tools/buttons.css';
import './village.css';
import './activities.css';
import './journal.css';

export function openVillage({
  container, district, me, game, players = [], reducedMotion = false, spawn, fromHome, sky,
  store, plots, now, sunLongitude, onEnter, onEnterHall, onExit, onMove = () => {}, pixelRatio,
}) {
  const enterHall = onEnterHall ?? (venue => {
    if (typeof location !== 'undefined') location.hash = '#hall/' + venue.id;
  });
  // The board supplies names, the district supplies active Gates. Their
  // requests run in parallel, so either one can complete the directory.
  const names = new Map(players.map(p => [p.id, p.name]));
  const hud = mountHud(container, names, me, onExit, !!plots);
  const { root, canvas } = hud;
  const start = spawn && district.clear(spawn.x, spawn.z) ? spawn : district.spawn;
  let renderer, view, art, actors, life, input, observer, pose;
  let disposed = false, frame = 0, last;

  function resize() {
    const w = root.clientWidth || 1, h = root.clientHeight || 1;
    renderer.setPixelRatio(pixelRatio ?? Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    view.resize(w, h);
  }

  function draw(now) {
    if (disposed) return;
    const dt = THREE.MathUtils.clamp((now - (last ?? now)) / 1000, 0, 0.1);
    last = now;
    const next = input.update(dt);
    if (disposed) return; // arrival can hand the route to Home
    life.update(dt, next);
    const changed = next.x !== pose.x || next.z !== pose.z || next.yaw !== pose.yaw || next.mode !== pose.mode ||
      next.travel !== pose.travel || next.activity !== pose.activity;
    pose = next;
    if (changed) onMove({ ...pose }); // Sample the new position before drawing this frame.
    const crossing = input.crossing;
    const walker = crossing?.pose ?? pose;
    const look = view.update(dt, walker);
    art.setDoor(crossing?.id, crossing?.open);
    art.update(dt, walker, look);
    life.draw(dt, walker, look);
    actors.update(dt, walker);
    // A resident can walk up to an idle player.
    const hidden = !!crossing || life.busy || life.running;
    hud.prompt(hidden ? null : input.nearby(), hidden);
    renderer.render(view.scene, view.camera);
    frame = requestAnimationFrame(draw);
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    cancelAnimationFrame(frame);
    window.removeEventListener('resize', resize);
    observer?.disconnect();
    input?.dispose();
    life?.dispose();
    actors?.dispose();
    art?.dispose();
    view?.dispose();
    renderer?.dispose();
    renderer?.forceContextLoss();
    hud.dispose();
  }

  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    view = createVillageView({ canvas, district, spawn: start, reducedMotion, sky });
    resize();
    const { camera, scene } = view;
    art = createVillageArt({ district, reducedMotion, camera });
    view.addScenery(art.root);
    actors = createVillageActors({ scene, camera, district, me, game, names, reducedMotion, createTravelVisual });
    life = createVillageLife({
      hud, view, district, me, names, store, plots, now, sunLongitude, reducedMotion,
      onEnterHall: enterHall,
      ride() { if (input.ride()) hud.notify('On horseback · E to dismount'); },
      launchBoat(venue) { if (input.launchBoat(venue)) hud.notify('Under sail · E to swim'); },
      travelTo: point => input.travelTo(point),
      visitHome(owner) {
        const gate = district.homes.find(h => h.id === owner)?.gate;
        if (!gate || !input.travelTo(gate)) hud.notify('This Gate is unavailable.');
      },
    });
    input = createVillageInput({
      canvas, camera, district, spawn: start, fromHome, art: art.root, pickGround: view.pickGround,
      onEnter, onEnterHall: enterHall, onExit,
      life, notify: hud.notify,
    });
    for (const button of root.querySelectorAll('[data-page]')) button.addEventListener('click', () => {
      if (input.crossing) return;
      input.stop();
      life.open(button.dataset.page);
    });
    view.onTap(input.tap);
    pose = input.update(0);
    hud.enter.addEventListener('click', input.enter);
    window.addEventListener('resize', resize);
    if (typeof ResizeObserver === 'function') {
      observer = new ResizeObserver(resize);
      observer.observe(root);
    }
    canvas.focus({ preventScroll: true });
    return {
      ready: actors.ready.then(() => draw(performance.now())),
      state: () => ({ ...pose }),
      stats() {
        const { frame, calls, triangles } = renderer.info.render;
        return { ...actors.counts(), frame, calls, triangles };
      },
      setPeers(peers) {
        actors.setPeers(peers);
        life.setPeers(peers);
      },
      setPlayers(next) {
        if (next.length === names.size && next.every(p => names.get(p.id) === p.name)) return;
        names.clear();
        for (const { id, name } of next) names.set(id, name);
        hud.syncNames();
        actors.syncNames();
        life.syncHomes();
      },
      syncHomes() {
        life.syncHomes();
        if (art.syncHomes()) view.invalidateShadows();
        // If a previously bare lot appears under a walker, step out to that
        // Gate, not the square. Never move spectators elsewhere in town.
        if (!district.clear(pose.x, pose.z)) {
          const inside = district.homes.find(h => Math.hypot(h.center.x - pose.x, h.center.z - pose.z) < 8);
          if (inside) input.travelTo(inside.gate);
        }
      },
      setSky: view.setSky,
      setStatus: hud.setStatus,
      cancelExit: input.cancelExit,
      dispose,
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
