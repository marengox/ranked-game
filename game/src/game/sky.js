// The sky: the viewer's time of day and the weather where they are, as one Sky object (contract: docs/ranked-game.md "Sky").
// Pure (no DOM, no three.js), so node tests cover it. The browser side (location, api/sky, the minute clock) is sky-client.js.
//
//   skyAt(date, { location?, weather? }) -> Sky
//   Sky = { phase: 'night'|'dawn'|'day'|'dusk', daylight: 0..1, weather, intensity: 0..1, scheme: 'light'|'dark', elevation: degrees }
//
// With a location the sun's elevation comes from a standard solar position formula (low-precision NOAA / Astronomical Almanac,
// good to about a hundredth of a degree for our purposes); without one it comes from the local hour (sunrise 6, sunset 18).
// daylight is a smoothstep of the elevation (0 deep night, 1 full day), the phase follows it: night below DUSK_LO, day above DAY_HI,
// in between dawn before solar noon and dusk after it. The scheme is light in dawn and day, dark in dusk and night.

export const PHASES = Object.freeze(['night', 'dawn', 'day', 'dusk']);
export const WEATHERS = Object.freeze(['clear', 'cloudy', 'rain', 'snow', 'fog', 'storm']);
const RAD = Math.PI / 180;
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// Sun elevation (degrees above the horizon) and whether it is still rising (before solar noon) for a place and a moment.
export function sunPosition(date, lat, lon) {
  const n = date.getTime() / 86400000 + 2440587.5 - 2451545.0; // days since J2000
  const L = (280.460 + 0.9856474 * n) % 360, g = ((357.528 + 0.9856003 * n) % 360) * RAD;
  const lambda = (L + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * RAD; // ecliptic longitude
  const eps = (23.439 - 0.0000004 * n) * RAD;
  const dec = Math.asin(Math.sin(eps) * Math.sin(lambda));
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lambda), Math.cos(lambda));
  const gmst = (280.46061837 + 360.98564736629 * n) % 360;
  const H = ((((gmst + lon) * RAD - ra) % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI) - Math.PI; // hour angle, -pi..pi, 0 at solar noon
  const sinEl = Math.sin(lat * RAD) * Math.sin(dec) + Math.cos(lat * RAD) * Math.cos(dec) * Math.cos(H);
  return { elevation: Math.asin(clamp(sinEl, -1, 1)) / RAD, rising: H < 0 };
}

// No location: a smooth day from the local clock. Dawn about 5-8, dusk about 17-20 (daylight rises and falls over those hours).
export function hourDaylight(hour) { return smooth(5, 8, hour) * (1 - smooth(17, 20, hour)); }
const localHour = (date) => date.getHours() + date.getMinutes() / 60 + date.getSeconds() / 3600;

// daylight runs from -10 degrees (night; below about -6, past civil twilight) to +10 degrees (full day; above about +6).
const EL_NIGHT = -10, EL_DAY = 10;
export const NIGHT_BELOW = 0.1, DAY_ABOVE = 0.9;
export function phaseOf(daylight, rising) {
  if (daylight < NIGHT_BELOW) return 'night';
  if (daylight > DAY_ABOVE) return 'day';
  return rising ? 'dawn' : 'dusk';
}
export const schemeOf = (phase) => (phase === 'dawn' || phase === 'day' ? 'light' : 'dark');

// Weather as the server sends it ({ weather, intensity }) or a bare kind: always a valid pair.
export function cleanWeather(w) {
  const o = typeof w === 'string' ? { weather: w } : (w ?? {});
  const weather = WEATHERS.includes(o.weather) ? o.weather : 'clear';
  const raw = Number(o.intensity);
  return { weather, intensity: weather === 'clear' ? 0 : clamp(Number.isFinite(raw) ? raw : 0.6, 0, 1) };
}
export function cleanLocation(l) {
  const lat = Number(l?.lat), lon = Number(l?.lon);
  return l != null && l.lat != null && l.lon != null && Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null;
}

export function skyAt(date = new Date(), { location = null, weather = null } = {}) {
  const loc = cleanLocation(location);
  let daylight, rising, elevation;
  if (loc) {
    const sun = sunPosition(date, loc.lat, loc.lon);
    elevation = sun.elevation; rising = sun.rising; daylight = smooth(EL_NIGHT, EL_DAY, elevation);
  } else {
    const h = localHour(date);
    daylight = hourDaylight(h); rising = h < 12;
    elevation = EL_NIGHT + daylight * (EL_DAY - EL_NIGHT); // a stand-in on the same scale
  }
  const phase = phaseOf(daylight, rising);
  return { phase, daylight, ...cleanWeather(weather), scheme: schemeOf(phase), elevation };
}

