import test from 'node:test';
import assert from 'node:assert/strict';
import { createSky, TTL_MS, STALE_MS } from '../../src/engine/sky.js';
import { readWorldWeather } from '../../src/engine/world-weather.js';

const instant = Date.parse('2026-03-20T12:00:00Z');
const office = { lat: 37.7749, lon: -122.4194 };
const east = { id: 'east', name: 'East', x: 80, z: -20, lat: 45.464, lon: 9.19 };
const none = { weather: 'clear', intensity: 0, source: 'none', stale: false };
const response = (weather_code) => ({ ok: true, json: async () => ({ current: { weather_code } }) });

test('one server instant, coarse HQ sun and public conditions from the existing shared cache', async () => {
  const cells = [];
  const sky = createSky({ now: () => instant, fetchFn: async (url) => {
    const q = new URL(url).searchParams;
    cells.push([q.get('latitude'), q.get('longitude')]);
    return response(q.get('latitude') === '37.8' ? 61 : 75);
  } });
  await sky.read({ lat: 37.8, lon: -122.4 }); // already cached for Stage
  const settings = { office, regions: [{ ...east, private: 'not public' }], sky, now: () => new Date(instant) };
  const snapshot = await readWorldWeather(settings);
  assert.deepEqual(snapshot, {
    at: instant, sun: { lat: 38, lon: -122 },
    hq: { weather: 'rain', intensity: 0.4, source: 'open-meteo', stale: false },
    regions: [{ id: 'east', name: 'East', x: 80, z: -20, weather: 'snow', intensity: 0.9, source: 'open-meteo', stale: false }],
  });
  assert.deepEqual(await readWorldWeather(settings), snapshot);
  assert.deepEqual(cells, [['37.8', '-122.4'], ['45.5', '9.2']]);
});

test('stale cache answers remain visible on failed refresh, then expire to clear/none', async () => {
  let at = instant;
  const now = () => at;
  const sky = createSky({ now, fetchFn: async () => at === instant ? response(95) : { ok: false } });
  const read = () => readWorldWeather({ office, sky, now });
  const { hq } = await read();
  assert.equal(hq.weather, 'storm');
  at += TTL_MS;
  assert.deepEqual((await read()).hq, { ...hq, stale: true });
  at += STALE_MS;
  assert.deepEqual((await read()).hq, none);
});

test('no HQ never looks up a viewer or provider fallback; unavailable regions fail independently', async () => {
  const now = () => instant;
  const calls = [];
  const sky = { async read(cell) {
    calls.push(cell);
    if (cell.lon < 0) throw new Error('offline');
    return { weather: 'fog', intensity: 0.6, source: 'open-meteo', at: new Date(instant).toISOString() };
  } };
  assert.deepEqual(await readWorldWeather({ now, sky }), { at: instant, sun: { lat: 45, lon: 0 }, hq: none, regions: [] });
  assert.deepEqual(calls, []);
  const regions = [east, { ...office, id: 'west', name: 'West', x: -60, z: 0 }];
  const snapshot = await readWorldWeather({ regions, now, sky });
  assert.equal(snapshot.regions[0].weather, 'fog');
  assert.deepEqual(snapshot.regions[1], { id: 'west', name: 'West', x: -60, z: 0, ...none });
  const offline = await readWorldWeather({ office, regions, now });
  assert.deepEqual(offline.hq, none);
  assert.deepEqual(offline.sun, { lat: 38, lon: -122 });
  assert.ok(offline.regions.every((r) => r.source === 'none' && r.intensity === 0));
});

test('only unfinished reports request a short World refresh, including a single slow region', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: instant });
  const sky = createSky({ fetchFn: async url => {
    if (new URL(url).searchParams.get('latitude') === '37.8') return response(61);
    await new Promise(resolve => setTimeout(resolve, 2700));
    return response(75);
  } });
  const read = () => readWorldWeather({ office, regions: [east], sky });
  const opening = read();
  await new Promise(resolve => setImmediate(resolve));
  t.mock.timers.tick(1500);
  const first = await opening;
  assert.equal(first.hq.weather, 'rain');
  assert.equal(first.regions[0].source, 'none');
  assert.ok(first.refreshAfterMs > 0 && first.refreshAfterMs <= 4000);
  assert.deepEqual(first.sun, { lat: 38, lon: -122 });
  assert.doesNotMatch(JSON.stringify(first), /37\.8|-122\.4|45\.5|9\.2|location/);
  t.mock.timers.tick(1200);
  await new Promise(resolve => setImmediate(resolve));
  const settled = await read();
  assert.equal(settled.regions[0].weather, 'snow');
  assert.equal(settled.refreshAfterMs, undefined);
});

test('an in-flight stale refresh keeps the last good report and does not change the Stage response', async () => {
  let at = instant, finish;
  const now = () => at;
  const sky = createSky({ now, fetchFn: async () => {
    if (at === instant) return response(61);
    await new Promise(resolve => { finish = resolve; });
    return response(75);
  } });
  const read = () => readWorldWeather({ office, sky, now });
  const fresh = await read();
  at += TTL_MS;
  const stale = await read();
  assert.deepEqual(stale.hq, { ...fresh.hq, stale: true });
  assert.ok(stale.refreshAfterMs > 0);
  const stage = await sky.read({ lat: 37.8, lon: -122.4 });
  assert.equal(stage.weather, 'rain');
  assert.equal(stage.refreshAfterMs, undefined);
  finish();
  await new Promise(resolve => setImmediate(resolve));
  const renewed = await read();
  assert.equal(renewed.hq.weather, 'snow');
  assert.equal(renewed.refreshAfterMs, undefined);
});
