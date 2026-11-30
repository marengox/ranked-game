import '../engine/helpers.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createSky, mapWeather, parseLocation, defaultLocation, roundCell, TTL_MS, MAX_CELLS } from '../../src/engine/sky.js';
import { createHandler } from '../../src/engine/server.js';

const ok = (current) => async () => ({ ok: true, json: async () => ({ current }) });
const recorder = (current = { weather_code: 61, cloud_cover: 90, precipitation: 2, wind_speed_10m: 10 }) => {
  const urls = [];
  return { urls, fetchFn: async (url) => { urls.push(String(url)); return { ok: true, json: async () => ({ current }) }; } };
};

test('WMO codes map to a kind and an intensity', () => {
  assert.deepEqual(mapWeather({ weather_code: 0 }), { weather: 'clear', intensity: 0 });
  assert.deepEqual(mapWeather({ weather_code: 1, cloud_cover: 10 }), { weather: 'clear', intensity: 0 });
  assert.equal(mapWeather({ weather_code: 3 }).weather, 'cloudy');
  assert.equal(mapWeather({ weather_code: 3, cloud_cover: 100 }).intensity, 1);
  assert.equal(mapWeather({ weather_code: 2, cloud_cover: 40 }).intensity, 0.4);
  for (const code of [45, 48]) assert.equal(mapWeather({ weather_code: code }).weather, 'fog');
  for (const code of [51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82]) assert.equal(mapWeather({ weather_code: code }).weather, 'rain', 'code ' + code);
  for (const code of [71, 73, 75, 77, 85, 86]) assert.equal(mapWeather({ weather_code: code }).weather, 'snow', 'code ' + code);
  for (const code of [95, 96, 99]) assert.equal(mapWeather({ weather_code: code }).weather, 'storm', 'code ' + code);
  assert.ok(mapWeather({ weather_code: 61 }).intensity < mapWeather({ weather_code: 65 }).intensity, 'heavier rain, higher intensity');
  assert.equal(mapWeather({ weather_code: 61, precipitation: 20 }).intensity, 1, 'a downpour reads as full');
  assert.equal(mapWeather({ weather_code: 95, wind_speed_10m: 140 }).intensity, 1);
  assert.deepEqual(mapWeather({ weather_code: 12345 }), { weather: 'clear', intensity: 0 }, 'an unknown code is a clear sky');
  assert.equal(mapWeather({}), null);
  assert.equal(mapWeather(null), null);
  for (let code = 0; code <= 99; code++) { const w = mapWeather({ weather_code: code }); assert.ok(w.intensity >= 0 && w.intensity <= 1); }
});

test('lat and lon are validated and rounded to one decimal', () => {
  assert.deepEqual(parseLocation(new URLSearchParams('lat=37.7749&lon=-122.4194')), { location: { lat: 37.8, lon: -122.4 } });
  assert.deepEqual(parseLocation(new URLSearchParams('')), { location: null });
  assert.deepEqual(parseLocation(new URLSearchParams('lat=&lon=')), { location: null });
  assert.deepEqual(parseLocation(new URLSearchParams('lat=-0.02&lon=0.04')), { location: { lat: 0, lon: 0 } });
  assert.equal(Object.is(roundCell(-0.04), 0), true);
  for (const bad of ['lat=1', 'lon=1', 'lat=abc&lon=1', 'lat=91&lon=0', 'lat=0&lon=181', 'lat=-90.5&lon=0', 'lat=NaN&lon=0', 'lat=Infinity&lon=0']) assert.ok(parseLocation(new URLSearchParams(bad)).error, bad);
  assert.deepEqual(parseLocation(new URLSearchParams('lat=90&lon=-180')), { location: { lat: 90, lon: -180 } });
});

test('the optional default location comes from RANKED_WEATHER_LAT / RANKED_WEATHER_LON', () => {
  assert.deepEqual(defaultLocation({ RANKED_WEATHER_LAT: '45.46', RANKED_WEATHER_LON: '9.19' }), { lat: 45.5, lon: 9.2 });
  assert.equal(defaultLocation({}), null);
  assert.equal(defaultLocation({ RANKED_WEATHER_LAT: '45' }), null);
  assert.equal(defaultLocation({ RANKED_WEATHER_LAT: 'x', RANKED_WEATHER_LON: '9' }), null);
  assert.equal(defaultLocation({ RANKED_WEATHER_LAT: '95', RANKED_WEATHER_LON: '9' }), null);
});

test('no location and no default: clear, source none, and nothing is fetched', async () => {
  const { urls, fetchFn } = recorder();
  const sky = createSky({ env: {}, fetchFn });
  const r = await sky.read(null);
  assert.deepEqual({ ...r, at: undefined }, { weather: 'clear', intensity: 0, at: undefined, source: 'none', location: null });
  assert.ok(!Number.isNaN(Date.parse(r.at)));
  assert.equal(urls.length, 0);
});

