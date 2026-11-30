// The home's sky (src/home/sky-look.js): the light, the lamps and the window follow a Sky of docs/ranked-game.md "Sky".
import test from 'node:test';
import assert from 'node:assert/strict';
import { skyLook, blendLook, mixColor, schemeSky } from '../src/home/sky-look.js';

const sky = (phase, daylight, weather = 'clear', intensity = 0) => ({ phase, daylight, weather, intensity, scheme: daylight > 0.5 ? 'light' : 'dark' });
const lum = (c) => ((c >> 16) & 255) * 0.3 + ((c >> 8) & 255) * 0.59 + (c & 255) * 0.11;

test('daylight lights the room; the night is dim and bluish; dawn and dusk sit between', () => {
  const day = skyLook(sky('day', 1)), night = skyLook(sky('night', 0)), dusk = skyLook(sky('dusk', 0.25)), dawn = skyLook(sky('dawn', 0.3));
  assert.ok(day.hemi.intensity > dusk.hemi.intensity && dusk.hemi.intensity > night.hemi.intensity);
  assert.ok(day.sun.intensity > dawn.sun.intensity && dawn.sun.intensity > night.sun.intensity);
  assert.ok(lum(day.horizon) > lum(dusk.horizon) && lum(dusk.horizon) > lum(night.horizon));
  assert.ok((night.hemi.sky & 255) > ((night.hemi.sky >> 16) & 255), 'moonlight is blue');
  assert.ok(((dusk.sun.color >> 16) & 255) > (dusk.sun.color & 255) + 40, 'a low sun is warm');
  assert.ok(night.night > 0.95 && day.night === 0);
});

test('lamps and the fireplace matter at night: stronger, warmer, reaching further', () => {
  const day = skyLook(sky('day', 1)).lamp, night = skyLook(sky('night', 0)).lamp, dusk = skyLook(sky('dusk', 0.25)).lamp;
  assert.ok(night.gain > day.gain * 3);
  assert.ok(dusk.gain > day.gain && dusk.gain < night.gain);
  assert.ok(night.warm > day.warm && night.reach > day.reach);
  const stormy = skyLook(sky('day', 1, 'storm', 1)).lamp;
  assert.ok(stormy.gain > day.gain, 'a dark day calls for the lamps');
});

test('the sun and the moon: the disc, the stars, and which sky they are in', () => {
  const day = skyLook(sky('day', 1)), night = skyLook(sky('night', 0)), dusk = skyLook(sky('dusk', 0.25));
  assert.equal(day.moon, 0); assert.equal(night.moon, 1); assert.equal(dusk.moon, 0);
  assert.ok(day.stars === 0 && night.stars > 0.9 && dusk.stars < 0.3);
  assert.ok(dusk.discAt[0] > day.discAt[0] && dusk.discAt[1] > day.discAt[1], 'a dusk sun is low in the west');
  assert.ok(skyLook(sky('dawn', 0.3)).discAt[0] < day.discAt[0], 'a dawn sun is low in the east');
  assert.ok(dusk.sun.at[0] < 0 && skyLook(sky('dawn', 0.3)).sun.at[0] > 0);
});

test('weather: what falls, how overcast, and what it does to the light', () => {
  const clear = skyLook(sky('day', 1)), rain = skyLook(sky('day', 1, 'rain', 0.8)), snow = skyLook(sky('night', 0, 'snow', 0.8)), fog = skyLook(sky('day', 1, 'fog', 0.9)), storm = skyLook(sky('day', 1, 'storm', 1));
  assert.deepEqual([clear.rain, clear.snow, clear.fog, clear.storm, clear.cover], [0, 0, 0, 0, 0]);
  assert.ok(rain.rain > 0.7 && rain.snow === 0 && snow.snow > 0.7 && snow.rain === 0 && fog.fog > 0.8 && storm.storm === 1 && storm.rain >= 0.7);
  assert.ok(rain.sun.intensity < clear.sun.intensity * 0.6 && rain.hemi.intensity < clear.hemi.intensity);
  assert.ok(lum(rain.top) < lum(clear.top) || Math.abs(rain.top - clear.top) > 0, 'the sky greys');
  assert.ok(rain.disc < clear.disc && skyLook(sky('night', 0, 'storm', 1)).stars < 0.2, 'cloud hides sun, moon and stars');
  assert.ok(storm.sun.intensity < rain.sun.intensity);
});

test('a missing, partial or odd sky is a clear day, never a throw', () => {
  for (const s of [undefined, {}, { phase: 'night' }, { phase: 'nope', weather: 'hail', intensity: 7, daylight: 9 }, { daylight: Number.NaN }]) {
    const l = skyLook(s);
    for (const k of ['top', 'horizon', 'bg']) assert.ok(Number.isInteger(l[k]) && l[k] >= 0 && l[k] <= 0xffffff, k);
    assert.ok(l.hemi.intensity > 0 && l.sun.intensity > 0 && l.lamp.gain > 0);
    for (const k of ['night', 'cover', 'stars', 'disc', 'rain', 'snow', 'fog']) assert.ok(l[k] >= 0 && l[k] <= 1, `${k} ${l[k]}`);
  }
  assert.equal(skyLook({}).night, 0);
  assert.equal(skyLook({ phase: 'night' }).night, 1);
});

test('blending goes from one look to the other without a jump', () => {
  const a = skyLook(sky('night', 0)), b = skyLook(sky('day', 1, 'rain', 0.8));
  assert.deepEqual(blendLook(a, b, 0), { ...a, hemi: { ...a.hemi }, sun: { ...a.sun, at: [...a.sun.at] }, lamp: { ...a.lamp }, discAt: [...a.discAt] });
  assert.deepEqual(blendLook(a, b, 1), b);
  const mid = blendLook(a, b, 0.5);
  assert.ok(mid.hemi.intensity > a.hemi.intensity && mid.hemi.intensity < b.hemi.intensity);
  assert.ok(mid.lamp.gain < a.lamp.gain && mid.lamp.gain > b.lamp.gain);
  assert.ok(Math.abs(mid.rain - b.rain / 2) < 1e-9);
  assert.equal(mixColor(0x000000, 0xffffff, 0.5), 0x808080);
  assert.equal(mixColor(0x102030, 0x102030, 0.7), 0x102030);
});

test('the old two-state scheme still gives a sky: night for dark, a clear day for light', () => {
  assert.equal(schemeSky('light').phase, 'day');
  assert.equal(schemeSky('dark').phase, 'night');
  assert.equal(schemeSky('nonsense').phase, 'night');
  assert.ok(skyLook(schemeSky('light')).hemi.intensity > skyLook(schemeSky('dark')).hemi.intensity);
});
