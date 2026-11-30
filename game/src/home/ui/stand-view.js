// The armor stand outfit preview: the stand's mannequin (a rig character built with mannequin: true, in neutral wood) wearing
// the loadout, on the stand's base when its art exists, in its own small WebGL canvas. It sways slowly about the front (not with reduced motion),
// turns by dragging, and by turn(+-1) in 45 degree steps. OWNER: home-edit.
//   createStandView({ loadout, reduced }) -> { canvas, set(loadout), turn(steps), resize(w, h), start(), destroy() }
// Throws when WebGL or the character is not available; the dialog then shows the worn items as a list only.
import * as THREE from 'three';
import { createCharacter } from '../../voxel/character.js';
import { buildModel } from '../../voxel/model.js';
import { VOXEL } from '../../voxel/contract.js';
import { previewLoadout } from '../edit/stand.js';

const standModules = import.meta.glob('../art/stand.js', { eager: true });
const standArt = Object.values(standModules)[0]?.default ?? null;
const FOV = 28, TURN = Math.PI / 4;

export function createStandView({ loadout = {}, reduced = false } = {}) {
  const canvas = Object.assign(document.createElement('canvas'), { className: 'hm-stand-canvas' });
  canvas.setAttribute('aria-label', 'Preview of the armor stand with its outfit. Drag to turn it.');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setClearColor(0x000000, 0);
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(FOV, 0.8, 0.1, 30);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8298, 2.0));
  const key = new THREE.DirectionalLight(0xfff4e4, 2.6); key.position.set(-2.5, 4, 5); scene.add(key);
  const rim = new THREE.DirectionalLight(0x9cc8ff, 1.2); rim.position.set(3, 3, -4); scene.add(rim);

  const pivot = new THREE.Group(); scene.add(pivot);
  // a floor disc under the stand, so the figure does not float in the panel
  const disc = new THREE.Mesh(new THREE.CircleGeometry(0.8, 36), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.3, depthWrite: false }));
  disc.rotation.x = -Math.PI / 2; disc.position.y = 0.004; scene.add(disc);
  let base = null;
  if (standArt?.build) {
    try { base = buildModel(THREE, standArt.build({ THREE }), { scale: standArt.voxel ?? VOXEL }); pivot.add(base.root); } catch (err) { console.warn('home-edit: stand base failed', err); }
  }
  const char = createCharacter({ THREE, player: 'cleo', loadout: previewLoadout(loadout), reducedMotion: reduced, mannequin: true });
  const at = standArt?.figureAt ?? [0, 0, 0], vx = standArt?.voxel ?? VOXEL; // where the stand's art holds the figure (contract extension of the stand art)
  char.root.position.set(at[0] * vx, at[1] * vx, at[2] * vx);
  pivot.add(char.root);
  char.update(0);

  let yaw = 0.35, target = yaw, drag = null, raf = 0, last = 0, w = 320, h = 400, disposed = false, auto = !reduced;
  const fit = () => {
    const aspect = w / h, span = Math.max(3.1, 2.4 / aspect), dist = (span / 2) / Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    camera.aspect = aspect; camera.position.set(0, 0.95 + dist * 0.1, dist); camera.lookAt(0, 0.9, 0); camera.updateProjectionMatrix();
  };
  fit();
  const draw = () => { pivot.rotation.y = yaw; char.update(0); renderer.render(scene, camera); };
  const frame = (now) => {
    raf = 0;
    if (disposed) return;
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016); last = now;
    if (!drag) {
      if (Math.abs(target - yaw) > 0.002) yaw += (target - yaw) * Math.min(1, dt * 8);
      else if (auto) { yaw = 0.35 + Math.sin(now / 1800) * 0.75; target = yaw; } // a slow sway about the front
    }
    char.update(reduced ? 0 : dt);
    draw();
    raf = requestAnimationFrame(frame);
  };
  const onDown = (e) => { drag = { x: e.clientX, yaw }; canvas.setPointerCapture?.(e.pointerId); auto = false; };
  const onMove = (e) => { if (drag) { yaw = drag.yaw + (e.clientX - drag.x) * 0.012; target = yaw; draw(); } };
  const onUp = (e) => { drag = null; canvas.releasePointerCapture?.(e.pointerId); };
  canvas.addEventListener('pointerdown', onDown); canvas.addEventListener('pointermove', onMove); canvas.addEventListener('pointerup', onUp); canvas.addEventListener('pointercancel', onUp);

  return {
    canvas,
    set(next) { char.setLoadout(previewLoadout(next)); draw(); },
    turn(steps) { auto = false; target = Math.round(target / TURN) * TURN + steps * TURN; if (reduced) { yaw = target; draw(); } },
    resize(cw, ch) { w = Math.max(40, cw); h = Math.max(40, ch); renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1)); renderer.setSize(w, h, false); fit(); draw(); },
    start() { if (!raf && !disposed) { last = performance.now(); raf = requestAnimationFrame(frame); } draw(); },
    destroy() {
      disposed = true; if (raf) cancelAnimationFrame(raf);
      char.dispose?.(); base?.dispose?.(); renderer.dispose(); renderer.forceContextLoss?.(); canvas.remove();
    },
  };
}
