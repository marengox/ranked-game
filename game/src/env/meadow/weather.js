// Meadow weather effects. Everything animates on the GPU from one time uniform (no per-frame CPU work): instanced rain
// streaks / snow flakes in a box around the stage, ripples on the pond, a pixel-banded rainbow, a lightning bolt, and the soft
// mist puff the Swarm draws. Each effect owns a `set(amount, ...)`; amount 0 hides it.
import { rng } from './paint.js';

const PRECIP_VERT = `
attribute vec4 aSeed; attribute vec2 aExtra; // x, y, z in 0..1 and speed jitter; threshold, size jitter
uniform float uTime, uAmount, uStreak, uLen, uWid, uFall, uSway, uFlake;
uniform vec3 uBox, uCenter; uniform vec2 uWind;
varying float vA; varying float vV;
void main() {
  float spd = uFall * (0.8 + 0.4 * aSeed.w);
  float y = mod(aSeed.y * uBox.y - uTime * spd, uBox.y);
  float x = mod(aSeed.x * uBox.x + uWind.x * uTime * (0.6 + 0.4 * aSeed.w), uBox.x) - uBox.x * 0.5;
  float z = mod(aSeed.z * uBox.z + uWind.y * uTime, uBox.z) - uBox.z * 0.5;
  x += sin(uTime * 0.9 + aSeed.w * 40.0) * uSway; z += cos(uTime * 0.7 + aSeed.x * 30.0) * uSway;
  vec3 wp = uCenter + vec3(x, y, z);
  vec4 head = viewMatrix * vec4(wp, 1.0);
  vec4 mv = head;
  if (uStreak > 0.5) {
    vec3 vel = vec3(uWind.x * (0.6 + 0.4 * aSeed.w), -spd, uWind.y);
    vec4 tail = viewMatrix * vec4(wp - normalize(vel) * uLen * (0.7 + 0.6 * aExtra.y), 1.0);
    vec2 d = head.xy - tail.xy; float dl = length(d); d = dl > 1e-5 ? d / dl : vec2(0.0, 1.0);
    vec3 base = mix(tail.xyz, head.xyz, position.y + 0.5);
    mv = vec4(base, 1.0); mv.xy += vec2(-d.y, d.x) * position.x * uWid;
  } else {
    mv.xy += position.xy * uFlake * (0.7 + 0.8 * aExtra.y);
  }
  gl_Position = projectionMatrix * mv;
  vA = clamp((uAmount - aExtra.x) * 6.0, 0.0, 1.0) * smoothstep(0.0, 0.8, y) * smoothstep(0.0, 1.5, uBox.y - y);
  vV = position.y + 0.5;
}`;
const PRECIP_FRAG = `
uniform vec3 uColor; uniform float uAlpha, uStreak;
varying float vA; varying float vV;
void main() {
  float a = vA * uAlpha * (uStreak > 0.5 ? 0.2 + 0.8 * vV : 1.0);
  if (a < 0.01) discard;
  gl_FragColor = vec4(uColor, a);
  #include <colorspace_fragment>
}`;

// kind: 'rain' (thin slanted streaks) or 'snow' (square flakes that sway). box: [x, height, z] centred on `center`.
export function createPrecip(THREE, { kind, count, box, center }) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, -0.5, 0.5, 0, 0.5, 0.5, 0], 3)); g.setIndex([0, 1, 2, 2, 1, 3]);
  const r = rng(kind === 'rain' ? 311 : 523), seed = new Float32Array(count * 4), extra = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) { seed.set([r(), r(), r(), r()], i * 4); extra.set([(i + 0.5) / count, r()], i * 2); } // threshold by rank: intensity thins evenly
  g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 4)); g.setAttribute('aExtra', new THREE.InstancedBufferAttribute(extra, 2)); g.instanceCount = count;
  const rain = kind === 'rain';
  const u = {
    uTime: { value: 0 }, uAmount: { value: 0 }, uStreak: { value: rain ? 1 : 0 }, uLen: { value: 0.75 }, uWid: { value: 0.03 }, uFall: { value: rain ? 13 : 1.25 },
    uSway: { value: rain ? 0 : 0.35 }, uFlake: { value: 0.09 }, uBox: { value: new THREE.Vector3(...box) }, uCenter: { value: new THREE.Vector3(...center) },
    uWind: { value: new THREE.Vector2(rain ? 1.6 : 0.5, 0) }, uColor: { value: new THREE.Color(0xffffff) }, uAlpha: { value: rain ? 0.6 : 0.95 },
  };
  const mat = new THREE.ShaderMaterial({ vertexShader: PRECIP_VERT, fragmentShader: PRECIP_FRAG, uniforms: u, transparent: true, depthWrite: false, side: THREE.DoubleSide }); // streaks flip their winding with the screen direction
  const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; mesh.renderOrder = 6; mesh.visible = false;
  return {
    mesh, geometry: g, material: mat, u,
    // amount 0..1 (density), time, wind x (units/s along +x; rain also leans), colour (sRGB array), alpha scale
    set(amount, time, wind, color, alpha = 1) {
      u.uAmount.value = amount; u.uTime.value = time; mesh.visible = amount > 0.01;
      u.uWind.value.x = wind; u.uColor.value.setRGB(color[0], color[1], color[2], THREE.SRGBColorSpace);
      u.uAlpha.value = (rain ? 0.6 : 0.95) * alpha;
    },
  };
}

