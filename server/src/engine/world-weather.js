// The World never asks for the viewer's place. Only configured offices go to the
// existing sky cache, and no provider location or settings object goes back out.
import { defaultLocation, TTL_MS } from './sky.js';

async function conditions(sky, cell) {
  if (!cell || !sky) return null; // read(null) would use the Stage fallback
  try { return await sky.read(cell, { includePending: true }); } catch { return null; }
}

function sample(value, at) {
  if (value?.source !== 'open-meteo') return { weather: 'clear', intensity: 0, source: 'none', stale: false };
  const { weather, intensity, source } = value;
  return { weather, intensity, source, stale: at - Date.parse(value.at) >= TTL_MS };
}

// office and regions are validated settings. Issue all cache reads together so
// the first-visit wait is bounded by one cache miss. Stamp the reply after it.
export async function readWorldWeather({ office, regions = [], sky, now = Date.now } = {}) {
  const cell = defaultLocation(office);
  const [hq, ...values] = await Promise.all([
    conditions(sky, cell),
    ...regions.map((region) => conditions(sky, defaultLocation(region))),
  ]);
  const at = Number(now());
  // One recheck covers all offices, including an in-flight refresh of stale weather.
  const refreshAfterMs = Math.max(...[hq, ...values].map(value => value?.refreshAfterMs ?? 0));
  // A whole degree suffices for daylight. No HQ: middle latitude at Greenwich,
  // independent of viewer time zone and of the company's scoring calendar.
  const sun = cell ? { lat: Math.round(office.lat), lon: Math.round(office.lon) } : { lat: 45, lon: 0 };
  return {
    at, sun, hq: sample(hq, at),
    ...(refreshAfterMs > 0 && { refreshAfterMs }),
    regions: regions.map(({ id, name, x, z }, i) => ({ id, name, x, z, ...sample(values[i], at) })),
  };
}
