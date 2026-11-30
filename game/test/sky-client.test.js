import test from 'node:test';
import assert from 'node:assert/strict';
import { createSkyClock, getPosition, readGeo, GEO_KEY } from '../src/game/sky-client.js';
import { initScheme } from '../src/hud/scheme.js';

const wait = (ms = 15) => new Promise((r) => setTimeout(r, ms));
const memory = (initial = {}) => { const m = new Map(Object.entries(initial)); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), map: m }; };
const fetcher = (body = { weather: 'rain', intensity: 0.7 }, status = 200) => { const urls = []; return { urls, fetchFn: async (u) => { urls.push(u); return { ok: status === 200, status, json: async () => body }; } }; };
const geoOf = (result) => { const g = { calls: 0, options: null, getCurrentPosition(ok, err, options) { g.calls++; g.options = options; if (result.coords) ok({ coords: result.coords }); else err({ code: result.code }); } }; return g; };
const manual = () => { const fns = []; return { fns, setInterval: (fn) => fns.push(fn) - 1, clearInterval() {}, tick() { fns.forEach((f) => f()); } }; };
const NOON = () => new Date('2026-11-08T20:00:00Z');

test('first visit: asks the browser once, with low accuracy, remembers granted, sends only rounded coordinates', async () => {
  const geo = geoOf({ coords: { latitude: 37.7749, longitude: -122.4194 } }), storage = memory(), { urls, fetchFn } = fetcher();
  const clock = createSkyClock({ search: '', fetchFn, geo, storage, zone: 'Europe/London', now: NOON });
  const seen = [];
  clock.onChange((s) => seen.push(s));
  assert.equal(clock.get().phase !== undefined, true, 'a sky at once, before anything is asked');
  assert.equal(clock.location().city, 'London', 'the time zone city until the position arrives');
  await wait();
  assert.equal(geo.calls, 1);
  assert.equal(geo.options.enableHighAccuracy, false);
  assert.ok(geo.options.maximumAge >= 3600 * 1000, 'a cached position will do');
  assert.deepEqual(clock.location(), { lat: 37.8, lon: -122.4, source: 'browser' });
  assert.deepEqual(JSON.parse(storage.getItem(GEO_KEY)), { state: 'granted', lat: 37.8, lon: -122.4 });
  assert.ok(urls.some((u) => u === 'api/sky?lat=37.8&lon=-122.4'), urls.join(' '));
  assert.ok(urls.every((u) => !/37\.77|122\.41/.test(u)), 'never the precise position');
  assert.equal(clock.get().weather, 'rain');
  assert.equal(clock.get().phase, 'day', 'the sun is computed for the viewer position (noon in San Francisco)');
  assert.ok(seen.length >= 1);
  clock.stop();
});

test('denied: remembered, never asked again, falls back to the time zone city', async () => {
  const storage = memory(), { urls, fetchFn } = fetcher({ weather: 'snow', intensity: 0.5 });
  const geo = geoOf({ code: 1 });
  const a = createSkyClock({ search: '', fetchFn, geo, storage, zone: 'America/Los_Angeles', now: NOON });
  await wait();
  assert.equal(geo.calls, 1);
  assert.deepEqual(JSON.parse(storage.getItem(GEO_KEY)), { state: 'denied' });
  assert.equal(a.location().city, 'San Francisco');
  assert.ok(urls.includes('api/sky?lat=37.8&lon=-122.4'), urls.join(' '));
  a.stop();
  const geo2 = geoOf({ coords: { latitude: 1, longitude: 1 } });
  const b = createSkyClock({ search: '', fetchFn, geo: geo2, storage, zone: 'Europe/London', now: NOON });
  await wait();
  assert.equal(geo2.calls, 0, 'no nagging');
  assert.equal(b.location().city, 'London');
  b.stop();
});

