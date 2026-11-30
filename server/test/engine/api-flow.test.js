import test from 'node:test';
import assert from 'node:assert/strict';
import { testStore, legacyEvaluator, legacyJudge } from './helpers.js';
import { featureNumber } from '../../src/engine/store.js';
import { judgePrs } from '../../src/engine/judge-work.js';
const at = '2026-11-17T12:00:00Z';
const pr = (number, extra = {}) => ({ repo: 'example/project', number, player: 'cleo', author: 'example', title: 'Synthetic feature', url: 'https://example.test/pr', mergedAt: at, isRevert: false, reverts: null, ...extra });
function api({ relevant = true, tier = 'small' } = {}) {
  const calls = [];
  // The gate is the API (Decisions); every judge call, the scorer included, is the Codex judge (a runner).
  const client = async (path, body) => {
    calls.push({ path, body });
    return { answers: body.questions.map((q) => q.type === 'predicate' ? { name: q.name, type: q.type, probability: relevant ? 0.95 : 0.1 } : { name: q.name, type: q.type, choice: relevant ? 'customer' : 'not_relevant', probabilities: [], confidence: 0.9 }) };
  };
  const run = async ({ schema, model, effort }) => {
    calls.push({ path: 'judge', model, effort });
    const properties = schema.properties;
    return properties.tier ? { tier, rationale: 'Synthetic impact' } : properties.features ? { features: [{ title: 'Feature', commits: [1], size: 'M', summary: 'Feature', reason: 'Work' }] } : { stage: 'deal', counterparty: 'Example Customer', reason: 'Signed' };
  };
  return { calls, judge: legacyJudge({ run, evaluator: legacyEvaluator({ client, run }) }) };
}
test('API PR flow is gate then scorer then tier points; overlap never rejudges', async (t) => {
  const { store } = await testStore(t, at), { calls, judge } = api();
  await store.upsertPr(pr(1));
  const github = { prDetails: async () => ({ title: 'Feature', body: 'For a customer', files: [{ filename: 'main.js', additions: 3 }] }) };
  assert.deepEqual(await judgePrs({ store, github, judge }), { judged: 1, failed: 0 });
  assert.deepEqual(calls.map((c) => c.path), ['decisions', 'judge']);
  assert.equal((await store.ledgerRows())[0].points, 3);
  assert.equal((await store.getVerdict('pr', 'example/project#1')).tier, 'small');
  await judgePrs({ store, github, judge }); assert.equal(calls.length, 2);
});
test('no API evaluator keeps the original Codex-compatible ruling flow', async (t) => {
  const { store } = await testStore(t, at); await store.upsertPr(pr(2));
  const seen = [];
  const judge = legacyJudge({ run: async (input) => { seen.push(input); return { size: 'L', summary: 'Legacy', reason: 'Legacy' }; } });
  await judgePrs({ store, github: { prDetails: async () => ({ repo: 'example/project', title: 'Feature', body: '', author: 'example', files: [] }) }, judge });
  assert.match(seen[0].prompt, /^\[pr-judge\]/); assert.equal((await store.ledgerRows())[0].points, 8);
  assert.equal((await store.query('SELECT * FROM verdicts')).rows.length, 0);
});
test('each direct feature gets a gate, tier score and verdict', async (t) => {
  const { store } = await testStore(t, at), { judge, calls } = api({ tier: 'significant' });
  await store.upsertPr(pr(-10, { commits: ['sha1'] }));
  await judgePrs({ store, judge, github: { commitDetails: async () => ({ repo: 'example/project', author: 'example', perCommit: [{ sha: 'sha1', message: 'Feature', files: [] }] }) } });
  assert.deepEqual(calls.map((c) => c.path), ['judge', 'decisions', 'judge']); // the split, the gate, the score
  assert.equal((await store.ledgerRows())[0].points, 8);
  assert.equal((await store.getVerdict('direct', `example/project#${featureNumber(-10, 0)}`)).tier, 'significant');
});
// The outreach half of this test (durable candidates across source windows) moves with the Gmail connector (wave 2).
test('API usage limit costs no PR attempts', async (t) => {
  const { store } = await testStore(t, at); await store.upsertPr(pr(3));
  const judge = { evaluator: { evaluate: async () => { throw Object.assign(new Error('usage limit'), { transient: true }); } } };
  const result = await judgePrs({ store, judge, github: { prDetails: async () => ({ title: 'Feature' }) } });
  assert.equal(result.waiting, 'usage limit'); assert.equal((await store.getPr('example/project', 3)).judge_attempts, 0);
});
test('scorer usage limit saves the gate and resumes only the score on retry', async (t) => {
  const { store } = await testStore(t, at); await store.upsertPr(pr(4));
  const paths = []; let limited = true;
  const client = async (path) => { paths.push(path); return { answers: [{ type: 'predicate', name: 'real', probability: 0.9 }] }; };
  const run = async () => {
    paths.push('judge');
    if (limited) throw Object.assign(new Error('Judge hit its usage limit'), { transient: true });
    return { tier: 'major', rationale: 'Large real impact' };
  };
  const judge = { evaluator: legacyEvaluator({ client, run }) }, github = { prDetails: async () => ({ title: 'Big feature' }) };
  assert.equal((await judgePrs({ store, judge, github })).waiting, 'Judge hit its usage limit');
  assert.equal((await store.getVerdict('pr', 'example/project#4')).scorePending, true);
  limited = false;
  assert.equal((await judgePrs({ store, judge, github })).judged, 1);
  assert.deepEqual(paths, ['decisions', 'judge', 'judge']); // the gate once, the score retried on the Codex judge
  const verdict = await store.getVerdict('pr', 'example/project#4');
  assert.equal(verdict.scorePending, false); assert.equal(verdict.points, 15);
  assert.equal((await store.getPr('example/project', 4)).size, 'L');
  const { readPlayerWeek, readBoard } = await import('../../src/engine/view.js');
  const item = (await readPlayerWeek(store, 'cleo', '2026-11-20')).items[0];
  assert.equal(item.tier, 'major'); assert.equal(item.tierLabel, 'Major');
  const board = await readBoard(store, new Date(at));
  const event = board.players.find((p) => p.id === 'cleo').events.find((e) => e.ref === 'example/project#4');
  assert.equal(event.tier, 'major'); assert.equal(event.tierLabel, 'Major');
  await store.applyRevert('example/project#4', { repo: 'example/project', number: 5, mergedAt: at });
  assert.equal((await store.ledgerRows()).find((row) => row.kind === 'revert').points, -15);
});
test('a direct-feature scoring retry reuses the original split and gate evidence', async (t) => {
  const { store } = await testStore(t, at); await store.upsertPr(pr(-20, { commits: ['sha1'] }));
  let splits = 0, gates = 0, limited = true;
  const evaluator = legacyEvaluator({
    client: async () => { gates++; return { answers: [{ type: 'predicate', name: 'real', probability: 0.9 }] }; },
    run: async () => { if (limited) throw Object.assign(new Error('Judge hit its usage limit'), { transient: true }); return { tier: 'moderate', rationale: 'Real work' }; },
  });
  const judge = { evaluator, splitDirect: async () => { splits++; return { features: [{ title: 'Original feature', commits: ['sha1'], size: 'S', summary: 'Original', reason: 'Synthetic' }], model: 'fake', promptVersion: 'v1' }; } };
  const github = { commitDetails: async () => ({ repo: 'example/project', perCommit: [{ sha: 'sha1', message: 'Feature', files: [] }] }) };
  assert.equal((await judgePrs({ store, judge, github })).waiting, 'Judge hit its usage limit');
  limited = false;
  assert.equal((await judgePrs({ store, judge, github })).judged, 1);
  assert.equal(splits, 1); assert.equal(gates, 1);
  const ref = `example/project#${featureNumber(-20, 0)}`;
  assert.equal((await store.getVerdict('direct', ref)).evidence.title, 'Original feature');
  assert.equal((await store.ledgerRows())[0].points, 5);
  assert.equal((await store.getPr('example/project', featureNumber(-20, 0))).size, 'M');
});