// ---- previews and the layout check: forced states, no live clock ----
export const PHASE_DAYLIGHT = Object.freeze({ night: 0, dawn: 0.45, day: 1, dusk: 0.4 });
export const PHASE_ELEVATION = Object.freeze({ night: -30, dawn: 2, day: 45, dusk: 1 });
// A Sky for a phase (and weather) by name. daylight overrides the phase's typical value.
export function skyFor(phase = 'day', weather = null, daylight = null) {
  const p = PHASES.includes(phase) ? phase : 'day';
  const d = Number.isFinite(daylight) ? clamp(daylight, 0, 1) : PHASE_DAYLIGHT[p];
  return { phase: p, daylight: d, ...cleanWeather(weather), scheme: schemeOf(p), elevation: PHASE_ELEVATION[p] };
}
// ?scheme=dark|light (the old switch) means night / day.
export const skyForScheme = (scheme, weather = null) => skyFor(scheme === 'light' ? 'day' : 'night', weather);
// The forced sky of a query string, or null when it asks for none: ?sky=night|dawn|day|dusk&weather=<kind>&intensity=0..1&daylight=0..1
// or ?scheme=dark|light (also ?theme=dark|light, as the classic pages had it). A weather alone keeps the live time of day.
export function previewSky(search) {
  const q = search instanceof URLSearchParams ? search : new URLSearchParams(search ?? '');
  const scheme = [q.get('scheme'), q.get('theme')].find((v) => v === 'dark' || v === 'light') ?? null;
  const phase = PHASES.includes(q.get('sky')) ? q.get('sky') : null;
  const weather = q.has('weather') ? { weather: q.get('weather'), intensity: q.has('intensity') ? Number(q.get('intensity')) : 0.7 } : null;
  const daylight = q.has('daylight') ? Number(q.get('daylight')) : null;
  if (!phase && !scheme) return weather ? { weather } : null;
  return { sky: phase ? skyFor(phase, weather, daylight) : skyForScheme(scheme, weather), weather };
}
// A key that changes when the Sky changes in a way anything has to react to (daylight in hundredths).
export const skyKey = (s) => s ? [s.phase, Math.round(s.daylight * 100), s.weather, Math.round(s.intensity * 100)].join('|') : '';

// ---- the viewer's place ----
// Coordinates leave the browser rounded to one decimal (about 11 km), and the server rounds again.
export const roundCoord = (v) => Math.round(v * 10) / 10;
export const roundLocation = (l) => { const c = cleanLocation(l); return c && { lat: roundCoord(c.lat), lon: roundCoord(c.lon) }; };
// Browser time zone -> a representative city, for when geolocation is denied or unavailable.
export const ZONE_CITIES = Object.freeze({
  'America/Los_Angeles': { city: 'San Francisco', lat: 37.77, lon: -122.42 },
  'America/Vancouver': { city: 'Vancouver', lat: 49.28, lon: -123.12 },
  'America/Denver': { city: 'Denver', lat: 39.74, lon: -104.99 },
  'America/Phoenix': { city: 'Phoenix', lat: 33.45, lon: -112.07 },
  'America/Chicago': { city: 'Chicago', lat: 41.88, lon: -87.63 },
  'America/Mexico_City': { city: 'Mexico City', lat: 19.43, lon: -99.13 },
  'America/New_York': { city: 'New York', lat: 40.71, lon: -74.01 },
  'America/Toronto': { city: 'Toronto', lat: 43.65, lon: -79.38 },
  'America/Sao_Paulo': { city: 'Sao Paulo', lat: -23.55, lon: -46.63 },
  'America/Argentina/Buenos_Aires': { city: 'Buenos Aires', lat: -34.6, lon: -58.38 },
  'Europe/London': { city: 'London', lat: 51.51, lon: -0.13 },
  'Europe/Dublin': { city: 'Dublin', lat: 53.35, lon: -6.26 },
  'Europe/Lisbon': { city: 'Lisbon', lat: 38.72, lon: -9.14 },
  'Europe/Paris': { city: 'Paris', lat: 48.86, lon: 2.35 },
  'Europe/Madrid': { city: 'Madrid', lat: 40.42, lon: -3.7 },
  'Europe/Berlin': { city: 'Berlin', lat: 52.52, lon: 13.4 },
  'Europe/Amsterdam': { city: 'Amsterdam', lat: 52.37, lon: 4.9 },
  'Europe/Rome': { city: 'Rome', lat: 41.9, lon: 12.5 },
  'Europe/Zurich': { city: 'Zurich', lat: 47.37, lon: 8.54 },
  'Europe/Stockholm': { city: 'Stockholm', lat: 59.33, lon: 18.07 },
  'Europe/Athens': { city: 'Athens', lat: 37.98, lon: 23.73 },
  'Europe/Istanbul': { city: 'Istanbul', lat: 41.01, lon: 28.98 },
  'Europe/Moscow': { city: 'Moscow', lat: 55.76, lon: 37.62 },
  'Africa/Cairo': { city: 'Cairo', lat: 30.04, lon: 31.24 },
  'Africa/Johannesburg': { city: 'Johannesburg', lat: -26.2, lon: 28.05 },
  'Africa/Lagos': { city: 'Lagos', lat: 6.52, lon: 3.38 },
  'Asia/Dubai': { city: 'Dubai', lat: 25.2, lon: 55.27 },
  'Asia/Kolkata': { city: 'Mumbai', lat: 19.08, lon: 72.88 },
  'Asia/Calcutta': { city: 'Mumbai', lat: 19.08, lon: 72.88 },
  'Asia/Bangkok': { city: 'Bangkok', lat: 13.76, lon: 100.5 },
  'Asia/Singapore': { city: 'Singapore', lat: 1.35, lon: 103.82 },
  'Asia/Hong_Kong': { city: 'Hong Kong', lat: 22.32, lon: 114.17 },
  'Asia/Shanghai': { city: 'Shanghai', lat: 31.23, lon: 121.47 },
  'Asia/Seoul': { city: 'Seoul', lat: 37.57, lon: 126.98 },
  'Asia/Tokyo': { city: 'Tokyo', lat: 35.68, lon: 139.65 },
  'Australia/Sydney': { city: 'Sydney', lat: -33.87, lon: 151.21 },
  'Australia/Melbourne': { city: 'Melbourne', lat: -37.81, lon: 144.96 },
  'Pacific/Auckland': { city: 'Auckland', lat: -36.85, lon: 174.76 },
});
// -> { lat, lon, city } | null
export function locationFromZone(zone) {
  const z = ZONE_CITIES[zone];
  return z ? { lat: z.lat, lon: z.lon, city: z.city } : null;
}
