// Home and Village share an orbit camera that follows a point. Drag to orbit (left button in play, right or middle in edit mode),
// the wheel zooms, Q / E turn it, all within limits. A tap (a press that did not move) is reported to the caller, so the same
// left button can both orbit and click-to-move. Village reserves E for entering and disables keyboard orbit.
//
//   const rig = createCameraRig({ THREE, camera, dom, reducedMotion, maxDistance })
//   rig.update(dt, followPoint | null)   // call every frame; follow: Vector3-like { x, y, z }
//   rig.onTap(fn)                        // fn({ clientX, clientY, button, shiftKey }) for a click without a drag
//   rig.set({ azimuth, polar, distance, target }, { animate })   rig.state() -> { azimuth, polar, distance, target }
//   rig.controls = { orbit: [0], zoom: true, follow: true, keys: true }   what the user may do (edit mode changes it)
//   rig.fit(box, aspect) -> distance that frames a world box;   rig.forward() -> the horizontal view direction { x, z }
//   rig.dispose()
// Azimuth 0 puts the camera on +z looking north; positive azimuth swings it toward +x. Polar is the angle from straight up.
export const LIMITS = { minDistance: 4.5, maxDistance: 22, minPolar: 0.3, maxPolar: 1.38 };
const TAP_PX = 5;

export function createCameraRig({ THREE, camera, dom, reducedMotion = false, maxDistance = LIMITS.maxDistance }) {
  const target = new THREE.Vector3(), goal = new THREE.Vector3();
  let azimuth = 0.7, polar = 0.95, distance = 12;
  let tAz = azimuth, tPolar = polar, tDist = distance;
  let anim = null;
  const controls = { orbit: [0, 1, 2], zoom: true, follow: true, keys: true };
  const taps = new Set(), keys = new Set();
  const win = dom.ownerDocument.defaultView;
  let drag = null;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const place = () => {
    camera.position.set(target.x + Math.sin(polar) * Math.sin(azimuth) * distance, target.y + Math.cos(polar) * distance, target.z + Math.sin(polar) * Math.cos(azimuth) * distance);
    camera.lookAt(target);
  };

  const onDown = (e) => {
    if (e.isPrimary === false || (!controls.orbit.includes(e.button) && e.button !== 0)) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, button: e.button, moved: false };
    try { dom.setPointerCapture(e.pointerId); } catch { /* synthetic events have no capture */ }
  };
  const onMove = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > TAP_PX) drag.moved = true;
    if (drag.moved && controls.orbit.includes(drag.button)) {
      tAz -= (e.clientX - drag.lx) * 0.006;
      tPolar = clamp(tPolar - (e.clientY - drag.ly) * 0.005, LIMITS.minPolar, LIMITS.maxPolar);
      anim = null;
      if (reducedMotion) { azimuth = tAz; polar = tPolar; }
    }
    drag.lx = e.clientX; drag.ly = e.clientY;
  };
  const onUp = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    if (e.type === 'pointerup') onMove(e);
    const d = drag; drag = null;
    try { dom.releasePointerCapture(e.pointerId); } catch { /* not captured */ }
    if (!d.moved && e.type === 'pointerup') taps.forEach((fn) => fn({ clientX: e.clientX, clientY: e.clientY, button: d.button, shiftKey: e.shiftKey }));
  };
  const onWheel = (e) => {
    if (!controls.zoom) return;
    e.preventDefault();
    tDist = clamp(tDist * Math.exp(e.deltaY * 0.0012), LIMITS.minDistance, maxDistance);
    anim = null;
    if (reducedMotion) distance = tDist;
  };
  const onKey = (e) => {
    if (e.defaultPrevented || e.repeat || e.target?.closest?.('input, textarea, select, [contenteditable]')) return;
    const k = e.key.toLowerCase();
    if (k === 'q' || k === 'e') { if (e.type === 'keydown') keys.add(k); else keys.delete(k); }
  };
  const onBlur = () => { drag = null; keys.clear(); };
  const noMenu = (e) => e.preventDefault();
  dom.addEventListener('pointerdown', onDown);
  dom.addEventListener('pointermove', onMove);
  dom.addEventListener('pointerup', onUp);
  dom.addEventListener('pointercancel', onUp);
  dom.addEventListener('wheel', onWheel, { passive: false });
  dom.addEventListener('contextmenu', noMenu);
  dom.addEventListener('lostpointercapture', onUp);
  win.addEventListener('keydown', onKey);
  win.addEventListener('keyup', onKey);
  win.addEventListener('blur', onBlur);

  const rig = {
    controls,
    onTap(fn) { taps.add(fn); return () => taps.delete(fn); },
    get dragging() { return Boolean(drag?.moved); },
    state: () => ({ azimuth: tAz, polar: tPolar, distance: tDist, target: target.clone() }),
    // Move to a view; with animate the camera glides there (unless reduced motion).
    set({ azimuth: a, polar: p, distance: d, target: t } = {}, { animate = false } = {}) {
      if (t) goal.set(t.x, t.y, t.z);
      if (a !== undefined) tAz = a; if (p !== undefined) tPolar = clamp(p, LIMITS.minPolar, LIMITS.maxPolar); if (d !== undefined) tDist = clamp(d, LIMITS.minDistance, maxDistance);
      if (!animate || reducedMotion) { azimuth = tAz; polar = tPolar; distance = tDist; if (t) target.copy(goal); place(); }
    },
    snap(point) { target.set(point.x, point.y, point.z); goal.copy(target); azimuth = tAz; polar = tPolar; distance = tDist; place(); },
    update(dt, follow) {
      const turn = (keys.has('e') ? 1 : 0) - (keys.has('q') ? 1 : 0);
      if (turn && controls.keys) { tAz += turn * dt * 1.6; anim = null; }
      if (follow && controls.follow) goal.set(follow.x, follow.y, follow.z);
      const k = reducedMotion ? 1 : 1 - Math.exp(-dt * 6), kc = reducedMotion ? 1 : 1 - Math.exp(-dt * 9);
      target.lerp(goal, k);
      azimuth += (tAz - azimuth) * kc; polar += (tPolar - polar) * kc; distance += (tDist - distance) * kc;
      place();
    },
    // Horizontal direction the camera looks along (for WASD relative to the view).
    forward() { const x = -Math.sin(azimuth), z = -Math.cos(azimuth); return { x, z }; },
    // The distance at which a box of this size (width, depth, height) fits the view.
    fit(w, d, h, aspect) {
      const r = Math.hypot(w, d) / 2 + 0.6, vfov = THREE.MathUtils.degToRad(camera.fov) / 2, hfov = Math.atan(Math.tan(vfov) * aspect);
      return clamp(Math.max(r / Math.sin(Math.min(vfov, hfov)) * 0.74, h * 2), LIMITS.minDistance, maxDistance);
    },
    dispose() {
      dom.removeEventListener('pointerdown', onDown); dom.removeEventListener('pointermove', onMove);
      dom.removeEventListener('pointerup', onUp); dom.removeEventListener('pointercancel', onUp);
      dom.removeEventListener('wheel', onWheel); dom.removeEventListener('contextmenu', noMenu);
      dom.removeEventListener('lostpointercapture', onUp);
      win.removeEventListener('keydown', onKey); win.removeEventListener('keyup', onKey);
      win.removeEventListener('blur', onBlur);
      taps.clear();
    },
  };
  place();
  return rig;
}
