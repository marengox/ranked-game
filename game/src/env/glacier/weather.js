// Glacier weather that is not the flake system (fx.js): sleet streaks for rain, ground-hugging blown snow for heavy
// snow and storms, and the storm's muffled sheet lightning. Streaks are instanced quads built in screen space (two pixels
// wide); everything is GPU-animated from an accumulated clock. Under reduced motion the clocks stand still, so sleet and
// blown snow hang as static streaks (a lighter set), and there is no lightning, only a steady pale glow in a storm.
import { rng } from './geometry.js';

const SLEET_N = 620, BLOW_N = 380;

function streaks(THREE, { count, center, box, dir, travel, len, ymin, order }) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
  const r = rng(count * 7 + 3), seeds = new Float32Array(count * 4); for (let i = 0; i < seeds.length; i++) seeds[i] = r();
  g.setAttribute('aS', new THREE.InstancedBufferAttribute(seeds, 4)); g.instanceCount = 0;
  const u = {
    uClock: { value: 0 }, uPx: { value: Math.min(2, globalThis.devicePixelRatio || 1) }, uRes: { value: new THREE.Vector2(1440, 900) }, uCenter: { value: new THREE.Vector3(...center) }, uBox: { value: new THREE.Vector3(...box) },
    uDir: { value: new THREE.Vector3(...dir).normalize() }, uL: { value: travel }, uLen: { value: len }, uA: { value: 0 }, uCol: { value: new THREE.Color(0xffffff) }, uYmin: { value: ymin },
  };
  const m = new THREE.ShaderMaterial({
    uniforms: u, transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide,
    vertexShader: `attribute vec4 aS; uniform float uClock; uniform float uPx; uniform vec2 uRes; uniform vec3 uCenter; uniform vec3 uBox; uniform vec3 uDir; uniform float uL; uniform float uLen; uniform float uYmin; uniform float uA; varying float vA;
      void main(){
        vec3 base = uCenter + (aS.xyz - 0.5) * 2.0 * uBox;
        float f = fract(aS.w + uClock * (0.85 + aS.x * 0.3) / uL);
        vec3 head = base + uDir * ((f - 0.5) * uL);
        vec3 tail = head - uDir * uLen * (0.7 + aS.z * 0.6);
        vec4 h = projectionMatrix * viewMatrix * vec4(head, 1.0), t = projectionMatrix * viewMatrix * vec4(tail, 1.0);
        if (h.w < 3.0 || t.w < 3.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vA = 0.0; return; }
        vec2 a = h.xy / h.w, b = t.xy / t.w; vec2 d = (a - b) * uRes * 0.5; vec2 dir = d / max(length(d), 0.001); vec2 perp = vec2(-dir.y, dir.x);
        vec2 p = mix(b, a, position.y) + perp * position.x * (uPx * 6.0) / uRes;
        float w = mix(t.w, h.w, position.y); float z = mix(t.z, h.z, position.y);
        gl_Position = vec4(p * w, z, w);
        vA = uA * (0.5 + aS.z * 0.5) * smoothstep(0.0, 0.08, f) * (1.0 - smoothstep(0.92, 1.0, f)) * smoothstep(uYmin, uYmin + 0.4, min(head.y, tail.y)) * smoothstep(0.0, 5.0, h.w - 3.0); }`,
    fragmentShader: 'uniform vec3 uCol; varying float vA; void main(){ if (vA < 0.02) discard; gl_FragColor = vec4(uCol, vA); }',
  });
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = order;
  return { mesh, geo: g, mat: m, u, count };
}

export function createWeather(THREE, { root, renderer, reducedMotion, low }) {
  const sleet = streaks(THREE, { count: SLEET_N, center: [0, 7.5, -1], box: [16, 0, 15], dir: [-0.28, -1, 0.02], travel: 15.6, len: 1.1, ymin: 0.05, order: 12 });
  const blow = streaks(THREE, { count: BLOW_N, center: [0, 2.2, -1], box: [16, 2.1, 15], dir: [0.97, -0.06, 0.2], travel: 36, len: 2.2, ymin: -9, order: 12 });
  root.add(sleet.mesh, blow.mesh);
  const col = new THREE.Color();
  let flash = 0, nextStrike = 2.5, strikeAt = -1, hold = 0, clock = 0, drift = 0;
  const pulses = [], sr = rng(8181);
  const fire = () => { pulses.length = 0; pulses.push([0, 1], [0.18, 0.5], [0.4, 0.8]); strikeAt = 0; };
  const api = {
    flash: () => flash,
    strike: (holdFor = 0) => { fire(); hold = holdFor; },
    update(dt, t, w, l, wind) {
      renderer?.getDrawingBufferSize?.(sleet.u.uRes.value); blow.u.uRes.value.copy(sleet.u.uRes.value);
      const rm = reducedMotion ? 0.6 : 1;
      if (!reducedMotion) { clock += dt; drift += dt; }
      // sleet: pale blue streaks, slanted by the wind
      const ra = Math.min(1, w.rain) * rm;
      sleet.geo.instanceCount = ra > 0.01 ? Math.max(1, Math.floor(SLEET_N * ra * (low ? 0.55 : 1))) : 0; sleet.mesh.visible = sleet.geo.instanceCount > 0;
      sleet.u.uA.value = Math.min(1, 0.55 + 0.45 * w.rain); sleet.u.uClock.value = clock * 13; sleet.u.uDir.value.set(-0.18 - 0.3 * wind, -1, 0.02).normalize();
      col.setRGB(0.66 + 0.1 * (l.snow[0] / 255), 0.82 + 0.06 * (l.snow[1] / 255), 1, THREE.SRGBColorSpace); sleet.u.uCol.value.copy(col);
      // blown snow: long pale streaks racing along the ground in heavy snow and storms
      const ba = Math.min(1, Math.max(0, (w.snow - 0.45) / 0.55) * 0.75 + w.storm) * rm;
      blow.geo.instanceCount = ba > 0.02 ? Math.max(1, Math.floor(BLOW_N * ba * (low ? 0.55 : 1))) : 0; blow.mesh.visible = blow.geo.instanceCount > 0;
      blow.u.uA.value = Math.min(1, 0.3 + 0.5 * ba) * 0.65; blow.u.uClock.value = drift * (7 + 7 * w.storm); blow.u.uLen.value = 1.8 + 1.6 * w.storm;
      col.setRGB(l.snow[0] / 255, l.snow[1] / 255, l.snow[2] / 255, THREE.SRGBColorSpace); blow.u.uCol.value.copy(col);
      // thundersnow: a soft sheet flash, never under reduced motion
      let f = 0;
      if (reducedMotion) f = 0.18 * w.storm;
      else if (w.storm > 0.3) {
        if (t >= nextStrike) { fire(); nextStrike = t + (4 + sr() * 7) / (0.5 + w.storm); }
        if (strikeAt >= 0) {
          strikeAt += dt; for (const p of pulses) p[0] += dt;
          for (const [pt, amp] of pulses) if (pt >= 0 && pt < 0.6) f = Math.max(f, amp * Math.exp(-pt * 6));
          if (strikeAt > 1) strikeAt = -1;
        }
      } else { strikeAt = -1; nextStrike = Math.max(nextStrike, t + 1.5); }
      if (hold > 0) { hold -= dt; f = 1; }
      flash = f * Math.min(1, w.storm * 1.2 + (hold > 0 ? 1 : 0));
    },
    dispose() { for (const s of [sleet, blow]) { s.geo.dispose(); s.mat.dispose(); } },
  };
  return api;
}