// Ripples: rings that grow and fade, scattered on an annulus (the pond around the islet). Static (one frozen frame) when time is fixed.
export function createRipples(THREE, { count, y, cx, cz, r0, r1 }) {
  const g = new THREE.PlaneGeometry(1, 1); g.rotateX(-Math.PI / 2);
  const geo = g;
  const r = rng(91), ph = new Float32Array(count * 2);
  const m = new THREE.InstancedMesh(geo, undefined, count), d = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    const a = r() * Math.PI * 2, rad = r0 + (r1 - r0) * Math.sqrt(r());
    d.position.set(cx + Math.cos(a) * rad, y, cz + Math.sin(a) * rad); d.scale.setScalar(0.75 + r() * 0.7); d.updateMatrix(); m.setMatrixAt(i, d.matrix);
    ph.set([r(), (i + 0.5) / count], i * 2);
  }
  geo.setAttribute('aPh', new THREE.InstancedBufferAttribute(ph, 2));
  const u = { uTime: { value: 0 }, uAmount: { value: 0 }, uColor: { value: new THREE.Color(0xdff4ff) } };
  m.material = new THREE.ShaderMaterial({
    uniforms: u, transparent: true, depthWrite: false,
    vertexShader: 'attribute vec2 aPh; varying vec2 vUv; varying vec2 vPh; void main(){ vUv = uv; vPh = aPh; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float uTime, uAmount; uniform vec3 uColor; varying vec2 vUv; varying vec2 vPh;
      void main(){
        vec2 q = (floor(vUv * 16.0) + 0.5) / 16.0 - 0.5; float rr = length(q) * 2.0;
        float ph = fract(uTime * 0.55 + vPh.x), ring = abs(rr - ph * 0.95);
        float a = step(ring, 0.085) * (1.0 - ph) * step(vPh.y, uAmount) * 0.85 + step(ring, 0.04) * step(vPh.x, 0.5) * 0.0;
        if (a < 0.04) discard;
        gl_FragColor = vec4(uColor, a);
        #include <colorspace_fragment>
      }`,
  });
  m.frustumCulled = false; m.renderOrder = 4; m.visible = false; m.instanceMatrix.needsUpdate = true;
  return { mesh: m, geometry: geo, material: m.material, set(amount, time) { u.uAmount.value = amount; u.uTime.value = time; m.visible = amount > 0.02; } };
}

// Rainbow: a half ring of pixel-banded stripes standing behind the stage (additive, soft at the feet).
export function createRainbow(THREE, { x, z, outer }) {
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { uAmount: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float uAmount; varying vec2 vUv;
      void main(){
        vec2 p = (floor(vUv * 96.0) + 0.5) / 96.0 * 2.0 - 1.0; float r = length(p);
        if (p.y < 0.0 || r > 1.0 || r < 0.74) discard;
        float k = (r - 0.74) / 0.26 * 6.0; int i = int(floor(k));
        vec3 c = i == 0 ? vec3(0.95, 0.25, 0.25) : i == 1 ? vec3(1.0, 0.6, 0.2) : i == 2 ? vec3(1.0, 0.92, 0.35) : i == 3 ? vec3(0.4, 0.85, 0.4) : i == 4 ? vec3(0.35, 0.65, 1.0) : vec3(0.6, 0.4, 0.9);
        float a = 0.6 * uAmount * smoothstep(0.0, 0.18, p.y + 0.02) * (0.55 + 0.45 * smoothstep(0.0, 0.5, 1.0 - abs(k - 3.0) / 3.0));
        gl_FragColor = vec4(c * a, a);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(outer * 2, outer * 2), mat);
  mesh.position.set(x, 0.1, z); // the ring's centre sits on the ground: only its upper half is drawn mesh.renderOrder = 2; mesh.visible = false; mesh.frustumCulled = false;
  return { mesh, geometry: mesh.geometry, material: mat, set(a) { mat.uniforms.uAmount.value = a; mesh.visible = a > 0.01; } };
}

// Lightning bolt: a jagged pixel line (one texture, mirrored at random), visible only while a flash runs.
export function createBolt(THREE) {
  const W = 28, H = 96, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'), r = rng(5);
  let x = 17, y = 0;
  const pts = [];
  while (y < H) { pts.push([x, y]); const run = 5 + Math.floor(r() * 9); const dx = Math.floor(r() * 7) - 3 - (x > 20 ? 2 : 0) + (x < 8 ? 2 : 0); for (let k = 0; k < run && y < H; k++, y++) { x = Math.max(3, Math.min(W - 4, x + (k === 0 ? dx : 0))); pts.push([x, y]); } }
  g.fillStyle = 'rgba(170,150,255,0.45)'; for (const [px, py] of pts) g.fillRect(px - 2, py, 5, 1);
  g.fillStyle = 'rgba(220,214,255,0.9)'; for (const [px, py] of pts) g.fillRect(px - 1, py, 3, 1);
  g.fillStyle = '#ffffff'; for (const [px, py] of pts) g.fillRect(px, py, 1, 1);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.magFilter = tex.minFilter = THREE.NearestFilter; tex.generateMipmaps = false;
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, opacity: 0 });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(W / 7, H / 7), mat); mesh.renderOrder = 3; mesh.visible = false; mesh.frustumCulled = false;
  return { mesh, geometry: mesh.geometry, material: mat, texture: tex, show(x, z, a, flip) { mesh.position.set(x, 8.2, z); mesh.scale.x = flip ? -1 : 1; mat.opacity = a; mesh.visible = a > 0.01; } };
}

// soft round puff for the mist (alpha only, banded a little so it reads as pixel art once it is big)
export function puffCanvas(size = 48) {
  const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d'), img = g.createImageData(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const d = Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2) / (size / 2), a = Math.max(0, 1 - d), q = Math.round(a * a * 7) / 7, i = (y * size + x) * 4;
    img.data.set([255, 255, 255, Math.round(q * 255)], i);
  }
  g.putImageData(img, 0, 0); return c;
}
