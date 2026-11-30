// Painters for the glacier's moving sky. Pure (no DOM, no three.js).
export { cloudNoise, CLOUD_W, CLOUD_H } from '../haunted/skypaint.js';

// The dome gradient, 8 x 512 px, rows stored bottom-up (DataTexture order): the original stepped bands (each palette gap
// split in two flat bands, the lower ones squeezed into the horizon) drawn from a ramp of [r, g, b] colours, zenith first.
export const SKY_W = 8, SKY_H = 512;
export function paintSkyGradient(data, ramp) {
  const hY = SKY_H / 2, n = ramp.length, STEPS = 2;
  for (let y = 0; y < SKY_H; y++) {
    const e = Math.max(0, (hY - y) / hY), k = (n - 1) * Math.pow(1 - e, 2.2), kq = Math.round(k * STEPS) / STEPS, i = Math.min(n - 2, Math.floor(kq)), f = kq - i;
    const a = ramp[i], b = ramp[i + 1];
    for (let x = 0; x < SKY_W; x++) {
      const o = ((SKY_H - 1 - y) * SKY_W + x) * 4;
      data[o] = a[0] + (b[0] - a[0]) * f; data[o + 1] = a[1] + (b[1] - a[1]) * f; data[o + 2] = a[2] + (b[2] - a[2]) * f; data[o + 3] = 255;
    }
  }
}
