import assert from 'node:assert/strict';
import test from 'node:test';
import { addGoal, addSeason, seasonsState, updateGoal } from '../../src/api/seasons.js';
import { readBoard } from '../../src/engine/view.js';
import { testStore } from '../engine/helpers.js';

test('monthly goals need one overlapping day, not a season at either end of the month', async (t) => {
  const { db, store, clock } = await testStore(t, '2027-04-14T18:00:00Z', { seasons: [] });
  await addSeason(db, { name: 'Spring', start: '2027-04-09', end: '2027-04-23' });
  await addGoal(db, { month: '2027-04', title: 'Team milestone' });
  assert.deepEqual((await seasonsState(db)).goals.map((g) => g.title), ['Team milestone']);
  await updateGoal(db, '2027-04', 'Team milestone', { title: 'Spring milestone' });
  assert.deepEqual((await readBoard(store, clock.at)).raid.goals.map((g) => g.goal), ['Spring milestone']);
  await assert.rejects(addGoal(db, { month: '2027-05', title: 'Uncovered' }), /not in any season/);
  await addSeason(db, { name: 'Bridge', start: '2027-04-30', end: '2027-05-01' });
  await addGoal(db, { month: '2027-05', title: 'One overlapping day' });
  await assert.rejects(addGoal(db, { month: '2027-04', title: 'Spring milestone' }), /already has this goal/);
  await addGoal(db, { month: '2027-07', title: 'Automatic quarter' });
  assert.deepEqual((await seasonsState(db)).goals.map((g) => g.month).sort(), ['2027-04', '2027-05', '2027-07']);
});
