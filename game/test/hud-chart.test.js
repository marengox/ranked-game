// The season LP chart's pure parts (src/hud/charts.js): the axes' extent, the rank gems, the colour key, a day's values.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chartScale, gemScale, floorGemsHTML, keyHTML, dayValue, seriesPoints, MIN_SPAN } from '../src/hud/charts.js';

const BANDS = [45, 70, 90, 110, 140, 165, 195].map((value, i) => ({ value, rank: i + 1, name: 'R' + (i + 1) }));
const ch = (over = {}) => ({ total: 77, closed: 29, lo: -4, hi: 300, bands: BANDS, series: [{ id: 'a', values: [0, 50, 128] }, { id: 'b', values: [0, 60, 185] }], ...over });

test('chartScale: the x axis is the days so far plus a little future, growing with the season, never past the season', () => {
  assert.equal(chartScale(ch({ closed: 29 })).days, 34);
  assert.equal(chartScale(ch({ closed: 60 })).days, 69);
  assert.ok(chartScale(ch({ closed: 60 })).days - 60 > chartScale(ch({ closed: 10 })).days - 10);
  assert.equal(chartScale(ch({ closed: 75 })).days, 77);
  assert.equal(chartScale(ch({ closed: 77 })).days, 77);
  assert.equal(chartScale(ch({ closed: 0, series: [] })).days, 4);
  assert.equal(chartScale(ch({ closed: 1, total: 1 })).days, 2);
});

test('chartScale: the y axis is fitted to the data and keeps the floors that fall in range', () => {
  const s = chartScale(ch({ series: [{ id: 'a', values: [120, 128] }, { id: 'b', values: [150, 185] }] }));
  assert.ok(s.lo <= 110 && s.lo > 90, 'down to the floor under the lowest value (110), not further: ' + s.lo);
  assert.ok(s.hi >= 195 && s.hi < 215, 'up past the next floor above (195) as it is near: ' + s.hi);
  assert.deepEqual(s.floors.map((b) => b.value), [110, 140, 165, 195]);
});

test('chartScale: a leader past the top floor has nothing above it, and the span never gets narrower than MIN_SPAN', () => {
  const top = chartScale(ch({ series: [{ id: 'a', values: [190, 209] }] }));
  assert.ok(top.hi > 209 && top.hi < 230);
  assert.equal(top.floors.at(-1).value, 195);
  const flat = chartScale(ch({ series: [{ id: 'a', values: [0, 0, 0] }] }));
  assert.ok(flat.hi - flat.lo >= MIN_SPAN);
  assert.ok(flat.lo < 0 && flat.hi > 0, 'all at 0: the data stays inside');
  assert.ok(chartScale(ch({ series: [], closed: 0 })).hi > chartScale(ch({ series: [], closed: 0 })).lo, 'no data at all still gives an axis');
});

test('chartScale: a far next floor is not dragged into view', () => {
  const s = chartScale(ch({ series: [{ id: 'a', values: [46, 50] }] }));
  assert.ok(s.hi < 70, 'Bronze at 70 is 20 above 50 and the data span is tiny: ' + s.hi);
});

test('gemScale: gems are drawn at 2x when the closest floors leave room for them, else 1x (whole-number scales only)', () => {
  const fl = (...v) => v.map((value, i) => ({ value, rank: i + 1, name: 'R' + (i + 1) }));
  assert.equal(gemScale(fl(110, 140, 165), 100, 200, 300), 2, '25 LP apart on 300px = 75px');
  assert.equal(gemScale(fl(110, 140, 165), 100, 200, 150), 2, '25 LP on 150px = 37px');
  assert.equal(gemScale(fl(110, 140, 165), 100, 200, 80), 1, '25 LP on 80px = 20px: too tight for a 22px gem');
  assert.equal(gemScale(fl(110), 100, 200, 10), 2, 'a single floor has no neighbour');
  assert.equal(gemScale([], 0, 10, 100), 2);
});

