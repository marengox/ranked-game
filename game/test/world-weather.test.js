import test from 'node:test';
import assert from 'node:assert/strict';
import { skyAt } from '../src/game/sky.js';
import { worldSkyAt } from '../src/world/weather.js';

const at = Date.parse('2026-03-20T06:00:00Z');
const sun = { lat: 45, lon: 0 };
const hq = { weather: 'rain', intensity: 0.8, source: 'open-meteo', stale: false };
const east = { id: 'east', name: 'East', x: 80, z: 60, weather: 'snow', intensity: 0.4, source: 'open-meteo', stale: true };
const snapshot = { at, sun, hq, regions: [east] };
const colorDelta = (a, b) => Math.max(...[0, 8, 16].map((shift) => Math.abs(((a >> shift) & 255) - ((b >> shift) & 255))));

test('one real HQ sun follows server time, never a region or browser clock', () => {
  const location = { lat: 38, lon: -122 };
  const elapsed = 900_000;
  const expected = skyAt(new Date(at + elapsed), { location });
  for (const [x, z] of [[0, 0], [40, 30], [80, 60], [-100, 500]]) {
    const sky = worldSkyAt({ ...snapshot, sun: location }, x, z, elapsed);
    for (const key of ['daylight', 'elevation', 'scheme', 'phase']) assert.equal(sky[key], expected[key]);
  }
  const offline = worldSkyAt({ at, sun, hq: { weather: 'clear', intensity: 0, source: 'none', stale: false }, regions: [] }, 300, -400);
  assert.equal(offline.daylight, skyAt(new Date(at), { location: sun }).daylight);
  assert.equal(offline.weather, 'clear');
  assert.equal(offline.look.cover, 0);
});

test('anchor conditions blend through a gentle band, not a hard switch in precipitation or colour', () => {
  const sample = (t) => worldSkyAt(snapshot, east.x * t, east.z * t);
  const capital = sample(0), edge = sample(0.5), region = sample(1);
  assert.deepEqual([capital.weather, capital.look.rain, capital.look.snow], ['rain', 0.8, 0]);
  assert.deepEqual([region.weather, region.look.rain, region.look.snow], ['snow', 0, 0.4]);
  assert.deepEqual(edge.look.sun.at, capital.look.sun.at);
  assert.deepEqual(region.look.sun.at, capital.look.sun.at);
  assert.ok(edge.look.rain > 0.25 && edge.look.snow > 0.1);
  assert.ok(edge.intensity > 0.4 && edge.intensity < 0.8);
  const left = sample(0.4999), right = sample(0.5001);
  assert.ok(Math.abs(left.intensity - right.intensity) < 0.001);
  for (const key of ['rain', 'snow', 'cover']) assert.ok(Math.abs(left.look[key] - right.look[key]) < 0.001);
  for (const key of ['top', 'horizon', 'bg']) {
    assert.ok(colorDelta(left.look[key], right.look[key]) <= 1);
    assert.notEqual(edge.look[key], capital.look[key]);
    assert.notEqual(edge.look[key], region.look[key]);
  }
});

test('a storm front moves continuously at shared time, with no reroll on approach or snapshot renewal', () => {
  const storm = { ...snapshot, hq: { ...hq, weather: 'storm' } };
  const original = structuredClone(storm);
  const sample = (ms) => worldSkyAt(storm, 40, 30, ms);
  const here = sample(0);
  worldSkyAt(storm, 0, 0, 1_000);
  worldSkyAt(storm, 80, 60, 10_000);
  assert.deepEqual(sample(0), here);
  assert.deepEqual(storm, original);
  assert.deepEqual(sample(60_000), worldSkyAt({ ...storm, at: at + 60_000 }, 40, 30));
  assert.notEqual(sample(60_000).look.storm, here.look.storm);
  const step = sample(16);
  assert.ok(Math.abs(step.look.storm - here.look.storm) < 0.001);
  assert.ok(Math.abs(step.elevation - here.elevation) < 0.001);
  assert.notEqual(step.elevation, here.elevation);
});

test('four office cities stay on their own compass anchors and keep a soft edge across the street', () => {
  const compass = { ...snapshot, regions: [
    { ...east, x: 28, z: 0 },
    { ...east, id: 'west', name: 'West', x: -28, z: 0, weather: 'cloudy' },
    { ...east, id: 'north', name: 'North', x: 0, z: -28, weather: 'fog' },
    { ...east, id: 'south', name: 'South', x: 0, z: 28, weather: 'storm' },
  ] };
  for (const { x, z, weather } of compass.regions) assert.equal(worldSkyAt(compass, x, z).weather, weather);
  const sample = (x) => worldSkyAt(compass, x, 0).look;
  const middle = sample(14);
  assert.ok(middle.rain > 0 && middle.snow > 0 && middle.fog > 0 && middle.storm > 0);
  for (let x = 1; x <= 28; x++) {
    const before = sample(x - 1), after = sample(x);
    assert.ok(Math.abs(before.rain - after.rain) < 0.08);
    assert.ok(Math.abs(before.snow - after.snow) < 0.08);
  }
});

test('a winter sun can go straight from dawn to dusk without a jump in colour or light direction', () => {
  const winter = { ...snapshot, at: Date.parse('2026-12-21T11:58:00Z'), sun: { lat: 66, lon: 0 } };
  const before = worldSkyAt(winter, 0, 0), after = worldSkyAt(winter, 0, 0, 10_000);
  assert.equal(before.phase, 'dawn');
  assert.equal(after.phase, 'dusk');
  assert.ok(colorDelta(before.look.horizon, after.look.horizon) <= 2);
  assert.ok(Math.abs(before.look.sun.at[0] - after.look.sun.at[0]) < 1);
});
