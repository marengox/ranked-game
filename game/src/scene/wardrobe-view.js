// The wardrobe's live 3D character: one voxel character on a pedestal in its own small WebGL canvas, an idle animation, the
// aura of the worn aura item, and a rotation that glides: the direction pips and arrow keys set a target angle (45 degree
// steps, S = front, SE, E, ...), dragging on the canvas turns it freely at the wardrobe's pace.
//   createCharacterView({ player, appearance, loadout, dir, reduced }) -> { canvas, set({ appearance, loadout, dir }), resize(cssW, cssH), draw(),
//     start(), destroy(), get dir (the named direction nearest to where it faces), get yaw }
// Throws when WebGL or the character is not available (src/hud/equipment/preview.js then shows an inert box).
import * as THREE from 'three';
import { createCharacter } from '../voxel/character.js';
import { itemArt } from '../assets/items/index.js';
import { createAura } from './effects.js';
import { appearanceKey } from '../game/appearance.js';
import { loadoutKey, yawOfDirection, directionOfYaw, approachAngle, dragYaw, wrapAngle } from './logic.js';

const TURN_SPEED = 7; // radians per second towards the target angle
const FOV = 28, MIN_W = 2.1, MIN_H = 2.1, CENTRE_Y = 0.86; // the view always covers at least MIN_W x MIN_H world units around the character (hats and the aura fit)

