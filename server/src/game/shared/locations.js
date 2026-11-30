// Where the players are, for the stage (docs/ranked-game.md "Combat stage"): the heroes stand on a ring round the boss at the angle of
// their longitude. Pure and shared (the server validates with it, the browser posts and places with it); imports nothing.
//
// Privacy-light on purpose: only a coordinate rounded to one decimal (about 10 km) is ever sent or stored, with where it came from
// ('geo' the browser's position, 'zone' a city for the browser's time zone). It places a hero on the stage and gives the viewer's weather;
// it is never shown as text.

export const LOCATION_SOURCES = Object.freeze(['geo', 'zone']);
export const LOCATIONS_PER_WEEK = 20;   // the server's limit on 'location' actions per player per open week
export const LOCATION_MOVE = 0.5;       // degrees: the game posts again only when the place moved by more than this

export const round1 = (v) => { const r = Math.round(v * 10) / 10; return r === 0 ? 0 : r; }; // never -0

// { lat, lon } rounded to one decimal, or null when it is not a place on Earth.
export function cleanLocation(v) {
  if (!v || typeof v !== 'object') return null;
  const lat = typeof v.lat === 'number' ? v.lat : typeof v.lat === 'string' && v.lat.trim() !== '' ? Number(v.lat) : NaN;
  const lon = typeof v.lon === 'number' ? v.lon : typeof v.lon === 'string' && v.lon.trim() !== '' ? Number(v.lon) : NaN;
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { lat: round1(lat), lon: round1(lon) };
}

// Has the place moved enough (more than LOCATION_MOVE degrees in latitude or longitude) to be worth posting again? No place before: yes.
export function movedEnough(from, to, limit = LOCATION_MOVE) {
  const a = cleanLocation(from), b = cleanLocation(to);
  if (!b) return false;
  if (!a) return true;
  let dlon = Math.abs(a.lon - b.lon); if (dlon > 180) dlon = 360 - dlon;
  return Math.abs(a.lat - b.lat) > limit || dlon > limit;
}

// What the server answers for the players: every player's rounded place or null. Unknown ids are left out.
export function locationsOf(ids, stored = {}) {
  const out = {};
  for (const id of ids) out[id] = cleanLocation(stored?.[id]) ?? null;
  return out;
}

// Demo data and the offline fixture (and the dev picture): Northwind Labs' Ada and Ben are in London, Cleo is in San
// Francisco and Dev in Berlin.
export const DEMO_LOCATIONS = Object.freeze({
  ada: Object.freeze({ lat: 51.5, lon: -0.1 }),
  ben: Object.freeze({ lat: 51.5, lon: -0.1 }),
  cleo: Object.freeze({ lat: 37.8, lon: -122.4 }),
  dev: Object.freeze({ lat: 52.5, lon: 13.4 }),
});

// Dev switch ?locs= (the game and /pages/scene.html): where the players stand, for pictures and tests. Positional in the order of ids
// (london,sf,tokyo), or named (ada:london,ben:sf,cleo:tokyo); a city name, or lat/lon (51.5/-0.1); "none" = nobody has a place yet, "demo" = the demo's.
export const DEV_CITIES = Object.freeze({
  london: { lat: 51.5, lon: -0.1 }, paris: { lat: 48.9, lon: 2.4 }, berlin: { lat: 52.5, lon: 13.4 }, nyc: { lat: 40.7, lon: -74 }, sf: { lat: 37.8, lon: -122.4 },
  tokyo: { lat: 35.7, lon: 139.7 }, sydney: { lat: -33.9, lon: 151.2 }, singapore: { lat: 1.4, lon: 103.8 }, saopaulo: { lat: -23.5, lon: -46.6 }, dubai: { lat: 25.2, lon: 55.3 },
});
export function parseLocs(text, ids) {
  const out = Object.fromEntries(ids.map((id) => [id, null]));
  const t = String(text ?? '').trim().toLowerCase();
  if (!t || t === 'none') return out;
  if (t === 'demo') return Object.fromEntries(ids.map((id) => [id, DEMO_LOCATIONS[id] ?? null]));
  const one = (v) => {
    if (DEV_CITIES[v]) return { ...DEV_CITIES[v] };
    const [lat, lon] = v.split('/');
    return cleanLocation({ lat, lon });
  };
  t.split(',').forEach((part, i) => {
    const [a, b] = part.includes(':') ? part.split(':') : [ids[i], part];
    if (ids.includes(a) && b) out[a] = one(b.trim()) ?? null;
  });
  return out;
}
