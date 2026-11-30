// The ring round the boss (src/env/combat.js ringLayout): each hero at the angle of their longitude, the party turned as a whole so it reads from the camera.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ringLayout, ringAngles, ringRotation, ringScore, heroVisibility, PLINTH, RING } from '../src/env/combat.js';

const lon = (n) => ({ lat: 0, lon: n });
const IDS = { ben: 2, cleo: 1, ada: 3 }; // places
const LONDON = -0.1, SF = -122.4, TOKYO = 139.7;
const wrap180 = (a) => ((((a % 360) + 360) % 360) + 180) % 360 - 180;
const gap = (a, b) => Math.abs(wrap180(a - b)); // degrees between two bearings
const spot = (L, id) => L.plinths.find((p) => p.id === id);
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
// theta: degrees from the camera's side of the boss (0 = in front of it, 180 = right behind it)
const theta = (L, id) => wrap180(L.angles[id] - 180);
const sizes = { demo: { ben: lon(-0.1), cleo: lon(-0.1), ada: lon(SF) }, trio: { ben: lon(LONDON), cleo: lon(SF), ada: lon(TOKYO) }, us: { ben: lon(-74), cleo: lon(SF), ada: lon(LONDON) }, none: {}, one: { ben: lon(10) }, same: { ben: lon(5), cleo: lon(5), ada: lon(5) }, opposite: { ben: lon(0), cleo: lon(180), ada: null }, pair: { ben: lon(LONDON), cleo: lon(LONDON) } };

test('the same city stands close together, the other side of the world on the other side of the boss', () => {
  const L = ringLayout(sizes.demo, IDS);
  const pair = gap(L.angles.ben, L.angles.cleo), far = gap(L.angles.cleo, L.angles.ada);
  assert.ok(pair < 60, 'London x2: ' + pair + ' degrees apart, close');
  assert.ok(far > 90 && far > pair * 2, 'San Francisco is far from London: ' + far);
  assert.ok(dist(spot(L, 'ben'), spot(L, 'cleo')) < dist(spot(L, 'cleo'), spot(L, 'ada')), 'the London pair is nearer each other than to Ada');
  // opposite longitudes: opposite sides of the boss (the third, with no place yet, stands between them)
  const O = ringLayout(sizes.opposite, IDS);
  assert.ok(Math.abs(gap(O.angles.ben, O.angles.cleo) - 180) < 1e-6, 'longitudes 0 and 180 are 180 degrees apart: ' + gap(O.angles.ben, O.angles.cleo));
  const a = spot(O, 'ben'), b = spot(O, 'cleo'), c = O.boss;
  assert.ok(Math.abs((a.x - c.x) / a.r + (b.x - c.x) / b.r) < 0.15 && Math.abs((a.z - c.z) / a.r + (b.z - c.z) / b.r) < 0.15, 'they stand across the boss from one another');
  // the angle really is the longitude: a different spread keeps the differences
  const T = ringLayout(sizes.trio, IDS);
  assert.ok(Math.abs(wrap180(T.angles.cleo - T.angles.ben) - wrap180(SF - LONDON)) < 1e-6);
  assert.ok(Math.abs(wrap180(T.angles.ada - T.angles.ben) - wrap180(TOKYO - LONDON)) < 1e-6);
  // moving every longitude by the same amount changes nothing but who stands where the camera is: the ring turns as a whole
  const shifted = ringLayout(Object.fromEntries(Object.entries(sizes.trio).map(([k, v]) => [k, lon(v.lon + 40)])), IDS);
  assert.ok(Math.abs(wrap180(shifted.angles.cleo - shifted.angles.ben) - wrap180(T.angles.cleo - T.angles.ben)) < 1e-6);
});

