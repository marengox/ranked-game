import './helpers.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { goalMet, goalBeaten, seasonRaids, addMonths } from '../../src/engine/raids.js';
import { season } from '../../src/engine/weeks.js';

const row = (month, goal, extra = {}) => ({ month, goal, present: true, status: 'open', metric: null, target: null, direction: null, value: null, judged_at: 'x', hit_week: null, ...extra });

test('a measured goal is met by its number; an "at most" one only once the month is over', () => {
  const revenue = row('2026-11-01', 'r', { metric: 'revenue', target: 50000, direction: 'at_least' });
  assert.equal(goalMet({ ...revenue, value: 49999 }), false);
  assert.equal(goalMet({ ...revenue, value: 50000 }), true);
  const burn = row('2026-11-01', 'b', { metric: 'net_burn', target: 80000, direction: 'at_most', value: 60000 });
  assert.equal(goalMet(burn), false);
  assert.equal(goalMet(burn, { over: true }), true);
  assert.equal(goalBeaten(row('2026-11-01', 'x', { status: 'hit' })), true);
  assert.equal(addMonths('2026-12-01', 1), '2027-01-01');
});

test('the season shows each month\'s goals: live now, done once over, escaped if not beaten', () => {
  const rows = [
    row('2026-10-01', 'Old', { status: 'hit', hit_week: '2026-10-23' }),
    row('2026-10-01', 'Missed'),
    row('2026-11-01', '$50K revenue', { metric: 'revenue', target: 50000, direction: 'at_least', value: 32000 }),
    row('2026-11-01', 'Gone', { present: false }),
  ];
  const months = seasonRaids({ seasonInfo: season(1), rows, current: '2026-11-01', daysLeft: 23 });
  assert.deepEqual(months.map((m) => [m.month, m.state, m.beaten, m.total]), [['2026-10-01', 'done', 1, 2], ['2026-11-01', 'live', 0, 1], ['2026-12-01', 'upcoming', 0, 0]]);
  assert.deepEqual(months[0].goals.map((g) => g.state), ['beaten', 'escaped']);
  assert.equal(months[1].daysLeft, 23);
});
