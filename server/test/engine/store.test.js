import test from 'node:test';
import assert from 'node:assert/strict';
import { judgeWork } from '../../src/engine/judge-work.js';
import { testStore } from './helpers.js';
import { readBoard, readPlayerWeek, readAgentSummary } from '../../src/engine/view.js';

const CLEO = 'cleo@northwind.example', BEN = 'ben@northwind.example', ADA = 'ada@northwind.example';
const merged = (number, at, extra = {}) => ({ repo: 'northwind/bundle', number, player: 'cleo', author: 'cleo-northwind', title: `PR ${number}`, url: `https://x/${number}`, mergedAt: at, isRevert: false, reverts: null, ...extra });
const ruling = (size) => ({ size, summary: 'Does a thing.', reason: 'Because.', promptVersion: 'v1', model: 'm' });
const scoreOf = async (store, player, week) => (await store.weeklyScores()).find((s) => s.player === player && s.week === week)?.score ?? 0;

test('a ruling awards points once, in the week the PR merged', async (t) => {
  const { store } = await testStore(t, '2026-11-18T12:00:00Z');
  await store.upsertPr(merged(1, '2026-11-17T12:00:00Z'));
  assert.equal(await store.applyRuling('northwind/bundle', 1, ruling('M')), true);
  assert.equal(await store.applyRuling('northwind/bundle', 1, ruling('L')), false);
  assert.equal(await scoreOf(store, 'cleo', '2026-11-20'), 3);
});

test('a delayed judgment cannot award a reverted PR; a committed judgment is reversed only once', async (t) => {
  const at = '2026-11-18T12:00:00Z', repo = 'northwind/bundle';
  const { store } = await testStore(t, at);
  let entered, release;
  const judging = new Promise((r) => { entered = r; });
  const resume = new Promise((r) => { release = r; });
  const judge = { sizePr: async ({ number }) => {
    if (number === 1) { entered(); await resume; }
    return ruling('L');
  } };
  const github = { prDetails: async (_, number) => ({ number, title: 'Example change' }) };
  const run = (number) => judgeWork({ store, judge, github, target: { repo, number } });
  const revert = (number) => store.applyRevert(`${repo}#${number}`, { repo, number: 100 + number, mergedAt: at });
  for (const number of [1, 2, 3]) await store.upsertPr(merged(number, at));
  const pending = run(1);
  await judging;
  try {
    assert.equal(await revert(1), true);
    // Other judgments make progress while the first judge is still waiting.
    assert.equal((await run(2)).failed, 0);
    assert.equal(await revert(2), true);
    assert.equal((await run(3)).failed, 0);
  } finally { release(); }
  assert.equal((await pending).failed, 0);
  for (const number of [1, 2]) {
    assert.equal(await revert(number), false);
    assert.equal((await run(number)).judged, 0);
    assert.equal(await store.applyRuling(repo, number, ruling('L')), false);
  }
  const ledger = await store.ledgerRows();
  const entries = (number) => ledger.filter((r) => r.ref === `${repo}#${number}`).map((r) => [r.kind, r.points]);
  assert.deepEqual(entries(1), []);
  assert.deepEqual(entries(2), [['pr', 8], ['revert', -8]]);
  assert.deepEqual(entries(3), [['pr', 8]]);
});

test('a no-score ruling stays visible at zero', async (t) => {
  const { store } = await testStore(t, '2026-11-18T12:00:00Z');
  await store.upsertPr(merged(1, '2026-11-17T12:00:00Z'));
  await store.applyRuling('northwind/bundle', 1, ruling('none'));
  const { items } = await readPlayerWeek(store, 'cleo', '2026-11-20');
  assert.equal(items.length, 1);
  assert.equal(items[0].points, 0);
  assert.equal(items[0].type, 'none');
});