test('plinths never overlap, whatever the places: one city is a tight arc, not a pile', () => {
  let seed = 7; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  const cases = [...Object.values(sizes)];
  for (let i = 0; i < 300; i++) cases.push(Object.fromEntries(['ben', 'cleo', 'ada'].map((id) => [id, rnd() < 0.2 ? null : lon(Math.round((rnd() * 360 - 180) / (rnd() < 0.4 ? 40 : 0.1)) * (rnd() < 0.4 ? 40 : 0.1))])));
  for (const loc of cases) for (const places of [IDS, { ben: 1, cleo: 3, ada: 2 }]) {
    const L = ringLayout(loc, places);
    for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) {
      const p = L.plinths[i], q = L.plinths[j];
      assert.ok(Math.abs(p.x - q.x) >= PLINTH.w + 0.05 || Math.abs(p.z - q.z) >= PLINTH.d + 0.05, JSON.stringify(loc) + ': plinths ' + (i + 1) + ' and ' + (j + 1) + ' overlap');
      assert.ok(dist(p, q) >= RING.chord - 1e-6, JSON.stringify(loc) + ': ' + dist(p, q));
    }
  }
});

test('1st place stands nearest the boss, the plinths keep their numerals and heights, and the spots are the plinth tops', () => {
  for (const loc of Object.values(sizes)) for (const places of [IDS, { ben: 3, cleo: 2, ada: 1 }]) {
    const L = ringLayout(loc, places, { x: 1, z: -2, boss: 0.7 });
    L.plinths.forEach((p, i) => {
      assert.equal(p.n, i + 1); assert.equal(p.h, PLINTH.heights[i]);
      assert.equal(places[p.id], i + 1, 'the plinth of place ' + (i + 1) + ' carries that place\'s player');
      assert.deepEqual(L.players[i], { x: p.x, y: p.h, z: p.z });
      assert.ok(Math.abs(dist(p, { x: 1, z: -2 }) - p.r) < 1e-9, 'on its ring round the boss');
    });
    assert.deepEqual(L.boss, { x: 1, y: 0.7, z: -2 }, 'the boss stands at the centre');
    const d = L.plinths.map((p) => dist(p, L.boss));
    assert.ok(d[0] < d[1] && d[0] < d[2], '1st is the nearest: ' + d.join(' '));
    assert.ok(Math.abs(d[1] - d[2]) < 1e-9, '2nd and 3rd on the same ring');
  }
});

test('the ring turns so that its biggest gap points at the camera, when that keeps every hero in view', () => {
  for (const name of ['demo', 'none']) {
    const L = ringLayout(sizes[name], IDS);
    const ids = Object.keys(L.angles).sort((a, b) => L.angles[a] - L.angles[b]);
    let size = -1, mid = 0;
    ids.forEach((id, k) => { const next = k + 1 < ids.length ? L.angles[ids[k + 1]] : L.angles[ids[0]] + 360, g = next - L.angles[id]; if (g > size) { size = g; mid = L.angles[id] + g / 2; } });
    const spread = ids.map((id) => ({ a: L.angles[id], r: spot(L, id).r })), score = ringScore(spread, 0);
    assert.ok(score >= RING.ok, name + ': everyone in view (' + score.toFixed(2) + ')');
    assert.ok(gap(mid, 180) <= 25, name + ': the biggest gap (' + size.toFixed(0) + ' degrees) is centred ' + gap(mid, 180).toFixed(1) + ' degrees off the camera');
    for (const id of ids) assert.ok(heroVisibility(theta(L, id), spot(L, id).r) >= RING.ok, name + ': ' + id + ' is hidden or hides the boss');
  }
});

