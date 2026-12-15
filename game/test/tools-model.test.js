// The in-game tools' model: weeks, the repo groups, Ada's heatmap, and who may do what (src/hud/tools/model.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import fixture from '../src/data/fixture.json' with { type: 'json' };
import * as M from '../src/hud/tools/model.js';

const board = fixture.board;
const cleo = M.playerOf(board, 'cleo'), ada = M.playerOf(board, 'ada');

test('weeks: newest first, the open week on top, stepping stays inside the list', () => {
  const options = M.weekOptions(cleo, board);
  assert.equal(options[0], board.openWeek);
  assert.equal(options.length, cleo.weeks.length + 1);
  assert.equal(options[1], cleo.weeks.at(-1).week);
  assert.equal(M.weekLabel(cleo, board, board.openWeek), 'This week');
  assert.equal(M.weekLabel(cleo, board, options[1]), `Week ${cleo.weeks.at(-1).label}`);
  assert.equal(M.stepWeek(cleo, board, options[0], -1), options[0], 'no week later than the open one');
  assert.equal(M.stepWeek(cleo, board, options[0], 1), options[1]);
  assert.equal(M.stepWeek(cleo, board, options.at(-1), 1), options.at(-1), 'nor earlier than the first');
});

test('weekSummary says what LP did over a week: tasks, the close lines and net, never points', () => {
  const row = cleo.weeks.at(-1);
  const s = M.weekSummary(cleo, board, row.week);
  assert.match(s.text, /^[+−±][\d.]+ from tasks · [+−±][\d.]+ at the close( · raid \+[\d.]+)? · net [+−±][\d.]+$/);
  assert.doesNotMatch(s.text, /point/i);
  assert.equal(s.value, `${Math.round(row.lp)} LP`);
  const w = M.weekLp(cleo, board, row.week);
  assert.ok(Math.abs(w.gain + w.close + w.raid - w.net) < 0.3, 'tasks, the close lines and a raid win make the net (rounded rows)');
  assert.equal(w.raid, row.raid, 'the week row\'s own raid figure');
  const open = M.weekSummary(cleo, board, board.openWeek);
  assert.match(open.text, /so far$/);
  assert.equal(open.value, `${Math.round(cleo.rating)} LP`);
  // a board from before Model F has only the net
  const old = { ...cleo, days: cleo.days.map(({ gain, close, change, ...d }) => ({ ...d, delta: 1, raid: 0 })) }; // a board from before Model F: delta only
  assert.equal(M.weekSummary(old, board, row.week).text, 'net +7.0');
});

test('lpOfItem: an item earns the LP of its event (by ref), lpCell dashes what is not known, sumLp ignores the unknown', () => {
  const p = { events: [{ ref: 'a/b#7', lp: 6.7 }, { ref: 'x.example:deal', lp: 19.6 }] };
  assert.equal(M.lpOfItem(p, { kind: 'pr', repo: 'a/b', number: 7 }), 6.7);
  assert.equal(M.lpOfItem(p, { kind: 'outreach', prospect: 'x.example', stage: 'deal' }), 19.6);
  assert.equal(M.lpOfItem(p, { ref: 'a/b#7', lp: 5 }), 5, 'the server\'s own lp wins');
  assert.equal(M.lpOfItem(p, { kind: 'pr', repo: 'a/b', number: 8 }), null);
  assert.deepEqual([M.lpCell(6.74), M.lpCell(null), M.lpCell(-1.25)], ['+6.7', '–', '−1.3']);
  assert.equal(M.sumLp([null, null]), null);
  assert.equal(M.sumLp([1, null, 2.5]), 3.5);
});

test('repoGroups: points and size mix per repo, direct commits and waiting PRs counted, biggest first', () => {
  const data = {
    items: [
      { kind: 'pr', repo: 'a/x', number: 1, type: 'L', points: 8 }, { kind: 'pr', repo: 'a/x', number: -2, type: 'S', points: 1 },
      { kind: 'ship', repo: 'a/x', number: 1, type: 'Shipped', points: 8 }, { kind: 'pr', repo: 'a/y', number: 3, type: 'M', points: 3 },
    ],
    waiting: [{ repo: 'a/y', number: 4, title: 'w' }, { repo: 'a/z', number: 5, title: 'v' }],
  };
  const groups = M.repoGroups(data);
  assert.deepEqual(groups.map((g) => [g.repo, g.points, g.prs, g.direct, g.waiting.length]), [['a/x', 17, 2, 1, 0], ['a/y', 3, 1, 0, 1], ['a/z', 0, 0, 0, 1]]);
  assert.deepEqual(groups[0].sizes, { L: 8, M: 0, S: 1 }, 'the ship bonus is not part of the size mix');
  assert.equal(M.repoWhat(groups[0]), '1 PR · 1 from direct commits');
  assert.equal(M.repoWhat(groups[1]), '1 PR · 1 with the judge');
});

test('weekBreakdown: items and points per size, shipped and reverted, the judge queue; a ship bonus is not a piece of work', () => {
  const data = {
    items: [
      { kind: 'pr', type: 'L', points: 8, shipConfirmed: true }, { kind: 'pr', type: 'M', points: 3 },
      { kind: 'pr', type: 'S', points: 1, reverted: true }, { kind: 'ship', type: 'Shipped', points: 8 },
    ],
    waiting: [{ repo: 'a/y', number: 4 }],
  };
  assert.deepEqual(M.weekBreakdown(data), { sizes: { L: { n: 1, points: 8 }, M: { n: 1, points: 3 }, S: { n: 1, points: 1 } }, shipped: 1, reverted: 1, waiting: 1 });
  assert.deepEqual(M.weekBreakdown({}).sizes.L, { n: 0, points: 0 });
});

