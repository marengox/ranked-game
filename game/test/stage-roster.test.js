import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { derive } from '../src/data/derive.js';
import { stageRoster } from '../src/data/stage-roster.js';
import { sceneState } from '../src/data/scene-state.js';
import { ringLayout, RING } from '../src/env/combat.js';

const ids = (players) => players.map((p) => p.id);
const selected = (id) => ({ kind: 'player', id });

test('eight spotlight seats preserve standings order and reserve the viewer and inspected player', () => {
  const standings = Array.from({ length: 250 }, (_, i) => ({ id: `p${i}` }));
  const roster = (me, target) => ids(stageRoster(standings, { me, selected: target }));
  const top = ids(standings.slice(0, 8));
  assert.deepEqual(roster('p248', selected('p249')), [...top.slice(0, 6), 'p248', 'p249']);
  assert.deepEqual(roster('p248', selected('p240')), [...top.slice(0, 6), 'p240', 'p248']);
  assert.deepEqual(roster('p248', selected('p248')), [...top.slice(0, 7), 'p248']);
  assert.deepEqual(roster('absent', { kind: 'boss', id: 'p200' }), top);
  assert.deepEqual(stageRoster(standings.slice(0, 5)), standings.slice(0, 5));
});

test('1,500 players × 90 days stay available to the HUD/chart while only eight heroes reach the diorama', () => {
  const { board } = JSON.parse(readFileSync(new URL('../src/data/fixture.json', import.meta.url)));
  const dates = Array.from({ length: 90 }, (_, i) => new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0, 10));
  board.season.days = dates;
  board.players = Array.from({ length: 1500 }, (_, i) => ({ id: `p${i}`, name: `Player ${i}`, place: i + 1, rating: 1500 - i, rank: 0,
    days: dates.map((day, j) => ({ day, band: 0, lp: i + j })),
  }));
  const s = derive(board);
  assert.equal(s.ordered.length, 1500);
  assert.equal(s.chart.closed, 90);
  assert.equal(s.chart.hi, 1499 + 89 + 8);
  assert.equal(s.chart.series.length, 1500);
  assert.equal(s.chart.series.at(-1).values.length, 90);
  const state = sceneState(s, null, { me: 'p1498', selected: selected('p1499') });
  assert.deepEqual(state.players.map((p) => p.place), [1, 2, 3, 4, 5, 6, 1499, 1500]);
  assert.deepEqual(Object.keys(state.locations), ids(state.players));
  const changed = sceneState(s, null, { me: 'p1498', selected: selected('p1497') });
  assert.deepEqual(ids(changed.players), ['p0', 'p1', 'p2', 'p3', 'p4', 'p5', 'p1497', 'p1498']);
});

test('a direct 1,500-player layout keeps the exact podium and distinct, well-spaced guest plinths', () => {
  const places = Object.fromEntries(Array.from({ length: 1500 }, (_, i) => [`p${i}`, i + 1]).reverse());
  const locations = { p0: { lon: 5 }, p1: { lon: -40 }, p2: { lon: 60 } };
  const { plinths, angles, players } = ringLayout(locations, places);
  assert.deepEqual(plinths.slice(0, 3), ringLayout(locations, { p0: 1, p1: 2, p2: 3 }).plinths);
  assert.equal(plinths.length, 1500);
  assert.equal(players.length, 1500);
  assert.equal(Object.keys(angles).length, 1500);
  const guests = plinths.slice(3);
  for (const [i, p] of guests.entries()) {
    assert.equal(p.id, `p${i + 3}`);
    assert.ok(p.r >= RING.r + RING.chord);
    const q = guests[(i + 1) % guests.length];
    assert.ok(Math.hypot(p.x - q.x, p.z - q.z) >= RING.chord - 1e-8);
  }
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