test('only a teammate can override, with a reason, and the change is logged', async (t) => {
  const { store } = await testStore(t, '2026-11-18T12:00:00Z');
  await store.upsertPr(merged(1, '2026-11-17T12:00:00Z'));
  await store.applyRuling('northwind/bundle', 1, ruling('S'));
  await assert.rejects(store.overridePr('northwind/bundle', 1, { size: 'L', reason: 'x', by: CLEO }), { status: 403 });
  await assert.rejects(store.overridePr('northwind/bundle', 1, { size: 'L', reason: ' ', by: BEN }), { status: 400 });
  await store.overridePr('northwind/bundle', 1, { size: 'L', reason: 'Bigger than it looks', by: BEN });
  assert.equal(await scoreOf(store, 'cleo', '2026-11-20'), 8);
  const pr = await store.getPr('northwind/bundle', 1);
  assert.equal(pr.size, 'L');
  assert.equal(pr.judge_size, 'S');
  const feedback = await store.listFeedback();
  assert.equal(feedback[0].to_value, 'L');
  assert.equal(feedback[0].from_value, 'S');
});

test('overriding after the week closed lands in the open week, and the closed week stays put', async (t) => {
  const { store, clock } = await testStore(t, '2026-11-18T12:00:00Z');
  await store.upsertPr(merged(1, '2026-11-17T12:00:00Z'));
  await store.applyRuling('northwind/bundle', 1, ruling('S'));
  clock.at = new Date('2026-11-24T12:00:00Z');
  await store.overridePr('northwind/bundle', 1, { size: 'M', reason: 'Bigger', by: BEN });
  assert.equal(await scoreOf(store, 'cleo', '2026-11-20'), 1);
  assert.equal(await scoreOf(store, 'cleo', '2026-11-27'), 2);
});

test('shipped: the author claims, a teammate confirms, and the points double', async (t) => {
  const { store } = await testStore(t, '2026-11-18T12:00:00Z');
  await store.upsertPr(merged(1, '2026-11-17T12:00:00Z'));
  await store.applyRuling('northwind/bundle', 1, ruling('M'));
  await assert.rejects(store.claimShipped('northwind/bundle', 1, BEN), { status: 409 });
  await assert.rejects(store.confirmShipped('northwind/bundle', 1, BEN), { status: 409 });
  await store.claimShipped('northwind/bundle', 1, CLEO);
  await assert.rejects(store.confirmShipped('northwind/bundle', 1, CLEO), { status: 403 });
  await store.confirmShipped('northwind/bundle', 1, BEN);
  await assert.rejects(store.confirmShipped('northwind/bundle', 1, ADA), { status: 409 });
  assert.equal(await scoreOf(store, 'cleo', '2026-11-20'), 6);
});

test('a no-score PR cannot be claimed as shipped', async (t) => {
  const { store } = await testStore(t, '2026-11-18T12:00:00Z');
  await store.upsertPr(merged(1, '2026-11-17T12:00:00Z'));
  await store.applyRuling('northwind/bundle', 1, ruling('none'));
  await assert.rejects(store.claimShipped('northwind/bundle', 1, CLEO), { status: 409 });
});

test('override on a shipped PR moves the bonus too', async (t) => {
  const { store } = await testStore(t, '2026-11-18T12:00:00Z');
  await store.upsertPr(merged(1, '2026-11-17T12:00:00Z'));
  await store.applyRuling('northwind/bundle', 1, ruling('M'));
  await store.claimShipped('northwind/bundle', 1, CLEO);
  await store.confirmShipped('northwind/bundle', 1, BEN);
  await store.overridePr('northwind/bundle', 1, { size: 'L', reason: 'Bigger', by: ADA });
  assert.equal(await scoreOf(store, 'cleo', '2026-11-20'), 16);
});

test('a revert takes back everything the PR earned, in the revert week, once', async (t) => {
  const { store, clock } = await testStore(t, '2026-11-18T12:00:00Z');
  await store.upsertPr(merged(1, '2026-11-17T12:00:00Z'));
  await store.applyRuling('northwind/bundle', 1, ruling('L'));
  await store.claimShipped('northwind/bundle', 1, CLEO);
  await store.confirmShipped('northwind/bundle', 1, BEN);
  clock.at = new Date('2026-11-24T12:00:00Z');
  const revert = { repo: 'northwind/bundle', number: 2, mergedAt: '2026-11-24T10:00:00Z' };
  assert.equal(await store.applyRevert('northwind/bundle#1', revert), true);
  assert.equal(await store.applyRevert('northwind/bundle#1', revert), false);
  assert.equal(await scoreOf(store, 'cleo', '2026-11-20'), 16);
  assert.equal(await scoreOf(store, 'cleo', '2026-11-27'), -16);
  await assert.rejects(store.overridePr('northwind/bundle', 1, { size: 'S', reason: 'x', by: BEN }), { status: 409 });
});

