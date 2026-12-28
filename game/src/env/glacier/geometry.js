export const rng = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };

// Chamfered horizontal course; dimensions in voxels, centred on (0, 0).
export function course(s, y, top, w, d, cut, colour) {
  for (let z = -d; z < d; z++) {
    const reach = w - Math.max(0, cut - d + Math.abs(z + 0.5) + 0.5);
    s.box(-reach, y, z, reach, top, z + 1, colour);
  }
}