test('a cell is fetched from Open-Meteo with the current variables and answered with its location', async () => {
  const { urls, fetchFn } = recorder({ weather_code: 73, cloud_cover: 100, precipitation: 1, wind_speed_10m: 5 });
  const sky = createSky({ env: {}, fetchFn, now: () => Date.parse('2026-11-18T12:00:00Z') });
  const r = await sky.read({ lat: 37.8, lon: -122.4 });
  assert.equal(r.weather, 'snow');
  assert.equal(r.source, 'open-meteo');
  assert.equal(r.at, '2026-11-18T12:00:00.000Z');
  assert.deepEqual(r.location, { lat: 37.8, lon: -122.4 });
  assert.equal(urls.length, 1);
  const u = new URL(urls[0]);
  assert.equal(u.origin + u.pathname, 'https://api.open-meteo.com/v1/forecast');
  assert.equal(u.searchParams.get('latitude'), '37.8');
  assert.equal(u.searchParams.get('longitude'), '-122.4');
  assert.equal(u.searchParams.get('current'), 'weather_code,cloud_cover,precipitation,wind_speed_10m');
});

test('the cache is per rounded cell and lasts 30 minutes', async () => {
  const { urls, fetchFn } = recorder();
  let t = 1_000_000;
  const sky = createSky({ env: {}, fetchFn, now: () => t });
  const sf = { lat: 37.8, lon: -122.4 }, london = { lat: 51.5, lon: -0.1 };
  await sky.read(sf); await sky.read(sf);
  assert.equal(urls.length, 1, 'the same cell is fetched once');
  await sky.read(london);
  assert.equal(urls.length, 2, 'another cell is another fetch');
  t += TTL_MS - 1000; await sky.read(sf);
  assert.equal(urls.length, 2, 'still fresh just before 30 minutes');
  t += 2000;
  const stale = await sky.read(sf); // answers at once with what it has and refreshes behind it
  assert.equal(stale.weather, 'rain');
  await new Promise((r) => setImmediate(r));
  assert.equal(urls.length, 3, 'stale after 30 minutes: fetched again');
  await sky.read(sf);
  assert.equal(urls.length, 3, 'and fresh again');
});

test('concurrent readers of one cell share one fetch', async () => {
  let calls = 0, release;
  const gate = new Promise((r) => (release = r));
  const sky = createSky({ env: {}, fetchFn: async () => { calls++; await gate; return { ok: true, json: async () => ({ current: { weather_code: 45 } }) }; } });
  const reads = [1, 2, 3].map(() => sky.read({ lat: 1, lon: 1 }));
  release();
  const out = await Promise.all(reads);
  assert.equal(calls, 1);
  assert.ok(out.every((r) => r.weather === 'fog'));
});

test('the cache is bounded', async () => {
  const { fetchFn } = recorder();
  const sky = createSky({ env: {}, fetchFn, maxCells: 5 });
  for (let i = 0; i < 12; i++) await sky.read({ lat: i, lon: 0 });
  assert.equal(sky.size(), 5);
  assert.ok(MAX_CELLS >= 50 && MAX_CELLS <= 1000);
});

test('without a location the default one is used', async () => {
  const { urls, fetchFn } = recorder();
  const sky = createSky({ env: { RANKED_WEATHER_LAT: '45.4642', RANKED_WEATHER_LON: '9.19' }, fetchFn });
  const r = await sky.read(null);
  assert.equal(r.weather, 'rain');
  assert.deepEqual(r.location, { lat: 45.5, lon: 9.2 });
  assert.equal(new URL(urls[0]).searchParams.get('latitude'), '45.5');
  const other = await sky.read({ lat: 10, lon: 10 });
  assert.deepEqual(other.location, { lat: 10, lon: 10 }, 'a viewer location wins over the default');
});

test('failures never throw and never block: clear, source none, retried only after a pause', async () => {
  const bads = [
    async () => { throw new Error('offline'); },
    async () => ({ ok: false, status: 500, json: async () => ({}) }),
    async () => ({ ok: true, json: async () => { throw new Error('not json'); } }),
    async () => ({ ok: true, json: async () => ({ nothing: true }) }),
    async () => ({ ok: true, json: async () => ({ current: { weather_code: 'x' } }) }),
    async () => null,
  ];
  for (const fetchFn of bads) {
    const sky = createSky({ env: {}, fetchFn });
    const r = await sky.read({ lat: 1, lon: 1 });
    assert.deepEqual({ ...r, at: undefined }, { weather: 'clear', intensity: 0, at: undefined, source: 'none', location: null });
  }
  let calls = 0, t = 0;
  const sky = createSky({ env: {}, fetchFn: async () => { calls++; throw new Error('down'); }, now: () => t });
  await sky.read({ lat: 1, lon: 1 }); await sky.read({ lat: 1, lon: 1 });
  assert.equal(calls, 1, 'no hammering after a failure');
  t += 6 * 60 * 1000; await sky.read({ lat: 1, lon: 1 });
  assert.equal(calls, 2);
});

