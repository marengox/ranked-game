// The haunted environment's sky look: pure maths, no three.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { timeLook, weatherLook, weatherTargets, ANCHORS, WEATHERS, clamp, ease } from '../src/env/haunted/look.js';

const lum = (c) => (c[0] + c[1] + c[2]) / 3;
const top = (l) => l.ramp[0];

test('haunted: daylight 0 is night, 1 is day, in between is brighter than night', () => {
  assert.deepEqual(timeLook(0, 1).ramp, ANCHORS.night.ramp);
  assert.deepEqual(timeLook(1, 1).ramp, ANCHORS.day.ramp);
  const mid = timeLook(0.4, 1), night = timeLook(0, 1);
  assert.ok(lum(mid.ramp[mid.ramp.length - 1]) > lum(night.ramp[night.ramp.length - 1]));
});

test('haunted: dawn and dusk are different palettes at twilight', () => {
  assert.notDeepEqual(timeLook(0.4, 1).ramp, timeLook(0.4, 0).ramp);
  assert.deepEqual(timeLook(0.4, 1).ramp, ANCHORS.dawn.ramp);
  assert.deepEqual(timeLook(0.4, 0).ramp, ANCHORS.dusk.ramp);
});

test('haunted: every weather kind has targets in 0..1 and clear has none', () => {
  for (const k of WEATHERS) for (const i of [0, 0.5, 1, NaN]) for (const v of Object.values(weatherTargets(k, i))) assert.ok(v >= 0 && v <= 1, k);
  const c = weatherTargets('clear', 1);
  assert.equal(c.rain + c.snow + c.fog + c.storm, 0);
  assert.ok(weatherTargets('fog', 1).fog > weatherTargets('fog', 0).fog);
});

test('haunted: weatherLook with clear weather keeps the sky, overcast dims the sun and stars', () => {
  const night = timeLook(0, 1), day = timeLook(1, 1);
  assert.equal(weatherLook(day, { ...weatherTargets('clear', 0), cloud: 0 }).sun, day.sun);
  const grey = weatherLook(night, weatherTargets('storm', 1));
  assert.ok(grey.stars < night.stars && grey.moon < night.moon);
  assert.ok(lum(top(weatherLook(day, weatherTargets('storm', 1)))) < lum(top(day)));
});

test('haunted: clamp and ease', () => {
  assert.equal(clamp(2), 1);
  assert.equal(ease(0, 1, 0, 1), 0);
  assert.ok(ease(0, 1, 0.1, 1) > 0 && ease(0, 1, 0.1, 1) < 1);
  assert.equal(ease(0.99999, 1, 1, 1), 1);
});
