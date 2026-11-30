// Ambient effects: falling snow (GPU-animated square flakes; the amount, fall speed and wind follow the weather) and
// glints (plus-shaped sparkles on crystals and snow; they come faster on ice in sleet and fog).
import { rng } from './geometry.js';

export function createSnow(THREE, { count = 1300, uT, uPx }) {
  const r = rng(11), pos = new Float32Array(count * 3), s = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    pos.set([(r() - 0.5) * 26, r() * 13, (r() - 0.5) * 24], i * 3);
    s.set([r(), r(), r(), 0.55 + r() * 0.45], i * 4);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aS', new THREE.BufferAttribute(s, 4));
  const uCol = { value: new THREE.Color(0xe4f2ff) }, uWind = { value: 1 }, uFall = { value: 0 }, uDrift = { value: 0 }, uA = { value: 1 }, uSize = { value: 1 };
  g.setDrawRange(0, count);
  const m = new THREE.ShaderMaterial({
    // uFall / uDrift are clocks the environment integrates (fall speed and wind change smoothly without the flakes jumping)
    uniforms: { uT, uPx, uCol, uWind, uFall, uDrift, uA, uSize }, transparent: true, depthWrite: false, fog: false,
    vertexShader: `attribute vec4 aS; uniform float uT; uniform float uPx; uniform float uWind; uniform float uFall; uniform float uDrift; uniform float uA; uniform float uSize; varying float vA;
      void main(){ vec3 p = position; p.y = mod(p.y - uFall * (0.8 + aS.x * 1.4), 13.0);
        p.x = mod(p.x + 13.0 + uDrift * 0.35 + sin(uT * 0.7 + aS.y * 6.283) * 0.5, 26.0) - 13.0;
        p.z = mod(p.z + 12.0 + cos(uT * 0.5 + aS.x * 6.283) * 0.4, 24.0) - 12.0;
        vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv;
        float big = aS.z > 0.84 ? 1.0 : 0.0;
        gl_PointSize = clamp(uPx * 17.0 * uSize * (1.5 + big * 1.5) / -mv.z, 2.0 * uPx, 10.0 * uPx * uSize);
        vA = uA * (0.35 + 0.65 * aS.w) * smoothstep(0.0, 1.0, p.y) * (1.0 - smoothstep(10.0, 13.0, p.y)) * smoothstep(2.0, 5.0, -mv.z); }`,
    fragmentShader: `uniform vec3 uCol; varying float vA; void main(){ if (vA < 0.02) discard; gl_FragColor = vec4(uCol, vA); }`,
  });
  const pts = new THREE.Points(g, m); pts.frustumCulled = false; pts.renderOrder = 10;
  return { object: pts, material: m, dispose() { g.dispose(); m.dispose(); } };
}

export function createGlints(THREE, { points, uT, uPx }) {
  const r = rng(23), n = points.length, pos = new Float32Array(n * 3), a = new Float32Array(n * 2);
  points.forEach((p, i) => { pos.set([p.x, p.y, p.z], i * 3); a.set([r(), p.big ? 1 : 0], i * 2); });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aG', new THREE.BufferAttribute(a, 2));
  const uCol = { value: new THREE.Color(0xd8fbff) }, uK = { value: 1 };
  const m = new THREE.ShaderMaterial({
    uniforms: { uT, uPx, uCol, uK }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    vertexShader: `attribute vec2 aG; uniform float uT; uniform float uPx; uniform float uK; varying float vA; varying float vB;
      void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv;
        float v = fract(uT * 0.4 + aG.x), lim = (aG.y > 0.5 ? 0.22 : 0.1) * uK; vA = v < lim ? 1.0 - v / lim * 0.5 : 0.0; vB = v < lim * 0.5 ? 1.0 : 0.0;
        gl_PointSize = clamp(uPx * 60.0 / -mv.z, 5.0 * uPx, 11.0 * uPx) * (aG.y > 0.5 ? 1.0 : 0.7); }`,
    fragmentShader: `uniform vec3 uCol; varying float vA; varying float vB;
      void main(){ if (vA < 0.01) discard; vec2 p = abs(gl_PointCoord - 0.5); float arm = min(p.x, p.y);
        bool core = p.x < 0.1 && p.y < 0.1; bool plus = arm < 0.1 && vB > 0.5 && max(p.x, p.y) < 0.5;
        if (!core && !plus) discard; gl_FragColor = vec4(uCol, vA); }`,
  });
  const pts = new THREE.Points(g, m); pts.frustumCulled = false; pts.renderOrder = 11;
  return { object: pts, material: m, dispose() { g.dispose(); m.dispose(); } };
}
