// A 24:00 week close: game days run midnight to midnight and keep their calendar date; the week ends as Friday ends.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { useCalendar, dayOf, weekOf, closeInstant } from '../../src/engine/weeks.js';
import { validateSettings } from '../../src/core/settings.js';
import { clockTime } from '../../src/admin/rulebook.js';

test('24:00: an instant belongs to its own calendar date, in winter and in summer time', () => {
  useCalendar({ timezone: 'Europe/London', weekClose: { day: 'friday', time: '24:00' } });
  assert.equal(dayOf('2026-12-05T18:54:00Z'), '2026-12-05', 'Saturday evening is Saturday, not Sunday');
  assert.equal(dayOf('2026-12-05T00:00:30Z'), '2026-12-05');
  assert.equal(dayOf('2026-12-05T23:59:59Z'), '2026-12-05');
  assert.equal(dayOf('2026-12-06T00:00:00Z'), '2026-12-05', 'the close itself ends its day');
  assert.equal(closeInstant('2026-12-11').toISOString(), '2026-12-12T00:00:00.000Z');
  assert.equal(closeInstant('2027-06-04').toISOString(), '2027-06-04T23:00:00.000Z', 'BST: midnight London is 23:00 UTC');
  assert.equal(dayOf('2027-06-04T23:30:00Z'), '2027-06-05', 'after midnight London in summer');
  assert.equal(dayOf('2027-03-28T01:30:00Z'), '2027-03-28', 'the spring-forward night');
  // The week includes all of Friday and closes on Friday's date.
  assert.equal(weekOf('2026-12-11T21:00:00Z'), '2026-12-11');
  assert.equal(weekOf('2026-12-12T00:30:00Z'), '2026-12-18');
  assert.equal(weekOf('2026-12-07T09:00:00Z'), '2026-12-11');
});

test('17:00 still names the day by the date it closes on', () => {
  useCalendar({ timezone: 'Europe/London', weekClose: { day: 'friday', time: '17:00' } });
  assert.equal(dayOf('2026-12-05T18:54:00Z'), '2026-12-06');
});

test('settings accept 24:00 and still refuse other out-of-range times; the rule book says midnight', () => {
  const check = (time) => { try { validateSettings({ 'company.weekClose': { day: 'friday', time } }); return null; } catch (error) { return error.fields?.['company.weekClose'] ?? error.message; } };
  assert.equal(check('24:00'), null);
  assert.equal(check('17:00'), null);
  for (const bad of ['24:01', '25:00', '24', '7:00']) assert.ok(check(bad), bad);
  assert.equal(clockTime('24:00'), 'midnight');
  assert.equal(clockTime('17:00'), '5 pm');
});
