// Pixel-texture helpers for the scene (glows, particle masks, the boss hearts): nearest-filtered textures. The heroes and bosses are voxel models.
import * as THREE from 'three';
import { toCanvas } from '../pixel/engine.js';
import { heart, heartEmpty } from '../assets/icons/index.js';

// Texture from rows of '#' (white), 'o' (ink) and '.' (clear), padded to a centred square.
export function maskTexture(rows) {
  const n = Math.max(rows.length, ...rows.map((r) => r.length));
  const c = Object.assign(document.createElement('canvas'), { width: n, height: n });
  const ctx = c.getContext('2d');
  const ox = Math.floor((n - Math.max(...rows.map((r) => r.length))) / 2), oy = Math.floor((n - rows.length) / 2);
  rows.forEach((row, y) => [...row].forEach((ch, x) => {
    if (ch === '.') return;
    ctx.fillStyle = ch === 'o' ? '#140c1c' : '#ffffff';
    ctx.fillRect(ox + x, oy + y, 1, 1);
  }));
  const t = new THREE.CanvasTexture(c);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// A stepped radial gradient (few bands, hard edges: keeps the pixel look) in white, tinted by the material.
let glowTex;
export function glowTexture() {
  if (glowTex) return glowTex;
  const n = 32, c = Object.assign(document.createElement('canvas'), { width: n, height: n }), ctx = c.getContext('2d');
  const img = ctx.createImageData(n, n);
  const bands = 8;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const d = Math.hypot(x + 0.5 - n / 2, y + 0.5 - n / 2) / (n / 2);
    const k = d >= 1 ? 0 : (1 - Math.floor(d * bands) / bands) * (1 - Math.floor(d * bands) / bands); // 8 hard steps, quadratic falloff
    img.data.set([255, 255, 255, Math.round(k * 255)], (y * n + x) * 4);
  }
  ctx.putImageData(img, 0, 0);
  glowTex = new THREE.CanvasTexture(c);
  glowTex.magFilter = THREE.NearestFilter;
  glowTex.minFilter = THREE.NearestFilter;
  glowTex.generateMipmaps = false;
  glowTex.colorSpace = THREE.SRGBColorSpace;
  return glowTex;
}

export function disposeTree(root) {
  root.traverse((o) => {
    o.geometry?.dispose();
    const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of mats) { m.map?.dispose?.(); m.dispose(); }
  });
}

// Heroes still to strike, as a row of pixel hearts (full = still to strike, empty = struck). Nearest filtered; pixel is the
// world size of one icon pixel. set(remaining, total, scheme) redraws on change.
export function createHearts(pixel = 0.045) {
  const full = toCanvas(heart()), empty = toCanvas(heartEmpty()), hw = full.width, hh = full.height, GAP = 1;
  const canvas = Object.assign(document.createElement('canvas'), { width: hw, height: hh });
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter; tex.minFilter = THREE.NearestFilter; tex.generateMipmaps = false; tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, fog: false }); // fog would wash the hearts out
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
  let key = '';
  return {
    mesh,
    set(remaining, total) {
      const n = Math.max(1, total | 0), k = remaining + '/' + n;
      if (k === key) return;
      key = k;
      canvas.width = n * hw + (n - 1) * GAP; canvas.height = hh; // resizing clears the canvas
      for (let i = 0; i < n; i++) ctx.drawImage(i < remaining ? full : empty, i * (hw + GAP), 0);
      mesh.scale.set(canvas.width * pixel, canvas.height * pixel, 1);
      tex.dispose(); tex.needsUpdate = true;
    },
    dispose() { tex.dispose(); mat.dispose(); mesh.geometry.dispose(); },
  };
}