test('a PR reverted before it was judged is never judged and costs nothing', async (t) => {
  const { store } = await testStore(t, '2026-11-18T12:00:00Z');
  await store.upsertPr(merged(1, '2026-11-17T12:00:00Z'));
  await store.applyRevert('northwind/bundle#1', { repo: 'northwind/bundle', number: 2, mergedAt: '2026-11-18T10:00:00Z' });
  assert.equal((await store.unjudgedPrs(10)).length, 0);
  assert.equal(await scoreOf(store, 'cleo', '2026-11-20'), 0);
});

test('a prospect scores each stage once, whichever source saw it first', async (t) => {
  const { store } = await testStore(t, '2026-11-18T12:00:00Z');
  const row = { prospect: 'acme.com', stage: 'reply', at: '2026-11-17T12:00:00Z', source: 'email', ref: 't', title: 'Hi' };
  assert.equal(await store.recordAutomatic(row), true);
  assert.equal(await store.recordAutomatic({ ...row, at: '2026-11-18T12:00:00Z' }), false);
  assert.equal(await store.recordAutomatic({ ...row, stage: 'meeting' }), true);
  assert.equal(await scoreOf(store, 'ada', '2026-11-20'), 6);
});

test('qualified claims and automatic awards share a counterparty key', async (t) => {
  const { store } = await testStore(t, '2026-11-18T12:00:00Z');
  const claim = (prospect) => store.submitClaim({ prospect, stage: 'qualified', by: ADA });
  const qualify = (prospect) => store.recordAutomatic({ prospect, stage: 'qualified', at: '2026-11-17T12:00:00Z', source: 'drive', ref: `drive:${prospect}` });
  await claim('acme.com');
  await store.ruleClaim('acme.com', 'qualified', { verdict: 'met', reason: 'NDA', promptVersion: 'v', model: 'm' });
  assert.equal(await qualify('acme.com'), false);
  assert.equal(await qualify('other.com'), true);
  await assert.rejects(claim('other.com'), { status: 409 });
  await claim('third.com');
  await store.ruleClaim('third.com', 'qualified', { verdict: 'not_met', reason: 'Not yet', promptVersion: 'v', model: 'm' });
  assert.equal(await qualify('third.com'), true, 'a rejected claim does not block a later qualification');
  await assert.rejects(claim('third.com'), { status: 409 });
  assert.equal(await scoreOf(store, 'ada', '2026-11-20'), 45);
});

test('claims: Ada submits, the judge rules, a rejected claim can be resubmitted', async (t) => {
  const { store } = await testStore(t, '2026-11-18T12:00:00Z');
  await assert.rejects(store.submitClaim({ prospect: 'acme.com', stage: 'deal', by: CLEO }), { status: 403 });
  await assert.rejects(store.submitClaim({ prospect: 'acme.com', stage: 'reply', by: ADA }), { status: 400 });
  await store.submitClaim({ prospect: 'ACME.com', stage: 'deal', note: 'Signed', by: ADA });
  await assert.rejects(store.submitClaim({ prospect: 'acme.com', stage: 'deal', by: ADA }), { status: 409 });
  const verdict = { reason: 'Why', promptVersion: 'v', model: 'm' };
  await store.ruleClaim('acme.com', 'deal', { ...verdict, verdict: 'not_met' });
  assert.equal(await scoreOf(store, 'ada', '2026-11-20'), 0);
  await store.submitClaim({ prospect: 'acme.com', stage: 'deal', note: 'Now signed', by: ADA });
  assert.equal((await store.pendingClaims()).length, 1);
  await store.ruleClaim('acme.com', 'deal', { ...verdict, verdict: 'met' });
  assert.equal(await scoreOf(store, 'ada', '2026-11-20'), 50);
  await assert.rejects(store.submitClaim({ prospect: 'acme.com', stage: 'deal', by: ADA }), { status: 409 });
});

