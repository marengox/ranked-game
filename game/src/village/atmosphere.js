// Outdoor lighting for one Village. The view owns the clock, the blended
// regional look and precipitation; nothing here needs a renderer or a DOM.
import * as THREE from 'three';
import { rng } from '../env/meadow/paint.js';

// Sky and scenery must agree along *the same ray*. A single fog colour
// against a gradient exposes the last ring of streamed terrain on every
// low orbit. The gradient is evaluated in linear light in both shaders.
const air = `
  uniform vec3 horizon, band, top, source, glow;
  uniform float disc;
  vec3 skyAlong(vec3 d) {
    float sunward = max(dot(d, source), 0.);
    float halo = sunward * sunward;
    float warmth = .49 + .51 * halo;
    vec3 color = mix(horizon, band, warmth * smoothstep(-.16, .10, d.y));
    color = mix(color, top, smoothstep(.015, .52, d.y));
    return mix(color, glow, disc * .34 * pow(halo, 8.));
  }
`;

// Apply once per shared outdoor material, before its first render. No
// postprocessing pass, depth copy or global Three shader modifications.
function aerialPerspective(root, uniforms) {
  function compile(shader) {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <fog_pars_vertex>', 'varying vec3 airRay;')
      .replace('#include <fog_vertex>', 'airRay = mvPosition.xyz * mat3(viewMatrix);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <fog_pars_fragment>', `
        varying vec3 airRay;
        uniform float fogNear, fogFar;
        ${air}`)
      .replace('#include <fog_fragment>', `
        float rangeToEye = length(airRay);
        if (rangeToEye > fogNear * .65) {
          // Humid lowlands hold a deeper veil than exposed summits.
          float elevation = cameraPosition.y + airRay.y * .68;
          float density = mix(2.15, .92, smoothstep(2., 17., elevation));
          float reach = (rangeToEye - fogNear * .65) / (fogFar - fogNear * .65);
          float veil = 1. - exp2(-density * reach * reach);
          veil = mix(veil, 1., smoothstep(.69, 1., reach));
          vec3 light = skyAlong(airRay / rangeToEye);
          // Built-in materials place fog after the output colour transform.
          gl_FragColor.rgb = mix(gl_FragColor.rgb, linearToOutputTexel(vec4(light, 1.)).rgb, veil);
        }`);
  }
  root.traverse(({ material }) => {
    if (material?.fog && !material.isShaderMaterial) material.onBeforeCompile = compile;
  });
}