test('when nobody can stay in view the rotation maximises the least visible hero (nothing better exists), and it is deterministic', () => {
  for (const name of ['trio', 'same', 'pair', 'demo', 'us', 'one', 'none']) {
    const spread = ringAngles(Object.entries(IDS).map(([id, place]) => ({ id, place, lon: sizes[name][id]?.lon ?? NaN })));
    const rot = ringRotation(spread), best = ringScore(spread, rot);
    // when a rotation keeps everyone in view the biggest-gap rule picks among them (the nearest to the gap pointing at the camera); when none does, the best view wins
    const sorted = [...spread].sort((x, y) => x.a - y.a);
    let size = -1, mid = 0;
    sorted.forEach((s, k) => { const next = k + 1 < sorted.length ? sorted[k + 1].a : sorted[0].a + 360, g = next - s.a; if (g > size + 1e-9) { size = g; mid = s.a + g / 2; } });
    const off = (r) => Math.abs(wrap180(r - (180 - mid)));
    if (best < RING.ok) { for (let r = 0; r < 360; r++) assert.ok(ringScore(spread, r) <= best + 0.0101, name + ': rotation ' + r + ' scores ' + ringScore(spread, r) + ' > ' + best); }
    else for (let r = 0; r < 360; r++) if (ringScore(spread, r) >= RING.ok) assert.ok(off(r) >= off(rot) - 1e-9, name + ': rotation ' + r + ' is closer to the gap rule');
    assert.deepEqual(ringLayout(sizes[name], IDS), ringLayout(sizes[name], IDS));
  }
  // an even three-city spread cannot have everyone at the sides, but nobody stands right behind the boss or right in front of it
  const L = ringLayout(sizes.trio, IDS);
  for (const id of ['ben', 'cleo', 'ada']) assert.ok(heroVisibility(theta(L, id), spot(L, id).r) > 0.6, id + ' ' + theta(L, id));
  // the visibility itself: hidden behind the boss, hiding it in front, best at the sides and the back corners
  assert.ok(heroVisibility(180) < 0.1 && heroVisibility(0) < 0.1);
  assert.ok(heroVisibility(110) > 0.95 && heroVisibility(-110) > 0.95 && heroVisibility(90) > 0.95);
  assert.ok(heroVisibility(60) < heroVisibility(110), 'the front corners show the back');
});

test('players with no place yet: evenly in the biggest gap, on the flank and the far side of the one placed hero, or all of them against the first', () => {
  // two in London, one unplaced: it stands across the boss from them
  const A = ringLayout({ ben: lon(LONDON), cleo: lon(LONDON) }, IDS);
  const pair = (A.angles.ben + A.angles.cleo) / 2;
  assert.ok(gap(A.angles.ada, pair + 180) < 1, 'the unplaced hero is on the far side from London: ' + gap(A.angles.ada, pair + 180));
  // one placed: one of the others takes its flank, the other the far side
  const B = ringLayout({ cleo: lon(20) }, IDS);
  const near = gap(B.angles.cleo, B.angles.ben) < gap(B.angles.cleo, B.angles.ada) ? 'ben' : 'ada', farOne = near === 'ben' ? 'ada' : 'ben';
  assert.ok(Math.abs(gap(B.angles.cleo, B.angles[near]) - RING.next) < 1e-6 || gap(B.angles.cleo, B.angles[near]) >= RING.next - 1e-6, 'a neighbour at its flank');
  assert.ok(gap(B.angles.cleo, B.angles[farOne]) > 120, 'the other across the boss');
  // nobody placed: three different angles, spaced, deterministic, and the same as one placed hero with the others unplaced
  const N = ringLayout({}, IDS), N2 = ringLayout({ ben: null, cleo: undefined }, IDS);
  assert.deepEqual(N, N2);
  assert.equal(new Set(Object.values(N.angles).map((a) => a.toFixed(3))).size, 3);
  // a hero without a place and the board's places can be missing or repeated: everybody still gets their own plinth
  const M = ringLayout({}, { ben: 1, cleo: 1, ada: undefined });
  assert.deepEqual(M.plinths.map((p) => p.n), [1, 2, 3]);
  assert.deepEqual(new Set(M.plinths.map((p) => p.id)), new Set(['ben', 'cleo', 'ada']));
  // fewer than three players: the missing places keep a plinth for the environment's third spot
  const F = ringLayout({ ben: lon(10) }, { ben: 1 });
  assert.equal(F.plinths.length, 3); assert.equal(F.players.length, 3); assert.ok(F.plinths.every((p) => Number.isFinite(p.x) && Number.isFinite(p.z)));
  // bad coordinates are ignored
  const bad = ringLayout({ ben: { lat: 'x', lon: NaN }, cleo: null, ada: undefined }, IDS);
  assert.deepEqual(bad, N);
});