test("weekStages: Ada's items per stage; a taken-back one costs points but does not count", () => {
  const t = M.weekStages([{ stage: 'reply', points: 1 }, { stage: 'reply', points: 1 }, { stage: 'deal', points: 20 }, { stage: 'deal', points: -20 }, { stage: 'other', points: 5 }]);
  assert.deepEqual(t.reply, { n: 2, points: 2 });
  assert.deepEqual(t.deal, { n: 1, points: 0 });
  assert.deepEqual(t.meeting, { n: 0, points: 0 });
});

test('weekStages does not count rejected qualifications that have been reversed', () => {
  const t = M.weekStages([
    { stage: 'qualified', status: 'counted', points: 10 },
    { stage: 'qualified', status: 'rejected', points: 10 },
    { stage: 'qualified', status: 'rejected', points: -10 },
  ]);
  assert.deepEqual(t.qualified, { n: 1, points: 10 });
});

test("Ada's season: totals per stage, and one heat column per week of the season", () => {
  const totals = M.stageTotals({ stages: { w1: { reply: { n: 2, points: 2 }, meeting: { n: 1, points: 5 } }, w2: { reply: { n: 1, points: 1 } } } });
  assert.deepEqual(totals.reply, { n: 3, points: 3 });
  assert.deepEqual(totals.meeting, { n: 1, points: 5 });
  assert.deepEqual(totals.deal, { n: 0, points: 0 });
  const cols = M.heatColumns(ada, board);
  assert.equal(cols.length, board.season.totalWeeks);
  assert.equal(cols.filter((c) => c.open).length, 1);
  assert.equal(cols.filter((c) => c.future).length, board.season.totalWeeks - ada.weeks.length - 1);
  assert.equal(M.heatLevel(0, 5), 0);
  assert.equal(M.heatLevel(5, 5), 1);
});

test('splitWork: PR rows and outreach rows are told apart by what they are, whoever did them; kinds lists what there is', () => {
  const pr = { kind: 'pr', repo: 'a/x', number: 1, points: 3 }, ship = { kind: 'ship', repo: 'a/x', number: 1, points: 8 };
  const out = { kind: 'outreach', prospect: 'a.example', stage: 'reply', points: 1 }, back = { kind: 'outreach-reversal', prospect: 'a.example', stage: 'reply', points: -1 };
  const both = M.splitWork({ items: [pr, ship, out, back], waiting: [] });
  assert.deepEqual(both.pr.items, [pr, ship]);
  assert.deepEqual(both.outreach.items, [out, back]);
  assert.deepEqual(both.kinds, ['pr', 'outreach']);
  assert.deepEqual(M.splitWork({ items: [out] }).kinds, ['outreach']);
  assert.deepEqual(M.splitWork({ items: [], waiting: [{ repo: 'a/y', number: 4 }] }).kinds, ['pr'], 'a PR with the judge is PR work');
  assert.deepEqual(M.splitWork({ items: [] }).kinds, []);
  assert.deepEqual(M.splitWork(null).kinds, []);
});

test('workKind: explicit empty kinds remain selected; defaults use available work, then PRs', () => {
  const both = { kinds: ['pr', 'outreach'] }, one = { kinds: ['outreach'] };
  assert.equal(M.workKind(both, undefined), 'pr');
  assert.equal(M.workKind(both, 'outreach'), 'outreach');
  assert.equal(M.workKind(one, undefined), 'outreach');
  assert.equal(M.workKind(one, 'pr'), 'pr');
  assert.equal(M.workKind({ kinds: ['pr'] }, 'outreach'), 'outreach');
  assert.equal(M.workKind({ kinds: [] }, 'outreach'), 'outreach');
  assert.equal(M.workKind({ kinds: [] }, undefined), 'pr');
  assert.equal(M.workKind({ kinds: [] }, 'pr'), 'pr');
});

test('the tools are read only: no control, no permission helper, no tab for what retired or the backend decides', () => {
  assert.equal(M.can, undefined, 'there is no "who may do what" any more');
  for (const gone of ['shipsOf', 'waitingOnMe', 'excusableWeeks', 'emailOf', 'lastSync', 'sizeChoices', 'CLAIM_STAGES', 'RULINGS', 'SIZES']) assert.equal(M[gone], undefined, gone);
  assert.deepEqual(M.TABS.map(([id]) => id), ['weeks', 'history', 'work']);
});

test('small helpers: safe links', () => {
  assert.equal(M.safeUrl('javascript:alert(1)'), null);
  assert.equal(M.safeUrl('https://github.com/a/b/pull/1'), 'https://github.com/a/b/pull/1');
});

test('repoLabel shortens only the home org and preserves other owners', () => {
  const home = M.homeOrg(['northwind/api', 'northwind/app', 'other/api']);
  assert.equal(home, 'northwind');
  assert.equal(M.repoLabel('northwind/api', home), 'api');
  assert.equal(M.repoLabel('northwind/app', home), 'app');
  assert.equal(M.repoLabel('other/api', home), 'other/api');
  assert.equal(M.repoLabel('northwind/api'), 'northwind/api');
  assert.equal(M.homeOrg([]), null);
});