export function createCharacterView({ player, appearance, loadout = {}, dir = 'S', reduced = false } = {}) {
  const canvas = Object.assign(document.createElement('canvas'), { className: 'wd-canvas' });
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setClearColor(0x000000, 0);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 0.8, 0.1, 30);
  const fitCamera = (aspect) => {
    const span = Math.max(MIN_H, MIN_W / aspect), dist = (span / 2) / Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    camera.aspect = aspect; camera.position.set(0, CENTRE_Y + dist * 0.1, dist); camera.lookAt(0, CENTRE_Y, 0); camera.updateProjectionMatrix();
  };
  fitCamera(0.8);

  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8298, 2.0));
  const key = new THREE.DirectionalLight(0xfff4e4, 2.6); key.position.set(-2.5, 4, 5); scene.add(key);
  const rim = new THREE.DirectionalLight(0x9cc8ff, 1.2); rim.position.set(3, 3, -4); scene.add(rim);

  // pedestal: a dark disc with an accent rim (the HUD's --accent), and a soft blob shadow under the feet
  const stand = new THREE.Group(), faceMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.32, depthWrite: false });
  const disc = new THREE.Mesh(new THREE.CircleGeometry(0.95, 40), faceMat); disc.rotation.x = -Math.PI / 2; disc.position.y = 0.005;
  const rimMat = new THREE.MeshBasicMaterial({ color: 0x59f2a6, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide });
  const rimMesh = new THREE.Mesh(new THREE.RingGeometry(0.88, 0.98, 48), rimMat); rimMesh.rotation.x = -Math.PI / 2; rimMesh.position.y = 0.012;
  const blob = new THREE.Mesh(new THREE.CircleGeometry(0.42, 24), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.3, depthWrite: false })); blob.rotation.x = -Math.PI / 2; blob.position.y = 0.02;
  stand.add(disc, rimMesh, blob);
  scene.add(stand);

  const char = createCharacter({ THREE, player, ...(appearance ? { appearance } : null), loadout });
  let aKey = appearance ? appearanceKey(appearance) : null; // setAppearance(a) only when the look changes (rig adds it; absent: skipped)
  scene.add(char.root);
  let sKey = loadoutKey(loadout), aura = null, auraKey = null, auraSpec = null;
  const facing = new THREE.Group(); // keeps the aura's camera-facing glow square to the camera
  scene.add(facing);

  let yaw = yawOfDirection(dir), target = yaw, lastDir = dir, dragging = null;
  let drawnYaw = NaN, dirty = true;
  let time = 0, running = false, raf = 0, last = 0, disposed = false, accent = '';
  char.update(0);

  function setAura(next) {
    const spec = itemArt(next?.aura)?.aura ?? null, k = spec ? JSON.stringify(spec) : null;
    if (k === auraKey) return;
    auraKey = k;
    if (aura) { scene.remove(aura.group); aura.dispose(); aura = null; }
    if (!spec) return;
    aura = createAura(spec, { reduced, scheme: document.documentElement.dataset.theme === 'light' ? 'light' : 'dark', height: Math.max(1.9, char.bounds().height * 1.2) });
    scene.add(aura.group);
  }
  setAura(loadout);

  function palette() {
    const a = getComputedStyle(canvas).getPropertyValue('--accent').trim();
    if (a && a !== accent) { accent = a; rimMat.color.set(a); }
  }

  function draw() {
    if (disposed) return;
    palette();
    char.root.rotation.y = yaw;
    camera.updateMatrixWorld();
    if (aura) { aura.update(0, time); aura.glow?.group.quaternion.copy(camera.quaternion); }
    renderer.render(scene, camera);
  }

  function tick(now) {
    raf = 0;
    if (!running || disposed) return;
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    time += dt;
    if (!dragging) yaw = approachAngle(yaw, target, TURN_SPEED * dt);
    if (reduced && yaw === drawnYaw && !dirty) { raf = requestAnimationFrame(tick); return; } // reduced motion: still, redraw only when it turns
    if (!reduced) char.update(dt);
    if (aura) { aura.update(reduced ? 0 : dt, time); aura.glow?.group.quaternion.copy(camera.quaternion); }
    char.root.rotation.y = yaw; palette();
    renderer.render(scene, camera);
    drawnYaw = yaw; dirty = false;
    raf = requestAnimationFrame(tick);
  }

  // dragging: one octant per 38 px, from wherever it faces now
  const onDown = (ev) => {
    if (ev.button > 0) return;
    dragging = { x: ev.clientX, from: yaw };
    addEventListener('pointermove', onMove); addEventListener('pointerup', onUp); addEventListener('pointercancel', onUp);
  };
  const onMove = (ev) => { if (!dragging) return; yaw = dragYaw(dragging.from, ev.clientX - dragging.x); target = yaw; if (!running) draw(); };
  const onUp = () => {
    dragging = null;
    removeEventListener('pointermove', onMove); removeEventListener('pointerup', onUp); removeEventListener('pointercancel', onUp);
  };
  canvas.addEventListener('pointerdown', onDown);

  return {
    canvas,
    get yaw() { return yaw; },
    get dir() { return directionOfYaw(yaw); },
    set(next = {}) {
      if (next.appearance && typeof char.setAppearance === 'function') {
        const k = appearanceKey(next.appearance);
        if (k !== aKey) { aKey = k; char.setAppearance(next.appearance); }
      }
      if (next.loadout) {
        const k = loadoutKey(next.loadout);
        if (k !== sKey) {
          sKey = k;
          char.setLoadout(next.loadout);
        }
        setAura(next.loadout);
      }
      if (next.dir && next.dir !== lastDir) { // a new direction from the pips or the arrow keys: glide there (not while dragging)
        lastDir = next.dir;
        if (!dragging) { target = yawOfDirection(next.dir); if (reduced) yaw = wrapAngle(target); }
      }
      dirty = true; if (!running) draw();
    },
    // CSS pixel size of the canvas (the renderer works in device pixels, at most 2 per CSS pixel)
    resize(w, h) {
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(w, h, false);
      fitCamera(w / h);
      dirty = true; if (!running) draw();
    },
    draw,
    start() {
      if (running || disposed) return;
      running = true; last = performance.now();
      raf = requestAnimationFrame(tick);
    },
    destroy() {
      if (disposed) return;
      disposed = true; running = false;
      if (raf) cancelAnimationFrame(raf);
      canvas.removeEventListener('pointerdown', onDown); onUp();
      aura?.dispose();
      char.dispose();
      scene.traverse((o) => { o.geometry?.dispose(); for (const m of Array.isArray(o.material) ? o.material : o.material ? [o.material] : []) m.dispose?.(); });
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
