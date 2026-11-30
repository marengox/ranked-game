// Cheap ambient effects: camera-facing sprite swarms (one draw call each, positions written on the CPU) and a sway hook.
const VERT = `
attribute vec3 aData; // frame, roll, alpha
varying vec2 vUv; varying vec3 vCol; varying vec2 vData;
void main() {
  vUv = uv;
  vec4 mv = modelViewMatrix * (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0));
  vec2 s = vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz));
  float cr = cos(aData.y), sr = sin(aData.y);
  vec2 q = position.xy * s;
  mv.xy += vec2(q.x * cr - q.y * sr, q.x * sr + q.y * cr);
  gl_Position = projectionMatrix * mv;
  #ifdef USE_INSTANCING_COLOR
  vCol = instanceColor;
  #else
  vCol = vec3(1.0);
  #endif
  vData = aData.xz;
}`;
const FRAG = `
uniform sampler2D map; uniform float uN, uFade; uniform vec3 uTint;
varying vec2 vUv; varying vec3 vCol; varying vec2 vData;
void main() {
  vec4 t = texture2D(map, vec2((floor(vData.x + 0.5) + vUv.x) / uN, vUv.y));
  if (t.a < 0.04) discard;
  gl_FragColor = vec4(t.rgb * vCol * uTint, t.a * vData.y * uFade);
  #include <colorspace_fragment>
}`;

export class Swarm {
  constructor(THREE, { count, frames = 1, additive = false }) {
    this.THREE = THREE; this.count = count;
    const geo = new THREE.PlaneGeometry(1, 1);
    this.data = new Float32Array(count * 3);
    geo.setAttribute('aData', new THREE.InstancedBufferAttribute(this.data, 3));
    this.material = new THREE.ShaderMaterial({
      uniforms: { map: { value: null }, uN: { value: frames }, uFade: { value: 1 }, uTint: { value: new THREE.Vector3(1, 1, 1) } }, vertexShader: VERT, fragmentShader: FRAG,
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.mesh = new THREE.InstancedMesh(geo, this.material, count);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 5;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < count; i++) this.mesh.setColorAt(i, new THREE.Color(1, 1, 1));
    this.m = this.mesh.instanceMatrix.array; this._c = new THREE.Color();
    for (let i = 0; i < count; i++) this.data[i * 3 + 2] = 1;
  }
  setTexture(tex) { this.material.uniforms.map.value = tex; }
  // whole-swarm opacity (0 hides it) and colour multiplier (r, g, b in 0..1)
  setFade(v) { this.material.uniforms.uFade.value = v; this.mesh.visible = v > 0.01; }
  setTint(r, g, b) { this.material.uniforms.uTint.value.set(r, g, b); }
  set(i, x, y, z, size, frame = 0, roll = 0, alpha = 1, aspect = 1) {
    const m = this.m, o = i * 16;
    m[o] = size; m[o + 1] = 0; m[o + 2] = 0; m[o + 3] = 0; m[o + 4] = 0; m[o + 5] = size * aspect; m[o + 6] = 0; m[o + 7] = 0;
    m[o + 8] = 0; m[o + 9] = 0; m[o + 10] = size; m[o + 11] = 0; m[o + 12] = x; m[o + 13] = y; m[o + 14] = z; m[o + 15] = 1;
    this.data[i * 3] = frame; this.data[i * 3 + 1] = roll; this.data[i * 3 + 2] = alpha;
  }
  color(i, hex) { this.mesh.setColorAt(i, this._c.set(hex)); this.mesh.instanceColor.needsUpdate = true; }
  flush() { this.mesh.instanceMatrix.needsUpdate = true; this.mesh.geometry.attributes.aData.needsUpdate = true; }
}

// MeshBasicMaterial hook: blades and flower heads lean in a slow wind, more toward the tip (uv.y), phase by world position.
export function swayHook(uniforms, amount = 0.07) {
  return (shader) => {
    shader.uniforms.uTime = uniforms.uTime; shader.uniforms.uWind = uniforms.uWind;
    shader.vertexShader = 'uniform float uTime, uWind;\n' + shader.vertexShader.replace('#include <begin_vertex>',
      `#include <begin_vertex>
      #ifdef USE_INSTANCING
      float ph = instanceMatrix[3].x * 1.3 + instanceMatrix[3].z * 0.9;
      transformed.x += (sin(uTime * 1.7 + ph) * ${amount.toFixed(3)} + uWind * (0.09 + 0.05 * sin(uTime * 3.1 + ph))) * uv.y;
      transformed.z += cos(uTime * 1.3 + ph * 1.2) * ${(amount * 0.6).toFixed(3)} * uv.y * (1.0 + uWind);
      #endif`);
  };
}
