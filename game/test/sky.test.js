import test from 'node:test';
import assert from 'node:assert/strict';
import { sunPosition, skyAt, skyFor, skyForScheme, previewSky, cleanWeather, cleanLocation, roundLocation, locationFromZone, ZONE_CITIES, hourDaylight, phaseOf, schemeOf, skyKey, PHASES, WEATHERS } from '../src/game/sky.js';

const SF = { lat: 37.77, lon: -122.42 }, LONDON = { lat: 51.51, lon: -0.13 };
const at = (iso, location, weather) => skyAt(new Date(iso), { location, weather });

test('sun elevation follows a standard solar position formula', () => {
  const near = (v, want, tol) => assert.ok(Math.abs(v - want) <= tol, v + ' is not within ' + tol + ' of ' + want);
  near(sunPosition(new Date('2026-06-21T12:00:00Z'), LONDON.lat, LONDON.lon).elevation, 61.9, 1.0); // 90 - 51.5 + 23.4 at solar noon
  near(sunPosition(new Date('2026-12-21T12:00:00Z'), LONDON.lat, LONDON.lon).elevation, 15.0, 1.0);
  near(sunPosition(new Date('2026-03-20T12:00:00Z'), 0, 0).elevation, 88, 3); // the equinox at the equator
  near(sunPosition(new Date('2026-11-08T20:00:00Z'), SF.lat, SF.lon).elevation, 35.5, 1.5); // noon in San Francisco, solar noon about 20:10 UTC
  assert.ok(sunPosition(new Date('2026-11-08T00:00:00Z'), LONDON.lat, LONDON.lon).elevation < -40, 'midnight');
  assert.equal(sunPosition(new Date('2026-11-08T09:00:00Z'), LONDON.lat, LONDON.lon).rising, true, 'morning: rising');
  assert.equal(sunPosition(new Date('2026-11-08T15:00:00Z'), LONDON.lat, LONDON.lon).rising, false, 'afternoon: setting');
  const sydney = sunPosition(new Date('2026-06-21T02:00:00Z'), -33.87, 151.21).elevation; // midday there, winter
  near(sydney, 90 - 33.87 - 23.4, 1.5);
});

test('with a location the phase comes from the sun, at its local time', () => {
  assert.equal(at('2026-11-08T20:00:00Z', SF).phase, 'day');
  assert.equal(at('2026-11-08T20:00:00Z', SF).scheme, 'light');
  assert.equal(at('2026-11-08T08:00:00Z', SF).phase, 'night'); // 00:00 PST
  assert.equal(at('2026-11-08T08:00:00Z', SF).scheme, 'dark');
  assert.equal(at('2026-11-08T08:00:00Z', SF).daylight, 0);
  assert.equal(at('2026-11-08T15:05:00Z', SF).phase, 'dawn'); // just after sunrise (about 06:45 PST)
  assert.equal(at('2026-11-09T01:15:00Z', SF).phase, 'dusk'); // sunset about 17:00 PST
  assert.equal(at('2026-11-08T12:00:00Z', LONDON).phase, 'day');
  assert.equal(at('2026-11-08T12:00:00Z', LONDON).scheme, 'light');
  // the same instant is a different time of day in two places
  assert.notEqual(at('2026-11-08T12:00:00Z', LONDON).phase, at('2026-11-08T12:00:00Z', SF).phase);
});

test('without a location the phase comes from the local hour: dawn 5-8, day, dusk 17-20, night', () => {
  const h = (hour, minute = 0) => skyAt(new Date(2026, 10, 8, hour, minute), {});
  for (const [hour, phase] of [[0, 'night'], [3, 'night'], [5, 'night'], [6, 'dawn'], [7, 'dawn'], [9, 'day'], [12, 'day'], [16, 'day'], [18, 'dusk'], [19, 'dusk'], [21, 'night'], [23, 'night']]) assert.equal(h(hour).phase, phase, hour + ':00');
  assert.equal(h(12).daylight, 1);
  assert.equal(h(2).daylight, 0);
  assert.equal(h(6).scheme, 'light');
  assert.equal(h(18).scheme, 'dark');
  assert.equal(skyAt(new Date(2026, 10, 8, 6), { location: { lat: 'x', lon: 1 } }).phase, 'dawn', 'a bad location is no location');
});

test('daylight is continuous and the phases follow each other in order, all day, every day of the year', () => {
  for (const place of [SF, LONDON, null, { lat: -33.87, lon: 151.21 }, { lat: 69.6, lon: 18.9 }, { lat: 0, lon: 0 }]) {
    for (const day of ['2026-01-15', '2026-03-20', '2026-06-21', '2026-09-23', '2026-12-21']) {
      let prev = null, seen = [];
      for (let m = 0; m < 24 * 60; m += 5) {
        const d = new Date(Date.parse(day + 'T00:00:00Z') + m * 60000);
        const s = place ? skyAt(d, { location: place }) : skyAt(new Date(2026, 0, 15, 0, m), {});
        assert.ok(s.daylight >= 0 && s.daylight <= 1 && Number.isFinite(s.elevation));
        assert.equal(s.scheme, schemeOf(s.phase));
        if (prev) assert.ok(Math.abs(s.daylight - prev.daylight) < 0.1, 'a five minute step is small: ' + JSON.stringify(place) + day + ' ' + m);
        if (!prev || prev.phase !== s.phase) seen.push(s.phase);
        prev = s;
      }
      // only the order night -> dawn -> day -> dusk -> night (some phases may be skipped near the poles)
      const order = ['night', 'dawn', 'day', 'dusk'];
      for (let i = 1; i < seen.length; i++) { const a = order.indexOf(seen[i - 1]), b = order.indexOf(seen[i]); assert.ok((a + 1) % 4 === b || (a + 2) % 4 === b, seen.join('>') + ' ' + day + JSON.stringify(place)); }
    }
  }
});

