// GET /play/api/sky?lat=&lon=: the weather where the viewer is, for the game's sky (game/src/game/sky.js).
// The browser sends its position rounded to one decimal (about 11 km); we round again, ask Open-Meteo (no key) for the current
// conditions of that cell and map the WMO weather code to one of clear / cloudy / rain / snow / fog / storm with an intensity.
// Nothing is stored: results live in a small in-memory cache, one entry per rounded cell, for 30 minutes.
// Without lat/lon the company's office location (setting company.office) is used, and without that the sky is clear.
// Lazy (nothing runs until someone asks), cached, with a timeout; a request never waits more than a moment for the network
// and nothing here throws: unconfigured or failing is { weather: 'clear', intensity: 0, source: 'none', location: null }.

export const TTL_MS = 30 * 60 * 1000;      // how long a cell's weather is fresh
export const RETRY_MS = 5 * 60 * 1000;     // after a failed fetch, wait this long before the next one for that cell
export const STALE_MS = 3 * 60 * 60 * 1000; // an old answer is kept this long while fetching keeps failing
export const MAX_CELLS = 200;              // the cache never holds more cells than this
const FETCH_TIMEOUT_MS = 4000, FIRST_WAIT_MS = 1500;
const URL_BASE = 'https://api.open-meteo.com/v1/forecast';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const r2 = (v) => Math.round(v * 100) / 100;
export const roundCell = (v) => { const r = Math.round(v * 10) / 10; return r === 0 ? 0 : r; }; // one decimal, never -0
const num = (v) => (v === null || v === undefined || v === '' ? NaN : Number(v));

// WMO weather code (Open-Meteo's weather_code) -> [kind, base intensity].
const CODES = {
  0: ['clear', 0], 1: ['clear', 0.1], 2: ['cloudy', 0.45], 3: ['cloudy', 0.85],
  45: ['fog', 0.6], 48: ['fog', 0.85],
  51: ['rain', 0.2], 53: ['rain', 0.35], 55: ['rain', 0.5], 56: ['rain', 0.4], 57: ['rain', 0.55],
  61: ['rain', 0.4], 63: ['rain', 0.65], 65: ['rain', 0.9], 66: ['rain', 0.6], 67: ['rain', 0.85],
  71: ['snow', 0.35], 73: ['snow', 0.65], 75: ['snow', 0.9], 77: ['snow', 0.4],
  80: ['rain', 0.4], 81: ['rain', 0.7], 82: ['rain', 1], 85: ['snow', 0.5], 86: ['snow', 0.9],
  95: ['storm', 0.7], 96: ['storm', 0.85], 99: ['storm', 1],
};
// current = { weather_code, cloud_cover (%), precipitation (mm), wind_speed_10m (km/h) } -> { weather, intensity } | null
export function mapWeather(current) {
  const code = num(current?.weather_code);
  if (!Number.isFinite(code)) return null;
  const [weather, base] = CODES[Math.round(code)] ?? ['clear', 0];
  const cloud = num(current.cloud_cover), precip = num(current.precipitation), wind = num(current.wind_speed_10m);
  let intensity = base;
  if (weather === 'cloudy' && Number.isFinite(cloud)) intensity = clamp(cloud / 100, 0.2, 1);
  else if ((weather === 'rain' || weather === 'snow') && Number.isFinite(precip)) intensity = Math.max(base, Math.min(1, precip / 8));
  else if (weather === 'storm' && Number.isFinite(wind)) intensity = Math.max(base, Math.min(1, wind / 70));
  return { weather, intensity: weather === 'clear' ? 0 : r2(clamp(intensity, 0, 1)) };
}