// Project direction only: the sky follows every orbit, without a camera
// dependency. Draw at the far plane after opaque scenery for early depth rejection.
function sky(fog) {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: {
      horizon: { value: fog.color }, band: { value: new THREE.Color() }, top: { value: new THREE.Color() },
      source: { value: new THREE.Vector3() }, glow: { value: new THREE.Color() }, disc: { value: 0 },
    },
    vertexShader: `
      varying vec3 ray;
      void main() {
        ray = position;
        gl_Position = (projectionMatrix * vec4(mat3(viewMatrix) * ray, 1.)).xyww;
      }`,
    fragmentShader: `
      varying vec3 ray;
      ${air}
      void main() {
        vec3 d = normalize(ray);
        float disk = 1. - smoothstep(.021, .025, distance(d, source));
        gl_FragColor = vec4(mix(skyAlong(d), glow, disc * disk), 1.);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material);
  mesh.renderOrder = 100;
  mesh.frustumCulled = false;
  return mesh;
}

// Small, low curls anchored to real shorelines. No blanket over open sea.
function mist(district, time) {
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: {
      time, water: { value: new THREE.Color() },
      strength: { value: 0 }, far: { value: 0 },
    },
    vertexShader: `
      uniform float time, strength, far;
      varying vec2 q;
      varying float alpha;
      void main() {
        vec3 center = instanceMatrix[3].xyz;
        vec2 size = vec2(instanceMatrix[0].x, instanceMatrix[1].y);
        float drift = sin(center.x * 1.7 + center.z * 0.6 + time * 0.26);
        center.x += drift * 0.48;
        vec4 view = viewMatrix * vec4(center, 1.);
        view.xy += position.xy * size;
        q = position.xy * 2.;
        q.y += 0.21 * drift;
        float depth = -view.z;
        alpha = strength * smoothstep(3., 9., depth);
        alpha *= 1. - smoothstep(far * 0.72, far, depth);
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: `
      uniform vec3 water;
      varying vec2 q;
      varying float alpha;
      void main() {
        float f = max(0., 1. - dot(q, q));
        gl_FragColor = vec4(water, f * f * alpha);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(), material, 48);
  mesh.frustumCulled = false;
  const m = new THREE.Matrix4();
  // Visit the nearest banks first. World-aligned samples stay put as
  // the camera crosses a tile, even when moving along the other axis.
  const samples = [];
  for (let i = -44; i <= 44; i += 4) for (let j = -44; j <= 44; j += 4) {
    if (i * i + j * j <= 44 ** 2) samples.push({ i, j, d: i * i + j * j });
  }
  samples.sort((a, b) => a.d - b.d);
  let cx, cz;
  const wet = (x, z) => district.ground(x, z) === 'water';
  function follow(focus) {
    const x = Math.round(focus.x / 8) * 8, z = Math.round(focus.z / 8) * 8;
    if (cx === x && cz === z) return;
    cx = x; cz = z;
    mesh.count = 0;
    for (const { i, j } of samples) {
      const u = cx + i + 0.5, v = cz + j + 0.5;
      if (!wet(u, v) || (wet(u - 3, v) && wet(u + 3, v) && wet(u, v - 3) && wet(u, v + 3))) continue;
      m.makeScale(5 + Math.sin(u + v), 0.72, 1).setPosition(u, district.height(u, v) + 0.28, v);
      mesh.setMatrixAt(mesh.count++, m);
      if (mesh.count === mesh.instanceMatrix.count) break;
    }
    mesh.visible = mesh.count > 0;
    mesh.instanceMatrix.needsUpdate = true;
  }
  return { mesh, follow };
}

// World-anchored seeds wrap out of sight. Sunlit flecks by day; low, softly
// pulsing gold-green fireflies at dusk. No per-frame particle buffer uploads.
function motes(time) {
  const random = rng(212);
  const seeds = new Float32Array(84 * 3);
  for (let i = 0; i < seeds.length; i++) seeds[i] = random();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(seeds, 3));
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { time, focus: { value: new THREE.Vector3() }, dusk: { value: 0 }, amount: { value: 0 } },
    vertexShader: `
      uniform float time, dusk, amount;
      uniform vec3 focus;
      varying float a;
      void main() {
        float phase = position.x * 48. + time * (0.85 + position.z);
        vec2 offset = mod(position.xz * 32. - focus.xz, 32.) - 16.;
        vec2 xz = focus.xz + offset + 0.43 * vec2(sin(phase), cos(phase * 0.6));
        float h = 0.48 + position.y * mix(3.3, 1.1, dusk) + 0.24 * sin(phase * 0.78);
        vec4 view = viewMatrix * vec4(xz.x, focus.y + h, xz.y, 1.);
        float pulse = 0.5 + 0.5 * sin(phase * 1.4);
        a = amount * (1. - smoothstep(9., 15., length(offset))) * smoothstep(3., 8., -view.z);
        a *= mix(0.34 * pulse, 0.9 * pulse * pulse, dusk);
        gl_PointSize = clamp(mix(48., 126., dusk) / max(1., -view.z), 2., 14.);
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: `
      varying float a;
      void main() {
        vec2 p = gl_PointCoord * 2. - 1.;
        float r = dot(p, p);
        float light = 1. - smoothstep(0.02, 0.14, r) + 0.28 * (1. - smoothstep(0., 1., r));
        gl_FragColor = vec4(1., 0.86, 0.28, a * light);
        #include <colorspace_fragment>
      }`,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  return points;
}

export function createAtmosphere(scene, { reducedMotion = false, district } = {}) {
  const background = scene.background, previousFog = scene.fog;
  const fog = new THREE.Fog(0, 34, 92);
  scene.fog = fog;
  scene.background = fog.color;
  const hemi = new THREE.HemisphereLight(), sun = new THREE.DirectionalLight();
  sun.castShadow = true;
  const shadow = sun.shadow;
  shadow.mapSize.set(2048, 2048);
  shadow.normalBias = 0.025;
  shadow.bias = -0.0002;
  shadow.autoUpdate = false;
  Object.assign(shadow.camera, { left: -24, right: 24, top: 24, bottom: -24, far: 84 });
  shadow.camera.updateProjectionMatrix();

  const time = { value: 0 };
  const dome = sky(fog), haze = district && mist(district, time), flecks = !reducedMotion && motes(time);
  const effects = [dome, haze?.mesh, flecks].filter(Boolean);
  for (const mesh of effects) mesh.raycast = () => {};
  scene.add(hemi, sun, sun.target, ...effects);
  const tint = new THREE.Color();
  function update(dt, focus, look) {
    if (!reducedMotion) time.value += dt;
    const { night, twilight, cover } = look;
    const dusk = Math.max(night, twilight);
    // Window colours are not outdoor extinction colours. Keep the first
    // tree line clear, and let cool, distant ridges read against the sky.
    fog.color.setHex(0x93adbd).lerp(tint.setHex(0x575b76), twilight)
      .lerp(tint.setHex(0x1c2947), night).lerp(tint.setHex(look.top), 0.46 * cover);
    fog.near = 34 - 9 * cover - 17 * look.fog;
    fog.far = 92 - 14 * cover - 43 * look.fog - 12 * look.storm;

    // Cooler bounce than indoors. In cloud, shift energy from the key into
    // the skylight and broaden the penumbra without redrawing the depth map.
    hemi.color.setHex(0xbad7ff).lerp(tint.setHex(0xb1a4ed), twilight).lerp(tint.setHex(0x849be1), night);
    hemi.color.lerp(tint.setHex(look.hemi.sky), 0.4 * cover);
    hemi.groundColor.setHex(look.hemi.ground).lerp(tint.setHex(0x926788), 0.75 * twilight);
    hemi.intensity = look.hemi.intensity + 0.08 + 0.77 * night + cover * (1 - 0.65 * night);
    sun.color.setHex(look.sun.color).lerp(tint.setHex(0xffdc9e), 0.45 * (1 - dusk) * (1 - cover));
    sun.intensity = look.sun.intensity * 2.8 * (1 - 0.48 * cover);
    shadow.radius = 1.35 + 3 * cover;
    shadow.intensity = 1 - 0.7 * cover;

    // Only static scenery casts. Snap the shadow window, not the camera;
    // neither an orbit nor a cloud crossing the sun invalidates the map.
    const x = Math.round(focus.x / 4) * 4, y = Math.round(focus.y / 4) * 4, z = Math.round(focus.z / 4) * 4;
    const s = dome.material.uniforms;
    const [dx, dy, dz] = look.sun.at;
    const direction = s.source.value.set(dx * (1.55 - 0.55 * dusk), dy, dz).normalize();
    const sx = x + 42 * direction.x, sy = y + 42 * direction.y, sz = z + 42 * direction.z;
    if (sun.position.x !== sx || sun.position.y !== sy || sun.position.z !== sz) {
      sun.position.set(sx, sy, sz);
      sun.target.position.set(x, y, z);
      shadow.needsUpdate = true;
    }
    // Keep the disc on the key's azimuth but lower the moon and setting
    // sun into the narrow strip of sky visible above the roofs on orbit.
    direction.y *= 1 - 0.92 * dusk;
    direction.normalize();
    s.top.value.setHex(0x699dd0).lerp(tint.setHex(0x454f7b), twilight)
      .lerp(tint.setHex(0x0d1735), night).lerp(tint.setHex(look.top), cover);
    s.band.value.setHex(0xd2e4e8).lerp(tint.setHex(0xf1ab83), twilight)
      .lerp(tint.setHex(0x293659), night).lerp(tint.setHex(look.horizon), cover);
    s.glow.value.setHex(0xfff4d3).lerp(tint.setHex(0xffce94), twilight).lerp(tint.setHex(0xc7e7ff), night);
    s.disc.value = look.disc;

    if (haze) {
      haze.follow(focus);
      const u = haze.mesh.material.uniforms;
      u.water.value.setHex(0xcce9fb).lerp(tint.setHex(0xffceb2), twilight).lerp(tint.setHex(0x7c9ddf), night);
      u.strength.value = 0.035 + 0.07 * dusk + 0.2 * look.fog;
      u.far.value = fog.far;
    }
    if (flecks) {
      const u = flecks.material.uniforms;
      u.focus.value.copy(focus);
      u.dusk.value = dusk;
      u.amount.value = 1 - Math.max(cover, look.rain, look.snow, look.fog);
      flecks.visible = u.amount.value > 0.01;
    }
  }

  function dispose() {
    scene.remove(hemi, sun, sun.target, ...effects);
    scene.background = background;
    scene.fog = previousFog;
    sun.dispose();
    for (const mesh of effects) {
      mesh.dispose?.();
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  }
  return {
    update, dispose, shade: root => aerialPerspective(root, dome.material.uniforms),
    invalidateShadows() { shadow.needsUpdate = true; },
  };
}