test('phase thresholds and schemes', () => {
  assert.equal(phaseOf(0, true), 'night'); assert.equal(phaseOf(0.5, true), 'dawn'); assert.equal(phaseOf(0.5, false), 'dusk'); assert.equal(phaseOf(1, false), 'day');
  assert.deepEqual(PHASES.map(schemeOf), ['dark', 'light', 'light', 'dark']);
  assert.ok(hourDaylight(5) === 0 && hourDaylight(8) === 1 && hourDaylight(17) === 1 && hourDaylight(20) === 0);
});

test('weather is always a valid kind with an intensity in 0..1; clear has none', () => {
  assert.deepEqual(cleanWeather(null), { weather: 'clear', intensity: 0 });
  assert.deepEqual(cleanWeather('rain'), { weather: 'rain', intensity: 0.6 });
  assert.deepEqual(cleanWeather({ weather: 'snow', intensity: 5 }), { weather: 'snow', intensity: 1 });
  assert.deepEqual(cleanWeather({ weather: 'snow', intensity: -1 }), { weather: 'snow', intensity: 0 });
  assert.deepEqual(cleanWeather({ weather: 'hail', intensity: 1 }), { weather: 'clear', intensity: 0 });
  assert.deepEqual(cleanWeather({ weather: 'clear', intensity: 1 }), { weather: 'clear', intensity: 0 });
  assert.equal(cleanWeather({ weather: 'fog', intensity: 'x' }).intensity, 0.6);
  for (const w of WEATHERS) assert.ok(skyFor('day', w).weather === w);
  const s = at('2026-11-08T20:00:00Z', SF, { weather: 'storm', intensity: 0.9, at: 'x', source: 'open-meteo', location: SF });
  assert.deepEqual([s.weather, s.intensity], ['storm', 0.9]);
  assert.deepEqual(Object.keys(s).sort(), ['daylight', 'elevation', 'intensity', 'phase', 'scheme', 'weather']);
});

test('previews force a sky: ?sky= and ?scheme= (night / day), ?weather= keeps the clock', () => {
  assert.equal(previewSky(''), null);
  assert.equal(previewSky('?fixture=1&theme=glacier'), null, 'an art theme is not a scheme');
  const night = previewSky('?sky=night&weather=rain&intensity=0.8');
  assert.equal(night.sky.phase, 'night'); assert.equal(night.sky.scheme, 'dark'); assert.equal(night.sky.daylight, 0);
  assert.deepEqual([night.sky.weather, night.sky.intensity], ['rain', 0.8]);
  for (const p of PHASES) { const s = previewSky('?sky=' + p).sky; assert.equal(s.phase, p); assert.equal(s.scheme, schemeOf(p)); }
  assert.ok(previewSky('?sky=dawn').sky.daylight > 0.1 && previewSky('?sky=dawn').sky.daylight < 0.9);
  assert.equal(previewSky('?sky=day&daylight=0.7').sky.daylight, 0.7);
  assert.equal(previewSky('?scheme=dark').sky.phase, 'night');
  assert.equal(previewSky('?scheme=light').sky.phase, 'day');
  assert.equal(previewSky('?theme=dark').sky.phase, 'night', 'the classic ?theme=dark|light');
  assert.equal(previewSky('?theme=glacier&scheme=light').sky.phase, 'day');
  assert.equal(previewSky('?sky=dusk&scheme=light').sky.phase, 'dusk', '?sky wins');
  const w = previewSky('?weather=snow');
  assert.equal(w.sky, undefined); assert.equal(w.weather.weather, 'snow'); assert.equal(w.weather.intensity, 0.7);
  assert.equal(previewSky('?sky=bogus'), null);
  assert.deepEqual(skyForScheme('light'), skyFor('day'));
  assert.notEqual(skyKey(skyFor('day')), skyKey(skyFor('day', 'rain')));
});

test('the viewer location: validated, rounded to one decimal, with a time zone fallback', () => {
  assert.deepEqual(roundLocation({ lat: 37.7749, lon: -122.4194 }), { lat: 37.8, lon: -122.4 });
  assert.equal(roundLocation({ lat: 100, lon: 0 }), null);
  assert.equal(roundLocation(null), null);
  assert.equal(cleanLocation({ lat: null, lon: 5 }), null);
  assert.equal(cleanLocation({ lat: 0, lon: 0 }).lat, 0);
  assert.deepEqual(locationFromZone('America/Los_Angeles'), { lat: 37.77, lon: -122.42, city: 'San Francisco' });
  assert.deepEqual(locationFromZone('Europe/London'), { lat: 51.51, lon: -0.13, city: 'London' });
  assert.equal(locationFromZone('Mars/Olympus'), null);
  assert.equal(locationFromZone(undefined), null);
  assert.ok(Object.keys(ZONE_CITIES).length >= 20);
  for (const [zone, c] of Object.entries(ZONE_CITIES)) { assert.ok(cleanLocation(c), zone); assert.ok(c.city, zone); }
  for (const zone of Object.keys(ZONE_CITIES)) assert.doesNotThrow(() => Intl.DateTimeFormat('en', { timeZone: zone }), zone + ' is a real time zone');
});
