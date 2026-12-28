// Transparent pixel art only. The snow, ice and stone are voxel colours.
import { blank, toCanvas } from '../../pixel/engine.js';
import { rng } from './geometry.js';

const put = (b, x, y, c) => { x = Math.floor(x); y = Math.floor(y); b.col[(((y % b.h) + b.h) % b.h) * b.w + (((x % b.w) + b.w) % b.w)] = c; };
const ell = (b, cx, cy, rx, ry, c) => { for (let y = Math.floor(cy - ry); y <= cy + ry; y++) for (let x = Math.floor(cx - rx); x <= cx + rx; x++) if (((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2 <= 1) put(b, x, y, c); };
const A = (r, g, b, a) => '#' + [r, g, b, Math.round(a * 255)].map((v) => v.toString(16).padStart(2, '0')).join('');
// moon (night) / sun (day): halo rings and a hand-drawn disc
function disc(b, cx, cy, rad, c) { ell(b, cx, cy, rad + 0.01, rad + 0.01, c); }
function moon() {
  const b = blank(48, 48), c = 24;
  disc(b, c, c, 19, A(150, 190, 255, 0.06)); disc(b, c, c, 14, A(160, 200, 255, 0.1)); disc(b, c, c, 10, A(180, 215, 255, 0.16));
  disc(b, c, c, 7, '#8ea8d4'); disc(b, c - 1, c - 1, 6, '#e8f2ff');
  for (const [dx, dy] of [[-2, 1], [1, -2], [2, 2], [-3, -2]]) { put(b, c + dx, c + dy, '#bccee8'); put(b, c + dx + 1, c + dy, '#bccee8'); }
  return b;
}
function sun() {
  const b = blank(64, 64), c = 32;
  disc(b, c, c, 30, A(255, 255, 255, 0.08)); disc(b, c, c, 23, A(255, 255, 255, 0.12)); disc(b, c, c, 17, A(255, 255, 255, 0.2)); disc(b, c, c, 12, A(255, 250, 210, 0.5));
  disc(b, c, c, 9, '#fff1a0'); disc(b, c, c, 8, '#fffdf0');
  return b;
}
function glare() { // the plus-shaped flare around the sun
  const b = blank(48, 48), c = 24;
  for (let i = -9; i <= 9; i++) { const a = Math.pow(1 - Math.abs(i) / 11, 1.5), col = A(255, 255, 255, 0.85 * a), col2 = A(255, 255, 255, 0.3 * a); put(b, c + i, c, col); put(b, c, c + i, col); if (Math.abs(i) < 9) { put(b, c + i, c - 1, col2); put(b, c - 1, c + i, col2); } }
  return b;
}
function shadow() {
  const b = blank(32, 32);
  ell(b, 16, 16, 16, 16, A(10, 35, 80, 0.12));
  ell(b, 16, 16, 13, 13, A(10, 35, 80, 0.24));
  ell(b, 16, 16, 10, 10, A(10, 35, 80, 0.45));
  return b;
}
function cloud(seed) {
  const r = rng(seed), w = 34 + Math.floor(r() * 36), h = 11 + Math.floor(r() * 6), b = blank(w, h), cells = [];
  for (let k = 0; k < 5; k++) cells.push([w * (0.15 + 0.7 * r()), h * (0.35 + 0.25 * r()), h * (0.22 + 0.22 * r())]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!cells.some(([a, bb, rr]) => (x - a) ** 2 / 1.6 + (y - bb) ** 2 <= rr * rr) || y > h - 3) continue;
    put(b, x, y, y >= h - 5 ? '#cfe4fb' : y < 3 ? '#ffffff' : '#f6fbff');
  }
  return b;
}

export function bakeTextures(THREE) {
  const texture = (b) => {
    const t = new THREE.CanvasTexture(toCanvas(b));
    t.colorSpace = THREE.SRGBColorSpace;
    t.magFilter = t.minFilter = THREE.NearestFilter;
    t.generateMipmaps = false;
    return t;
  };
  return {
    moon: texture(moon()), sun: texture(sun()), glare: texture(glare()),
    clouds: [31, 32, 33, 34, 35].map((s) => texture(cloud(s))),
    shadow: texture(shadow()),
  };
}
