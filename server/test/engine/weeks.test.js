import './helpers.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { weekOf, closeInstant, ledgerWeek, seasonOf, season, seasonWeeks, addWeeks, dayOf, weekOfDay } from '../../src/engine/weeks.js';

test('close is Friday 4pm Pacific in both summer and winter time', () => {
  assert.equal(closeInstant('2026-11-13').toISOString(), '2026-11-14T00:00:00.000Z');
  assert.equal(closeInstant('2026-10-30').toISOString(), '2026-10-30T23:00:00.000Z');
});

test('the boundary: exactly at the close is this week, one second later is next week', () => {
  assert.equal(weekOf('2026-11-14T00:00:00Z'), '2026-11-13');
  assert.equal(weekOf('2026-11-14T00:00:01Z'), '2026-11-20');
});

test('Saturday through Thursday belong to the coming Friday', () => {
  assert.equal(weekOf('2026-11-15T12:00:00Z'), '2026-11-20');
  assert.equal(weekOf('2026-11-19T12:00:00Z'), '2026-11-20');
  assert.equal(weekOf('2026-11-20T20:00:00Z'), '2026-11-20');
});

test('weeks hold across the DST change', () => {
  assert.equal(weekOf('2026-11-01T12:00:00Z'), '2026-11-06');
  assert.equal(weekOf('2027-03-14T12:00:00Z'), '2027-03-19');
  assert.equal(addWeeks('2026-10-30', 1), '2026-11-06');
});

test('late data lands in the open week, never a closed one', () => {
  assert.equal(ledgerWeek('2026-11-20T00:00:00Z', '2026-11-20T01:00:00Z'), '2026-11-20');
  assert.equal(ledgerWeek('2026-11-20T00:00:00Z', '2026-11-25T01:00:00Z'), '2026-11-27');
});

test('a PR merged just before the close still counts if it lands within the grace period', () => {
  assert.equal(ledgerWeek('2026-11-20T23:59:00Z', '2026-11-21T01:30:00Z'), '2026-11-20');
  assert.equal(ledgerWeek('2026-11-20T23:59:00Z', '2026-11-21T02:30:00Z'), '2026-11-27');
});

test('during the backfill, data keeps its real week', () => {
  assert.equal(ledgerWeek('2026-10-14T00:00:00Z', '2026-11-06T00:00:00Z'), '2026-10-16');
});

test('seasons: nothing before the first week, Season 1 runs to Dec 31, then quarterly', () => {
  assert.equal(seasonOf('2026-10-09'), null);
  assert.equal(seasonOf('2026-10-16').number, 1);
  assert.equal(seasonOf('2026-12-25').number, 1);
  assert.equal(seasonOf('2027-01-01').number, 2);
  assert.equal(seasonOf('2027-03-26').number, 2);
  assert.equal(seasonOf('2027-04-02').number, 3);
  assert.equal(seasonOf('2028-01-07').number, 6);
  assert.equal(season(2).end, '2027-03-31');
  assert.equal(season(3).end, '2027-06-30');
  assert.equal(season(5).end, '2027-12-31');
});

test('season weeks list every Friday close in the season', () => {
  assert.deepEqual(seasonWeeks(season(1)), ['2026-10-16', '2026-10-23', '2026-10-30', '2026-11-06', '2026-11-13', '2026-11-20', '2026-11-27', '2026-12-04', '2026-12-11', '2026-12-18', '2026-12-25']);
  const s2 = seasonWeeks(season(2));
  assert.equal(s2[0], '2027-01-01');
  assert.equal(s2.at(-1), '2027-03-26');
  assert.equal(s2.length, 13);
});

test('a day closes at 16:00 Pacific, weekends included, and a week is the 7 days to its Friday', () => {
  assert.equal(dayOf('2026-11-04T23:59:00Z'), '2026-11-04');
  assert.equal(dayOf('2026-11-05T00:01:00Z'), '2026-11-05');
  assert.equal(dayOf('2026-11-07T01:00:00Z'), '2026-11-07');
  assert.equal(dayOf('2026-11-08T20:00:00Z'), '2026-11-08');
  assert.equal(weekOfDay('2026-11-07'), '2026-11-13');
  assert.equal(weekOfDay('2026-11-13'), '2026-11-13');
  // The day closes at 16:00 Pacific whatever the offset: PST (UTC-8) in winter, PDT (UTC-7) in summer, and the 23 and 25 hour days between.
  assert.equal(dayOf('2026-11-02T00:00:00Z'), '2026-11-01'); // 16:00 PST, the day after the clocks went back
  assert.equal(dayOf('2026-11-02T00:01:00Z'), '2026-11-02');
  assert.equal(closeInstant('2026-10-31').toISOString(), '2026-10-31T23:00:00.000Z'); // 16:00 PDT, the day before they did
  assert.equal(dayOf('2026-07-01T23:00:00Z'), '2026-07-01'); // 16:00 PDT
  assert.equal(dayOf('2026-07-01T23:01:00Z'), '2026-07-02');
});