test('a teammate can overrule the judge on a claim, both ways', async (t) => {
  const { store } = await testStore(t, '2026-11-18T12:00:00Z');
  await store.submitClaim({ prospect: 'acme.com', stage: 'deal', by: ADA });
  await store.ruleClaim('acme.com', 'deal', { verdict: 'not_met', reason: 'No', promptVersion: 'v', model: 'm' });
  await assert.rejects(store.overrideClaim('acme.com', 'deal', { status: 'counted', reason: 'x', by: ADA }), { status: 403 });
  await store.overrideClaim('acme.com', 'deal', { status: 'counted', reason: 'I saw the LOI', by: BEN });
  assert.equal(await scoreOf(store, 'ada', '2026-11-20'), 50);
  store.now = () => new Date('2026-11-18T13:00:00Z');
  await store.overrideClaim('acme.com', 'deal', { status: 'rejected', reason: 'Fell through', by: CLEO });
  assert.equal(await scoreOf(store, 'ada', '2026-11-20'), 0);
  assert.equal((await store.listFeedback()).length, 2);
});

test('the board: closed weeks score from the very first week, the open week only shows points so far', async (t) => {
  const { store, clock } = await testStore(t, '2026-10-20T12:00:00Z');
  let n = 0;
  for (const at of ['2026-10-14T12:00:00Z', '2026-10-21T12:00:00Z', '2026-10-28T12:00:00Z', '2026-11-04T12:00:00Z']) {
    clock.at = new Date(at);
    n += 1;
    await store.upsertPr(merged(n, at));
    await store.applyRuling('northwind/bundle', n, ruling('M'));
  }
  clock.at = new Date('2026-11-12T12:00:00Z');
  await store.upsertPr(merged(10, '2026-11-12T12:00:00Z'));
  await store.applyRuling('northwind/bundle', 10, ruling('L'));
  clock.at = new Date('2026-11-16T12:00:00Z');
  await store.upsertPr(merged(11, '2026-11-16T12:00:00Z'));
  await store.applyRuling('northwind/bundle', 11, ruling('S'));
  const board = await readBoard(store, clock.at);
  assert.equal(board.season.number, 1);
  assert.equal(board.season.name, 'Season 1');
  assert.equal(board.lastClosed, '2026-11-13');
  const cleo = board.players.find((p) => p.id === 'cleo');
  assert.equal(cleo.weeks.length, 5);
  assert.equal(cleo.weeks[0].label, 1);
  assert.equal(cleo.last.score, 8);
  assert.equal(cleo.openScore, 1);
  // LP is as of the request: the open day (Monday 04:00 Pacific, closing 16:00) is the last row, with no close line yet.
  assert.equal(cleo.days.length, 38);
  assert.equal(cleo.days.at(-1).day, '2026-11-16');
  assert.equal(cleo.days.at(-1).open, true);
  assert.equal(cleo.today.day, '2026-11-16');
  assert.equal(cleo.days.find((d) => d.day === '2026-11-12').gain, 8); // an L PR adds 8 LP directly (pure points race)
  assert.ok(cleo.days.every((d) => !('points' in d) && !('usual' in d) && !('r' in d)));
  assert.ok(cleo.rating > 0);
  // The recent events, newest first: what each paid, with the PR's title and size but no points.
  assert.deepEqual(cleo.events.slice(0, 2).map((e) => [e.kind, e.ref, e.title, e.size]), [['pr', 'northwind/bundle#11', 'PR 11', 'S'], ['pr', 'northwind/bundle#10', 'PR 10', 'L']]);
  assert.ok(cleo.events.every((e) => e.lp > 0 && !('points' in e)));
  assert.equal(cleo.events.find((e) => e.ref === 'northwind/bundle#10').lp, 8);
  const ada = board.players.find((p) => p.id === 'ada');
  assert.equal(ada.last.zero, true);
  assert.equal(ada.rating, 0);
  assert.equal(board.players[0].id, 'cleo');
  assert.equal(board.season.weekNumber, 6);
  assert.equal(board.season.totalWeeks, 11);
});

test('before the first week closes the board still loads, with nobody scored', async (t) => {
  const { store, clock } = await testStore(t, '2026-10-12T12:00:00Z');
  const board = await readBoard(store, clock.at);
  assert.equal(board.lastClosed, null);
  assert.ok(board.players.every((p) => p.weeks.length === 0));
});

