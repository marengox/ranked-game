// One real sun, many weather cities. No local clock, viewer location or path
// history. Pass fractional world cells and milliseconds since snapshot receipt.
import { skyAt } from '../game/sky.js';
import { skyLook, blendLook } from '../home/sky-look.js';

const PHASE_STEP_MS = 5 * 60 * 1000;

// The discrete weather label describes the strongest anchor. Render look, not
// the label: rain, snow, fog, storm, light and RGB colours mix simultaneously.
export function worldSkyAt(snapshot, x, z, elapsedMs = 0) {
  const at = snapshot.at + elapsedMs;
  const sunAt = (ms) => skyAt(new Date(ms), { location: snapshot.sun });
  const sun = sunAt(at);

  // Home palette phases change discretely, even dawn directly to dusk near
  // the poles. Blend their looks on shared time, keeping actual daylight.
  const start = Math.floor(at / PHASE_STEP_MS) * PHASE_STEP_MS;
  const from = sunAt(start).phase, to = sunAt(start + PHASE_STEP_MS).phase;
  const t = (at - start) / PHASE_STEP_MS;
  const appearance = (sky) => {
    const a = skyLook({ ...sky, phase: from });
    return from === to ? a : blendLook(a, skyLook({ ...sky, phase: to }), t);
  };

  let total = 0, strongest = 0, weather = 'clear', intensity = 0, look;
  for (const anchor of [snapshot.hq, ...snapshot.regions]) {
    const dx = x - (anchor.x ?? 0), dz = z - (anchor.z ?? 0);
    const distance2 = dx * dx + dz * dz;
    const sky = { ...sun, weather: anchor.weather, intensity: anchor.intensity };
    if (distance2 === 0) return { ...sky, look: appearance(sky) };

    // Inverse square weights reach each office's own conditions at its centre.
    // A broad travelling wave shifts storm fronts without moving the anchors.
    const front = anchor.weather === 'storm' ? 1 + 0.3 * Math.sin((x + z / 2) / 40 - at / 120_000) : 1;
    const weight = front / distance2;
    total += weight;
    if (weight > strongest) { strongest = weight; weather = anchor.weather; }
    const next = appearance(sky);
    look = look ? blendLook(look, next, weight / total) : next;
    intensity += (anchor.intensity - intensity) * (weight / total);
  }
  return { ...sun, weather, intensity, look };
}
