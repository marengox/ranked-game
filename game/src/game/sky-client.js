// The browser side of the sky (src/game/sky.js): where the viewer is, the weather there (GET api/sky), and a clock that
// recomputes the Sky every minute.
//
//   const clock = createSkyClock({ search, demo, offline });
//   clock.get() -> Sky        clock.onChange(fn(sky)) -> off        clock.location() -> { lat, lon, city?, source } | null
//   clock.onLocation(fn(place)) -> off   the place changed (the browser's position arrived, or was refused and the time zone's city took over)
//   clock.refresh()           clock.stop()
//
// Location, in order: the preview parameters ?lat= &lon=, the browser's position (asked once, politely, never blocking the first
// frame; the answer is remembered in localStorage), the browser's time zone mapped to a representative city (ZONE_CITIES), none.
// Only coordinates rounded to one decimal leave the browser (api/sky?lat=&lon=: our server, then Open-Meteo). Nothing else is sent.
// Previews force a state and need neither a location nor a request: ?sky= / ?scheme= (see previewSky).
import { skyAt, previewSky, cleanWeather, cleanLocation, roundLocation, locationFromZone, skyKey } from './sky.js';

export const GEO_KEY = 'ranked-geo'; // { state: 'granted' | 'denied' | 'dismissed', lat?, lon? } (rounded)
export const WEATHER_MS = 30 * 60 * 1000, CLOCK_MS = 60 * 1000;

const safeStorage = () => { try { return globalThis.localStorage ?? null; } catch { return null; } };
const safeZone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return null; } };

export function readGeo(storage) {
  try { const v = JSON.parse(storage?.getItem(GEO_KEY) ?? 'null'); return v && ['granted', 'denied', 'dismissed'].includes(v.state) ? v : null; } catch { return null; }
}
function writeGeo(storage, value) { try { storage?.setItem(GEO_KEY, JSON.stringify(value)); } catch { /* storage may be disabled */ } }

// The browser's position, low accuracy, a cached one will do. Resolves { lat, lon } (rounded) or { error: 'denied' | 'unavailable' }.
export function getPosition(geo, { timeout = 15000 } = {}) {
  return new Promise((resolve) => {
    if (!geo?.getCurrentPosition) { resolve({ error: 'unavailable' }); return; }
    try {
      geo.getCurrentPosition(
        (p) => resolve(roundLocation({ lat: p.coords.latitude, lon: p.coords.longitude }) ?? { error: 'unavailable' }),
        (e) => resolve({ error: e?.code === 1 ? 'denied' : 'unavailable' }),
        { enableHighAccuracy: false, maximumAge: 6 * 3600 * 1000, timeout },
      );
    } catch { resolve({ error: 'unavailable' }); }
  });
}

export function createSkyClock({
  search = globalThis.location?.search ?? '', demo = false, offline = false,
  fetchFn = (...a) => fetch(...a), now = () => new Date(), storage = safeStorage(), geo = globalThis.navigator?.geolocation ?? null,
  zone = safeZone(), timers = { setInterval: (...a) => setInterval(...a), clearInterval: (...a) => clearInterval(...a) }, ask = true,
} = {}) {
  const q = new URLSearchParams(search);
  const forced = previewSky(q);
  const listeners = new Set(), placeListeners = new Set();
  let weather = forced?.weather ? cleanWeather(forced.weather) : null;
  let place = null, stopped = false, sky = null;

  // ---- where ----
  const fromParams = cleanLocation({ lat: q.get('lat'), lon: q.get('lon') });
  const saved = readGeo(storage);
  const fromZone = () => { const z = locationFromZone(zone); return z && { ...z, source: 'zone' }; };
  const initial = () => {
    if (fromParams) return { ...fromParams, source: 'param' };
    if (saved?.state === 'granted' && cleanLocation(saved)) return { lat: saved.lat, lon: saved.lon, source: 'browser' };
    return fromZone();
  };
  place = initial();

  const compute = () => {
    if (forced?.sky) return forced.sky; // the sky of ?sky= / ?scheme= is fixed: no live clock
    return skyAt(now(), { location: place, weather });
  };
  const emit = (force = false) => {
    const next = compute();
    const changed = !sky || skyKey(next) !== skyKey(sky) || next.scheme !== sky.scheme;
    sky = next;
    if (changed || force) listeners.forEach((fn) => { try { fn(sky); } catch (e) { console.warn('sky listener', e); } });
  };

  // ---- the weather ----
  const url = () => {
    const p = new URLSearchParams();
    if (q.get('demo') === '1') p.set('demo', '1');
    const r = place && roundLocation(place);
    if (r) { p.set('lat', String(r.lat)); p.set('lon', String(r.lon)); }
    const s = p.toString();
    return 'api/sky' + (s ? '?' + s : '');
  };
  let seq = 0; // a newer request (the position arrived) supersedes an older one still in flight
  async function refresh() {
    if (stopped || forced?.weather || forced?.sky || offline) return;
    const mine = ++seq;
    let next = null;
    try {
      const res = await fetchFn(url(), { headers: { Accept: 'application/json' } });
      next = res.ok ? cleanWeather(await res.json()) : null;
    } catch { /* keep what we have */ }
    if (mine !== seq || stopped) return;
    weather = next ?? weather ?? cleanWeather(null);
    emit();
  }

  // ---- ask for the position once; later visits only refresh it silently ----
  async function locate() {
    if (stopped || fromParams || forced?.sky) return;
    if (saved && saved.state !== 'granted') return; // denied or dismissed before: never ask again
    if (!saved && (!ask || demo || offline)) return; // previews and demo data never prompt
    const got = await getPosition(geo);
    if (stopped) return;
    const before = url();
    if (got.error) {
      writeGeo(storage, { state: got.error === 'denied' ? 'denied' : 'dismissed' });
      if (place?.source === 'browser') place = fromZone();
    } else {
      writeGeo(storage, { state: 'granted', lat: got.lat, lon: got.lon });
      place = { ...got, source: 'browser' };
    }
    emit();
    placeListeners.forEach((fn) => { try { fn(place); } catch (e) { console.warn('location listener', e); } });
    if (url() !== before) refresh(); // the weather of the new place (nothing to fetch when the place did not change)
  }

  emit(true);
  const ticks = [timers.setInterval(() => emit(), CLOCK_MS), timers.setInterval(() => refresh(), WEATHER_MS)];
  refresh();
  if (!forced?.sky) Promise.resolve().then(() => setTimeout(locate, 0)); // never in the way of the first frame
  return {
    get: () => sky,
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    location: () => place,
    onLocation(fn) { placeListeners.add(fn); return () => placeListeners.delete(fn); },
    refresh,
    stop() { stopped = true; ticks.forEach((t) => timers.clearInterval(t)); listeners.clear(); placeListeners.clear(); },
  };
}