test('a raid win pays all three in the hit week', async (t) => {
  const { store, clock } = await testStore(t, '2026-11-18T12:00:00Z');
  await store.syncRaidGoals('2026-11-01', [{ text: 'A goal', status: 'hit' }]);
  await store.markGoalHit('2026-11-01', 'A goal', '2026-11-20');
  clock.at = new Date('2026-11-23T12:00:00Z');
  const board = await readBoard(store, clock.at);
  for (const p of board.players) assert.equal(p.last.raid, 100);
  for (const p of board.players) assert.equal(p.days.find((d) => d.day === '2026-11-20').raid, 100);
  assert.equal(board.players[0].last.lp, 100);
});

test('the agent summary names the week that closed, with highlights', async (t) => {
  const { store, clock } = await testStore(t, '2026-11-18T12:00:00Z');
  await store.upsertPr(merged(1, '2026-11-17T12:00:00Z'));
  await store.applyRuling('northwind/bundle', 1, ruling('L'));
  await store.submitClaim({ prospect: 'acme.com', stage: 'deal', by: ADA });
  await store.ruleClaim('acme.com', 'deal', { verdict: 'met', reason: 'Signed', promptVersion: 'v', model: 'm' });
  clock.at = new Date('2026-11-21T12:00:00Z');
  const summary = await readAgentSummary(store, clock.at);
  assert.equal(summary.week, '2026-11-20');
  assert.equal(summary.highlights.biggestPr.title, 'PR 1');
  assert.deepEqual(summary.highlights.deals, ['acme.com']);
  assert.equal(summary.standings[0].name, 'Ada');
});

test('a failed correction rolls back completely', async (t) => {
  const { store } = await testStore(t, '2026-11-18T12:00:00Z');
  await store.upsertPr(merged(1, '2026-11-17T12:00:00Z'));
  await store.applyRuling('northwind/bundle', 1, ruling('S'));
  const real = store.pool.tx;
  store.pool.tx = (work) => real((t) => work({ ...t, query: (text, args) => (/INSERT INTO ledger/.test(text) ? Promise.reject(new Error('disk full')) : t.query(text, args)) }));
  await assert.rejects(store.overridePr('northwind/bundle', 1, { size: 'L', reason: 'x', by: BEN }), /disk full/);
  store.pool.tx = real;
  assert.equal((await store.getPr('northwind/bundle', 1)).size, 'S');
  assert.equal((await store.listFeedback()).length, 0);
});

test('excluding a prospect takes back its points in the weeks they were earned, and undoing gives them back', async (t) => {
  const { store, clock } = await testStore(t, '2026-10-20T12:00:00Z');
  await store.recordAutomatic({ prospect: 'investor.vc', stage: 'meeting', at: '2026-10-20T12:00:00Z', source: 'calendar', ref: 'e', title: 'Intro' });
  await store.recordAutomatic({ prospect: 'investor.vc', stage: 'reply', at: '2026-10-20T12:00:00Z', source: 'email', ref: 't', title: 'Hi' });
  await store.recordAutomatic({ prospect: 'real.com', stage: 'meeting', at: '2026-10-20T12:00:00Z', source: 'calendar', ref: 'e', title: 'Demo' });
  assert.equal(await scoreOf(store, 'ada', '2026-10-23'), 11);
  clock.at = new Date('2026-11-05T12:00:00Z');
  await store.addExcluded('Investor.VC', 'Investor', CLEO);
  assert.equal(await scoreOf(store, 'ada', '2026-10-23'), 5);
  assert.deepEqual((await readPlayerWeek(store, 'ada', '2026-10-23')).items.map((i) => i.prospect), ['real.com']);
  assert.equal(await store.recordAutomatic({ prospect: 'investor.vc', stage: 'meeting', at: '2026-10-21T12:00:00Z', source: 'calendar', ref: 'e2', title: 'Again' }), false);
  await store.removeExcluded('investor.vc');
  assert.equal(await scoreOf(store, 'ada', '2026-10-23'), 11);
  clock.at = new Date('2026-11-05T13:00:00Z');
  await store.addExcluded('investor.vc', 'Investor', CLEO);
  assert.equal(await scoreOf(store, 'ada', '2026-10-23'), 5);
});