test('unavailable or timed out counts as dismissed and is remembered too', async () => {
  const storage = memory(), geo = geoOf({ code: 2 });
  const clock = createSkyClock({ search: '', fetchFn: fetcher().fetchFn, geo, storage, zone: 'Asia/Tokyo', now: NOON });
  await wait();
  assert.equal(readGeo(storage).state, 'dismissed');
  clock.stop();
  assert.equal(readGeo(memory({ [GEO_KEY]: 'not json' })), null);
  assert.equal(readGeo(memory({ [GEO_KEY]: '{"state":"maybe"}' })), null);
  assert.deepEqual(await getPosition(null), { error: 'unavailable' });
  assert.deepEqual(await getPosition({ getCurrentPosition() { throw new Error('boom'); } }), { error: 'unavailable' });
});

test('granted before: the saved place is used at once, and the position is refreshed silently', async () => {
  const storage = memory({ [GEO_KEY]: JSON.stringify({ state: 'granted', lat: 51.5, lon: -0.1 }) });
  const geo = geoOf({ coords: { latitude: 48.8566, longitude: 2.3522 } }), { urls, fetchFn } = fetcher();
  const clock = createSkyClock({ search: '', fetchFn, geo, storage, zone: 'America/New_York', now: NOON });
  assert.deepEqual(clock.location(), { lat: 51.5, lon: -0.1, source: 'browser' });
  await wait();
  assert.equal(urls[0], 'api/sky?lat=51.5&lon=-0.1');
  assert.deepEqual(clock.location(), { lat: 48.9, lon: 2.4, source: 'browser' });
  assert.equal(urls.at(-1), 'api/sky?lat=48.9&lon=2.4', 'the weather follows the new place');
  clock.stop();
  // revoked since: back to the zone
  const lost = createSkyClock({ search: '', fetchFn, geo: geoOf({ code: 1 }), storage, zone: 'Europe/London', now: NOON });
  await wait();
  assert.equal(lost.location().city, 'London');
  assert.equal(readGeo(storage).state, 'denied');
  lost.stop();
});

test('no browser position and no known zone: no location, the local hour, and no lat/lon is sent', async () => {
  const { urls, fetchFn } = fetcher({ weather: 'clear', intensity: 0 });
  const clock = createSkyClock({ search: '', fetchFn, geo: geoOf({ code: 1 }), storage: memory(), zone: 'Nowhere/Atlantis', now: () => new Date(2026, 10, 8, 13, 0) });
  await wait();
  assert.equal(clock.location(), null);
  assert.deepEqual(urls, ['api/sky']);
  assert.equal(clock.get().phase, 'day');
  clock.stop();
});

test('the server failing or answering rubbish leaves a clear sky', async () => {
  for (const f of [fetcher({}, 500).fetchFn, async () => { throw new Error('offline'); }, async () => ({ ok: true, json: async () => { throw new Error('x'); } })]) {
    const clock = createSkyClock({ search: '', fetchFn: f, geo: null, storage: memory(), zone: null, now: NOON });
    await wait();
    assert.deepEqual([clock.get().weather, clock.get().intensity], ['clear', 0]);
    clock.stop();
  }
});