test('floorGemsHTML: one gem per floor (title = rank name, rank in data-rank), centred on its line at a whole pixel, no text', () => {
  const fl = [{ value: 110, rank: 3, name: 'Silver' }, { value: 140, rank: 4, name: 'Gold' }];
  const html = floorGemsHTML(fl, [100, 60.4], 1);
  assert.equal((html.match(/<svg /g) ?? []).length, 2);
  assert.match(html, /data-rank="3" title="Silver" style="top:95px"/);
  assert.match(html, /data-rank="4" title="Gold" style="top:55px"/, '60.4 - 5.5 rounds to a whole px');
  assert.match(html, /shape-rendering="crispEdges"/);
  assert.doesNotMatch(html.replace(/<svg[\s\S]*?<\/svg>/g, ''), />[A-Za-z]/, 'no text labels (SILV, GOLD...)');
  assert.match(floorGemsHTML(fl, [100, 60], 2), /top:89px/, '2x: centred on an 22px gem');
  assert.notEqual(floorGemsHTML([{ value: 1, rank: 3, name: 'x' }], [10], 1), floorGemsHTML([{ value: 1, rank: 6, name: 'x' }], [10], 1).replace('data-rank="6"', 'data-rank="3"'), 'each rank has its own gem colours');
});

test('keyHTML: a dot in the line colour and the name for each player, in series order; no LP figures', () => {
  const html = keyHTML({ series: [{ id: 'ada', name: 'Ada' }, { id: 'cleo', name: 'Cleo' }, { id: 'ben', name: 'Ben' }] });
  assert.deepEqual([...html.matchAll(/var\(--p-(\w+)\)/g)].map((m) => m[1]), ['ada', 'cleo', 'ben']);
  assert.deepEqual([...html.matchAll(/<\/i>([A-Z]+)</g)].map((m) => m[1]), ['ADA', 'CLEO', 'BEN']);
  assert.doesNotMatch(html, /\d/);
  assert.equal(keyHTML(undefined), '<span class="pc-key"></span>');
});

test('dayValue: LP and the day\'s net change (the server\'s, else the step from the day before), by day index and the series offset', () => {
  const sr = { values: [10, 14, 11.5], offset: 3, placing: [true, false, false] };
  assert.deepEqual(dayValue(sr, 3), { lp: 10, change: null, placing: true });
  assert.deepEqual(dayValue(sr, 4), { lp: 14, change: 4, placing: false });
  const d = dayValue(sr, 5); assert.equal(d.lp, 11.5); assert.equal(d.change, -2.5);
  assert.equal(dayValue({ ...sr, net: [0, 3.9, -2.4] }, 5).change, -2.4, 'the series\' own net wins');
  assert.equal(dayValue(sr, 2).lp, undefined, 'before the series starts');
  assert.equal(dayValue(sr, 2).change, null);
});

test('seriesPoints: the path when the series has one, else LP day to day from its offset', () => {
  assert.deepEqual(seriesPoints({ values: [10, 14], offset: 3 }), [[3, 10], [4, 14]]);
  assert.deepEqual(seriesPoints({ values: [10, 14], offset: 3, path: [[2, 9], [2.5, 9], [2.5, 12], [4, 14]] }), [[2, 9], [2.5, 9], [2.5, 12], [4, 14]]);
  assert.deepEqual(seriesPoints({ values: [10], path: [[0, 10]] }), [[0, 10]], 'a single point is not a path: the values stand');
});

test('chartScale: the y axis fits the path too (a step can top the day\'s close)', () => {
  const stepped = chartScale(ch({ series: [{ id: 'a', values: [100, 101], path: [[0, 100], [0.5, 60], [0.5, 150], [1, 101]] }] }));
  assert.ok(stepped.lo < 60 && stepped.hi > 150, `${stepped.lo}..${stepped.hi}`);
});