test('an excused week (retired): the store still holds it, one per season, and scoring ignores it', async (t) => {
  const { store, clock } = await testStore(t, '2026-11-16T12:00:00Z');
  await assert.rejects(store.excuseWeek({ player: 'ada', week: '2026-11-27', by: ADA }), (e) => e.status === 400);
  await assert.rejects(store.excuseWeek({ player: 'ada', week: '2026-11-19', by: ADA }), (e) => e.status === 400);
  await store.excuseWeek({ player: 'ada', week: '2026-10-23', reason: 'Holiday', by: ADA });
  await assert.rejects(store.excuseWeek({ player: 'ada', week: '2026-10-30', by: ADA }), (e) => e.status === 409);
  // Excusing is retired: an excused week stays in the data but scores as a quiet week like any other.
  const board = await readBoard(store, clock.at);
  const ada = board.players.find((p) => p.id === 'ada');
  assert.ok(!('excusedWeek' in ada));
  const row = ada.weeks.find((w) => w.week === '2026-10-23');
  assert.equal(row.zero, true);
  assert.ok(!('excused' in row));
  assert.ok(ada.days.filter((d) => d.day >= '2026-10-17' && d.day <= '2026-10-23').every((d) => d.gain === 0 && d.close === 0));
  await store.unexcuseWeek('ada');
  assert.equal((await store.excusedWeeks()).length, 0);
});

test('a candidate stored before launch carries no key: it counts once per company, never once per thread', async (t) => {
  const { store } = await testStore(t, '2026-11-12T12:00:00Z');
  const old = { prospect: 'acme.com', stage: 'reply', source: 'email', title: 'Re: pilot', perThread: true, player: 'ada' };
  assert.equal(await store.recordAutomatic({ ...old, at: '2026-11-10T10:00:00Z', ref: 't1' }), true);
  assert.equal(await store.recordAutomatic({ ...old, at: '2026-11-11T10:00:00Z', ref: 't2' }), false);
});

test('a prospect\'s history lists what earned points before a moment, without the event\'s own thread', async (t) => {
  const { store } = await testStore(t, '2026-11-12T12:00:00Z');
  await store.recordAutomatic({ prospect: 'northwind.io', stage: 'meeting', at: '2026-10-10T10:00:00Z', source: 'calendar', ref: 'm1', title: 'Intro call', player: 'ben' });
  // Thread t1 with Pat earned the outreach and the reply; t2 is with Kim; t3 earned nothing.
  await store.recordAutomatic({ prospect: 'northwind.io', stage: 'outreach', at: '2026-10-02T10:00:00Z', source: 'email', ref: 't1:outreach', title: 'Pilot', key: 'pat@northwind.io', player: 'ada' });
  await store.recordAutomatic({ prospect: 'northwind.io', stage: 'reply', at: '2026-10-12T10:00:00Z', source: 'email', ref: 't1', title: 'Re: pilot', key: 'pat@northwind.io', player: 'ada' });
  await store.recordAutomatic({ prospect: 'northwind.io', stage: 'reply', at: '2026-10-14T10:00:00Z', source: 'email', ref: 't2', title: 'Re: drawings', key: 'kim@northwind.io', player: 'ada' });
  await store.recordAutomatic({ prospect: 'northwind.io', stage: 'outreach', at: '2026-10-01T10:00:00Z', source: 'email', ref: 't3:outreach', title: 'Worth nothing', key: 'lee@northwind.io', player: 'ada', points: 0 });
  await store.recordAutomatic({ prospect: 'other.co', stage: 'deal', at: '2026-10-20T10:00:00Z', source: 'signed', ref: 'gmail:s1', title: 'Order form signed', player: 'ada' });
  const history = await store.prospectHistory({ parties: ['northwind.io', 'other.co', 'unknown.example'], before: '2026-10-13T00:00:00Z', ref: 'email:t1' });
  assert.deepEqual(Object.keys(history), ['northwind.io'], 'later events, other threads after the moment and unknown parties are absent');
  assert.deepEqual(history['northwind.io'].map((r) => [r.stage, r.title, r.player]), [['meeting', 'Intro call', 'ben']], 'not its own thread, and not a row that earned nothing');
  const all = await store.prospectHistory({ parties: ['northwind.io', 'other.co'] });
  assert.deepEqual(all['northwind.io'].map((r) => r.stage), ['reply', 'reply', 'meeting', 'outreach']); assert.equal(all['other.co'][0].stage, 'deal');
  // A signed notice's ref holds its own colon: its notice is still its own.
  assert.deepEqual(await store.prospectHistory({ parties: ['other.co'], ref: 'signed:gmail:s1' }), {});
  assert.deepEqual(await store.prospectHistory({ parties: [] }), {});
});