// ?lat=&lon= -> { location: { lat, lon } | null } (rounded to one decimal), or { error } when they are present but not valid.
export function parseLocation(params) {
  const get = (k) => { const v = params?.get ? params.get(k) : params?.[k]; return v === null || v === undefined || v === '' ? null : String(v); };
  const rawLat = get('lat'), rawLon = get('lon');
  if (rawLat === null && rawLon === null) return { location: null };
  const lat = rawLat === null ? NaN : Number(rawLat), lon = rawLon === null ? NaN : Number(rawLon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return { error: 'lat and lon must both be numbers' };
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return { error: 'lat must be within -90..90 and lon within -180..180' };
  return { location: { lat: roundCell(lat), lon: roundCell(lon) } };
}

// The optional default place ({ lat, lon } | null, e.g. the company.office setting), rounded like a viewer's.
export function defaultLocation(place) {
  if (!place) return null;
  return parseLocation({ lat: place.lat, lon: place.lon }).location ?? null;
}

const NONE = (at) => ({ weather: 'clear', intensity: 0, at: new Date(at).toISOString(), source: 'none', location: null });
const cellKey = (c) => c.lat.toFixed(1) + ',' + c.lon.toFixed(1);

// createSky({ fallback, fetchFn, now }) -> { read(location | null, options?) -> Promise<Result>, size() }. Never rejects.
// includePending: tell the World when to recheck a provisional answer, not a failed or unconfigured cell.
// fallback: the default place, or an async function returning it (read per request, so a settings change applies).
export function createSky({ fallback = null, fetchFn = globalThis.fetch, now = Date.now, ttlMs = TTL_MS, timeoutMs = FETCH_TIMEOUT_MS, waitMs = FIRST_WAIT_MS, maxCells = MAX_CELLS, demo = false } = {}) {
  const cache = new Map(); // key -> { value, at, failedAt, promise }

  async function fetchCell(cell) {
    const url = new URL(URL_BASE);
    url.searchParams.set('latitude', String(cell.lat));
    url.searchParams.set('longitude', String(cell.lon));
    url.searchParams.set('current', 'weather_code,cloud_cover,precipitation,wind_speed_10m');
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const res = await fetchFn(url.toString(), { signal: ctl.signal, headers: { Accept: 'application/json' } });
      if (!res?.ok) return null;
      const mapped = mapWeather((await res.json())?.current);
      return mapped && { ...mapped, location: { lat: cell.lat, lon: cell.lon } };
    } catch { return null; } finally { clearTimeout(timer); }
  }

  function start(key, cell, entry) {
    entry.promise = fetchCell(cell).then((v) => {
      if (v) { entry.value = { ...v, at: new Date(now()).toISOString(), source: 'open-meteo' }; entry.at = now(); entry.failedAt = null; }
      else entry.failedAt = now();
    }, () => { entry.failedAt = now(); }).finally(() => { entry.promise = null; });
    return entry.promise;
  }

  return {
    size: () => cache.size,
    async read(location = null, { includePending = false } = {}) {
      try {
        const t = now();
        if (demo) return NONE(t);
        const cell = location ?? defaultLocation(typeof fallback === 'function' ? await fallback() : fallback);
        if (!cell || typeof fetchFn !== 'function') return NONE(t);
        const key = cellKey(cell);
        let entry = cache.get(key);
        if (entry) { cache.delete(key); cache.set(key, entry); } // most recently used last
        else {
          entry = { value: null, at: 0, failedAt: null, promise: null };
          cache.set(key, entry);
          while (cache.size > maxCells) cache.delete(cache.keys().next().value);
        }
        const fresh = entry.value && t - entry.at < ttlMs;
        const backoff = entry.failedAt !== null && t - entry.failedAt < RETRY_MS;
        if (!fresh && !backoff && !entry.promise) start(key, cell, entry);
        if (!entry.value && entry.promise) { // the first answer for a cell: wait a moment for it, not longer
          let timer;
          await Promise.race([entry.promise, new Promise((resolve) => { timer = setTimeout(resolve, waitMs); })]);
          clearTimeout(timer);
        }
        const value = entry.value && t - entry.at < STALE_MS + ttlMs ? entry.value : NONE(t);
        if (!includePending || !entry.promise) return value;
        // A cold read has already waited; a stale read returns immediately.
        // Never store the hint on the cached value shared with the Stage.
        return { ...value, refreshAfterMs: Math.max(1, timeoutMs - (now() - t)) };
      } catch { return NONE(Date.now()); }
    },
  };
}
