import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { derive } from '../src/data/derive.js';
import { stageRoster, HERO_LIMIT } from '../src/data/stage-roster.js';
import { sceneState } from '../src/data/scene-state.js';
import { ringLayout, RING, RAID, raidSeats } from '../src/env/combat.js';

const ids = (players) => players.map((p) => p.id);
const selected = (id) => ({ kind: 'player', id });

test('the whole team reaches the stage up to HERO_LIMIT; past it the viewer and the inspected player keep their seats', () => {
  const standings = Array.from({ length: 250 }, (_, i) => ({ id: `p${i}` }));
  const roster = (me, target) => ids(stageRoster(standings, { me, selected: target }));
  const top = ids(standings.slice(0, HERO_LIMIT));
  assert.deepEqual(stageRoster(standings.slice(0, 44)), standings.slice(0, 44), 'a team of 44 all stand on the stage');
  assert.deepEqual(roster('p248', selected('p249')), [...top.slice(0, HERO_LIMIT - 2), 'p248', 'p249']);
  assert.deepEqual(roster('p248', selected('p248')), [...top.slice(0, HERO_LIMIT - 1), 'p248']);
  assert.deepEqual(roster('absent', { kind: 'boss', id: 'p200' }), top);
});

test('1,500 players × 90 days stay available to the HUD/chart while the stage takes HERO_LIMIT heroes', () => {
  const { board } = JSON.parse(readFileSync(new URL('../src/data/fixture.json', import.meta.url)));
  const dates = Array.from({ length: 90 }, (_, i) => new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0, 10));
  board.season.days = dates;
  board.players = Array.from({ length: 1500 }, (_, i) => ({ id: `p${i}`, name: `Player ${i}`, place: i + 1, rating: 1500 - i, rank: 0,
    days: dates.map((day, j) => ({ day, band: 0, lp: i + j })),
  }));
  const s = derive(board);
  assert.equal(s.ordered.length, 1500);
  assert.equal(s.chart.closed, 90);
  assert.equal(s.chart.series.length, 1500);
  const state = sceneState(s, null, { me: 'p1498', selected: selected('p1499') });
  assert.equal(state.players.length, HERO_LIMIT);
  assert.deepEqual(state.players.slice(-2).map((p) => p.place), [1499, 1500]);
  assert.deepEqual(Object.keys(state.locations), ids(state.players));
});

test('the raid: the podium is unchanged, everyone else is scattered on the ground all round the boss, never in one spot', () => {
  const n = 44, places = Object.fromEntries(Array.from({ length: n }, (_, i) => [`p${i}`, i + 1]).reverse());
  const locations = { p0: { lon: 5 }, p1: { lon: -40 }, p2: { lon: 60 } };
  const { plinths, players } = ringLayout(locations, places);
  assert.deepEqual(plinths.slice(0, 3), ringLayout(locations, { p0: 1, p1: 2, p2: 3 }).plinths);
  assert.equal(players.length, n);
  const raid = plinths.slice(3);
  for (const [i, p] of raid.entries()) {
    assert.equal(p.id, `p${i + 3}`);
    assert.equal(p.h, 0, 'on the ground');
    assert.ok(p.r >= RAID.min - 1e-9 && p.r <= RAID.max + 1e-9, 'on the floor, between the dais and the wall: ' + p.r);
    for (const q of plinths.slice(0, 3)) assert.ok(Math.hypot(p.x - q.x, p.z - q.z) >= RAID.plinth - 1e-9, 'off the podium plinths');
    for (const q of raid.slice(i + 1)) assert.ok(Math.hypot(p.x - q.x, p.z - q.z) >= 1.0, 'no two in one spot (a hero is about 1.1 across; a crowd bigger than the floor stands closer than RAID.gap)');
  }
  // all the way round: every quarter of the circle has people in it, and it is not a pattern of even steps
  const quarters = new Set(raid.map((p) => Math.floor((((p.angle % 360) + 360) % 360) / 90)));
  assert.equal(quarters.size, 4);
  const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;
  assert.ok(mean(raid.slice(0, 10).map((p) => p.r)) < mean(raid.slice(-10).map((p) => p.r)), 'better ranks stand nearer');
  // stable: a newcomer at the bottom moves nobody, and the same ids give the same spots
  const ids44 = raid.map((p) => p.id), before = raidSeats(ids44), after = raidSeats([...ids44, 'newcomer']);
  assert.deepEqual(after.slice(0, ids44.length), before);
  assert.deepEqual(raidSeats(ids44), before);
  // the environment's band and its props are respected
  const band = raidSeats(ids44.slice(0, 20), { min: 3.2, max: 7.0, avoid: [{ x: 5, z: 0 }] });
  for (const s of band) {
    assert.ok(s.r >= 3.2 - 1e-9 && s.r <= 7.0 + 1e-9);
    const rad = s.angle * Math.PI / 180;
    assert.ok(Math.hypot(s.r * Math.sin(rad) - 5, -s.r * Math.cos(rad)) >= RAID.plinth - 1e-9, 'off the obstacle');
  }
  assert.ok(Math.max(...band.map((s) => s.r)) - Math.min(...band.map((s) => s.r)) > 2, 'spread in and out, not one ring');
});

test('the season chart draws the top of the standings plus the viewer, and counts the rest', async () => {
  const { seasonChart, keyHTML, CHART_LINES } = await import('../src/hud/charts.js');
  const ch = { series: Array.from({ length: 24 }, (_, i) => ({ id: `p${i}`, name: `P${i}` })) };
  const out = seasonChart(ch, 'p20');
  assert.deepEqual(out.series.map((s) => s.id), ['p0', 'p1', 'p2', 'p3', 'p20']);
  assert.equal(out.hidden, 24 - CHART_LINES);
  assert.match(keyHTML(out), /pc-more[^>]*>\+19</);
  assert.equal(seasonChart(ch, 'absent').series.length, CHART_LINES);
  const small = seasonChart({ series: ch.series.slice(0, 3) }, 'p0');
  assert.equal(small.hidden, 0);
  assert.doesNotMatch(keyHTML(small), /pc-more/);
});