test('previews: ?sky= / ?scheme= are fixed and need no place and no request; ?weather= alone keeps the live time', async () => {
  for (const [search, phase, scheme] of [['?sky=night', 'night', 'dark'], ['?scheme=light', 'day', 'light'], ['?scheme=dark&fixture=1', 'night', 'dark'], ['?sky=dusk&weather=storm&intensity=1', 'dusk', 'dark']]) {
    const geo = geoOf({ coords: { latitude: 1, longitude: 1 } }), { urls, fetchFn } = fetcher(), t = manual();
    const clock = createSkyClock({ search, fetchFn, geo, storage: memory(), zone: 'Europe/London', now: () => new Date(2026, 10, 8, 12), timers: t });
    await wait();
    assert.equal(clock.get().phase, phase, search); assert.equal(clock.get().scheme, scheme);
    assert.equal(geo.calls, 0, 'no prompt in a preview'); assert.equal(urls.length, 0, 'no request in a preview');
    t.tick(); assert.equal(clock.get().phase, phase, 'no live clock');
    clock.stop();
  }
  const { urls, fetchFn } = fetcher();
  const clock = createSkyClock({ search: '?weather=snow&intensity=0.9', fetchFn, geo: geoOf({ code: 1 }), storage: memory(), zone: null, now: () => new Date(2026, 10, 8, 12) });
  await wait();
  assert.deepEqual([clock.get().phase, clock.get().weather, clock.get().intensity], ['day', 'snow', 0.9]);
  assert.equal(urls.length, 0);
  clock.stop();
  const at = createSkyClock({ search: '?lat=-33.9&lon=151.2', fetchFn: fetcher().fetchFn, geo: geoOf({ code: 1 }), storage: memory(), now: () => new Date('2026-11-08T02:00:00Z') });
  assert.deepEqual(at.location(), { lat: -33.9, lon: 151.2, source: 'param' });
  assert.equal(at.get().phase, 'day', 'noon-ish in Sydney');
  at.stop();
});

test('demo data and offline fixtures never prompt', async () => {
  for (const opts of [{ demo: true }, { offline: true }]) {
    const geo = geoOf({ coords: { latitude: 1, longitude: 1 } }), { urls, fetchFn } = fetcher(), storage = memory();
    const clock = createSkyClock({ search: opts.demo ? '?demo=1' : '', fetchFn, geo, storage, zone: 'Europe/London', now: NOON, ...opts });
    await wait();
    assert.equal(geo.calls, 0); assert.equal(storage.getItem(GEO_KEY), null);
    assert.ok(opts.offline ? urls.length === 0 : urls.every((u) => u.includes('demo=1')), urls.join(' '));
    assert.equal(clock.location().city, 'London');
    clock.stop();
  }
});

test('the clock recomputes every minute and tells listeners when the sky changed', async () => {
  let now = new Date('2026-11-08T13:45:00Z'); // 05:45 in San Francisco: still night
  const t = manual(), clock = createSkyClock({ search: '', fetchFn: fetcher({ weather: 'clear', intensity: 0 }).fetchFn, geo: null, storage: memory(), zone: 'America/Los_Angeles', now: () => now, timers: t });
  const seen = [];
  clock.onChange((s) => seen.push(s.phase));
  await wait();
  assert.equal(clock.get().phase, 'night');
  now = new Date('2026-11-08T14:40:00Z'); t.tick(); // 06:40, the sun is just up
  assert.equal(clock.get().phase, 'dawn'); assert.equal(clock.get().scheme, 'light');
  assert.ok(seen.includes('dawn'));
  now = new Date('2026-11-08T17:30:00Z'); t.tick();
  assert.equal(clock.get().phase, 'day');
  const n = seen.length; t.tick();
  assert.equal(seen.length, n, 'nothing changed, nobody is told');
  const off = clock.onChange(() => { throw new Error('a bad listener'); });
  now = new Date('2026-11-09T02:00:00Z'); assert.doesNotThrow(() => t.tick()); off();
  clock.stop();
});

test('the HUD scheme only follows the sky: no toggle, nothing saved', () => {
  const root = { dataset: { theme: 'dark' } }, scheme = initScheme(root), seen = [];
  scheme.onChange((s) => seen.push(s));
  assert.equal(scheme.get(), 'dark');
  assert.equal(scheme.toggle, undefined);
  scheme.follow({ scheme: 'light' });
  assert.equal(root.dataset.theme, 'light'); assert.deepEqual(seen, ['light']);
  scheme.follow({ scheme: 'light' }); scheme.follow({ scheme: 'bogus' }); scheme.follow(null); scheme.set('x');
  assert.deepEqual(seen, ['light'], 'no change, no call');
  scheme.set('dark');
  assert.deepEqual(seen, ['light', 'dark']);
});