test('a hanging fetch is aborted by the timeout and a request does not wait for it', async () => {
  let aborted = false;
  const fetchFn = (url, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => { aborted = true; reject(new Error('aborted')); }));
  // The fetch times out at 600 ms; the answer comes after the 10 ms wait. The margin between them is wide so a busy
  // machine (the whole suite in parallel) cannot make "answered at once" look like "waited for the timeout".
  const sky = createSky({ env: {}, fetchFn, timeoutMs: 600, waitMs: 10 });
  const started = Date.now();
  const r = await sky.read({ lat: 1, lon: 1 });
  assert.ok(Date.now() - started < 400, 'answered at once, before the fetch timed out');
  assert.equal(r.source, 'none');
  await new Promise((r2) => setTimeout(r2, 700));
  assert.equal(aborted, true);
});

test('a bad answer after a good one keeps the good one', async () => {
  let n = 0, t = 0;
  const sky = createSky({ env: {}, now: () => t, fetchFn: async () => { if (n++ === 0) return { ok: true, json: async () => ({ current: { weather_code: 75 } }) }; throw new Error('down'); } });
  assert.equal((await sky.read({ lat: 1, lon: 1 })).weather, 'snow');
  t += TTL_MS + 1000;
  assert.equal((await sky.read({ lat: 1, lon: 1 })).weather, 'snow');
  await new Promise((r) => setImmediate(r));
  t += 6 * 60 * 1000;
  assert.equal((await sky.read({ lat: 1, lon: 1 })).weather, 'snow', 'still the last good answer');
});

test('demo mode is always clear and never fetches', async () => {
  const { urls, fetchFn } = recorder();
  const sky = createSky({ env: { RANKED_WEATHER_LAT: '1', RANKED_WEATHER_LON: '1' }, fetchFn, demo: true });
  assert.equal((await sky.read({ lat: 1, lon: 1 })).weather, 'clear');
  assert.equal(urls.length, 0);
});

async function app(t, options) {
  const server = http.createServer(createHandler({ env: {}, log: () => {}, prefix: '/ranked', ...options }));
  await new Promise((done) => server.listen(0, done));
  t.after(() => new Promise((done) => server.close(done)));
  const base = 'http://127.0.0.1:' + server.address().port;
  return (path, init = {}) => fetch(base + path, init);
}
const asZeno = { headers: { 'X-Forwarded-User': 'cleo@northwind.example' } };

test('GET api/sky: players only, rounded and validated lat/lon, demo is clear', async (t) => {
  const { urls, fetchFn } = recorder({ weather_code: 95, wind_speed_10m: 30 });
  const store = { query: async () => ({ rows: [] }) };
  const get = await app(t, { store, sky: createSky({ env: {}, fetchFn }) });
  assert.equal((await get('/ranked/api/sky?lat=1&lon=1')).status, 401);
  assert.equal((await get('/ranked/api/sky?lat=1&lon=1', { headers: { 'X-Forwarded-User': 'someone@northwind.example' } })).status, 403);
  const res = await get('/ranked/api/sky?lat=51.5074&lon=-0.1278', asZeno);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const body = await res.json();
  assert.equal(body.weather, 'storm');
  assert.deepEqual(body.location, { lat: 51.5, lon: -0.1 });
  assert.equal(new URL(urls[0]).searchParams.get('latitude'), '51.5');
  assert.equal((await get('/ranked/api/sky?lat=51.54&lon=-0.13', asZeno).then((r) => r.json())).weather, 'storm');
  assert.equal(urls.length, 1, 'both viewers share the rounded cell');
  assert.equal((await get('/ranked/api/sky?lat=95&lon=0', asZeno)).status, 400);
  assert.equal((await get('/ranked/api/sky?lat=1', asZeno)).status, 400);
  assert.equal((await get('/ranked/api/sky?lat=x&lon=y', asZeno)).status, 400);
  const demo = await (await get('/ranked/api/sky?demo=1&lat=51.5&lon=-0.1', asZeno)).json();
  assert.deepEqual({ ...demo, at: undefined }, { weather: 'clear', intensity: 0, at: undefined, source: 'none', location: null });
  const bare = await (await get('/ranked/api/sky', asZeno)).json();
  assert.equal(bare.source, 'none', 'no lat/lon and no default location: clear');
});

test('GET api/sky on demo-only data (no database) is clear', async (t) => {
  const get = await app(t, { store: null });
  const body = await (await get('/ranked/api/sky?lat=1&lon=1', asZeno)).json();
  assert.equal(body.weather, 'clear');
  assert.equal(body.source, 'none');
});
