import test from 'node:test';
import assert from 'node:assert/strict';
import { testStore } from './helpers.js';
import { createEvaluator } from '../../src/engine/relevance.js';
import { createJudge } from '../../src/engine/judge.js';
import { featureNumber } from '../../src/engine/store.js';
import { judgePrs } from '../../src/engine/judge-work.js';
import { syncOutreach, syncSignals } from '../../src/engine/sync.js';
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
  return { calls, judge: createJudge({ run, model: 'gpt-6.1-sol', evaluator: createEvaluator({ client, run }) }) };
}
test('API PR flow is gate then scorer then tier points; overlap never rejudges', async (t) => {
  const { store } = await testStore(t, at), { calls, judge } = api();
  await store.upsertPr(pr(1));
  const github = { prDetails: async () => ({ title: 'Feature', body: 'For a customer', files: [{ filename: 'main.js', additions: 3 }] }) };
  assert.deepEqual(await judgePrs({ store, github, judge }), { judged: 1, failed: 0 });
  assert.deepEqual(calls.map((c) => c.path), ['decisions', 'judge']);
  assert.deepEqual([calls[1].model, calls[1].effort], ['gpt-6.1-terra', 'high']); // the scorer's own model and effort, on the Codex judge
  assert.equal((await store.ledgerRows())[0].points, 3);
  assert.equal((await store.getVerdict('pr', 'example/project#1')).tier, 'small');
  await judgePrs({ store, github, judge }); assert.equal(calls.length, 2);
});
test('no API evaluator keeps the original Codex-compatible ruling flow', async (t) => {
  const { store } = await testStore(t, at); await store.upsertPr(pr(2));
  const seen = [];
  const judge = createJudge({ run: async (input) => { seen.push(input); return { size: 'L', summary: 'Legacy', reason: 'Legacy' }; } });
  await judgePrs({ store, github: { prDetails: async () => ({ repo: 'example/project', title: 'Feature', body: '', author: 'example', files: [] }) }, judge });
  assert.equal(seen[0].model, 'gpt-6.1-sol'); assert.equal((await store.ledgerRows())[0].points, 8);
  assert.equal((await store.query('SELECT * FROM verdicts')).rows.length, 0);
});
test('an email the scorer rates at nothing has a persisted verdict but no counted row; the gate cannot veto it, but still vetoes a meeting', async (t) => {
  const { store } = await testStore(t, at), { judge, calls } = api({ relevant: false, tier: 'none' });
  const source = { replies: async () => [{ prospect: 'vendor.example', at, ref: 'synthetic-thread', title: 'Payroll demo', player: 'ada', messages: [{ text: 'Our owner message' }, { text: 'Vendor sales reply' }] }], meetings: async () => [] };
  assert.deepEqual(await syncOutreach({ store, source, judge, now: at }), { reply: 0, meeting: 0 });
  // The scorer decides an email stage: the gate's "not relevant" is recorded, and the scorer is still asked.
  assert.deepEqual(calls.map((c) => c.path), ['decisions', 'judge']);
  assert.match(calls[0].body.input, /Our owner message/); assert.match(calls[0].body.input, /Vendor sales reply/);
  const verdict = await store.getVerdict('outreach', 'gmail:synthetic-thread');
  assert.equal(verdict.tier, 'none'); assert.equal(verdict.points, 0); assert.equal(verdict.gateAnswers.find((a) => a.name === 'real').probability, 0.1);
  // Nothing earned, nothing recorded: no ledger row and no counted outreach row, and the thread is not judged again.
  assert.equal((await store.ledgerRows()).length, 0);
  assert.equal((await store.query('SELECT 1 FROM outreach')).rows.length, 0);
  await syncOutreach({ store, source, judge, now: at }); assert.equal(calls.length, 2);
  // A meeting keeps the gate's veto: rejected there, the scorer is never asked.
  const meetings = { replies: async () => [], meetings: async () => [{ prospect: 'vendor.example', at, ref: 'vendor-call', player: 'ada', title: 'Payroll demo call' }] };
  await syncOutreach({ store, source: meetings, judge, now: at });
  assert.deepEqual(calls.map((c) => c.path), ['decisions', 'judge', 'decisions']);
  assert.equal((await store.getVerdict('outreach', 'calendar:vendor-call')).relevant, false);
  assert.equal((await store.ledgerRows()).length, 0);
});
test('each direct feature gets a gate, tier score and verdict', async (t) => {
  const { store } = await testStore(t, at), { judge, calls } = api({ tier: 'significant' });
  await store.upsertPr(pr(-10, { commits: ['sha1'] }));
  await judgePrs({ store, judge, github: { commitDetails: async () => ({ repo: 'example/project', author: 'example', perCommit: [{ sha: 'sha1', message: 'Feature', files: [] }] }) } });
  assert.deepEqual(calls.map((c) => c.path), ['judge', 'decisions', 'judge']); // the split, the gate, the score
  assert.equal((await store.ledgerRows())[0].points, 8);
  assert.equal((await store.getVerdict('direct', `example/project#${featureNumber(-10, 0)}`)).tier, 'significant');
});
test('signed-document notices retain full body and gate rejection blocks LP', async (t) => {
  const { store } = await testStore(t, at), { judge, calls } = api({ relevant: false });
  await syncSignals({ store, judge, source: { signedDocs: async () => [{ ref: 'gmail:fake-signature', source: 'signed', at, subject: 'Executed charter', body: 'Own corporate paperwork' }] } });
  assert.equal((await store.ledgerRows()).length, 0);
  assert.equal((await store.getVerdict('outreach', 'signed:gmail:fake-signature')).relevant, false);
  assert.match(calls.find((c) => c.path === 'decisions').body.input, /Own corporate paperwork/);
});
test('API usage limit costs no PR attempts; durable outreach evidence survives an advanced source watermark', async (t) => {
  const { store } = await testStore(t, at); await store.upsertPr(pr(3));
  const judge = { evaluator: { evaluate: async () => { throw Object.assign(new Error('usage limit'), { transient: true }); } } };
  const result = await judgePrs({ store, judge, github: { prDetails: async () => ({ title: 'Feature' }) } });
  assert.equal(result.waiting, 'usage limit'); assert.equal((await store.getPr('example/project', 3)).judge_attempts, 0);
  const outreach = await syncOutreach({ store, judge, now: at, source: { replies: async () => [{ ref: 'thread', at, prospect: 'fake.example' }], meetings: async () => [] } });
  assert.equal(outreach.waiting, 'usage limit'); assert.equal(outreach.waitingCount, 1);
  assert.equal(await store.getState('outreach_synced_at'), new Date(at).toISOString());
  assert.equal((await store.pendingCandidates()).length,1);
  // The later source window can be empty: retry the committed candidate, not the mailbox scan.
  const retry=await syncOutreach({store,judge:api().judge,now:at,source:{replies:async()=>[],meetings:async()=>[]}});
  assert.equal(retry.reply,1);
  assert.equal((await store.pendingCandidates()).length,0);
  assert.equal((await store.ledgerRows()).find((r)=>r.kind==='outreach').ref,'fake.example:reply');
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
  const judge = { evaluator: createEvaluator({ client, run }) }, github = { prDetails: async () => ({ title: 'Big feature' }) };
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
test('accepted outreach scores its tier once and never above its stage; a new customer folder scores as a deal', async (t) => {
  const { store } = await testStore(t, at), { judge } = api({ tier: 'exceptional' });
  // A reply thread that reads like a signed deal is still a reply: the deal scores through its own stage, not twice.
  const source = { replies: async () => [{ prospect: 'customer.example', at, ref: 'customer-thread', player: 'ben', messages: [{ text: 'Synthetic reply' }] }], meetings: async () => [] };
  await syncOutreach({ store, source, judge, now: at });
  assert.equal((await store.ledgerRows())[0].points, 1);
  assert.equal((await store.ledgerRows())[0].player, 'ben');
  // Below the stage's value the tier decides, and corrections use that original award, not the stage's fixed points.
  await syncOutreach({ store, judge: api({ tier: 'small' }).judge, now: at, source: { replies: async () => [], meetings: async () => [{ prospect: 'customer.example', at, ref: 'customer-meeting', player: 'ben', title: 'Call' }] } });
  assert.equal((await store.ledgerRows()).find((r) => r.ref === 'customer.example:meeting').points, 3);
  await store.addExcluded('customer.example', 'Operator correction', 'cleo@northwind.example');
  assert.deepEqual((await store.ledgerRows()).filter((r) => r.kind === 'outreach-reversal').map((r) => r.points).sort((a, b) => a - b), [-3, -1]);
  await store.removeExcluded('customer.example');
  assert.deepEqual((await store.ledgerRows()).filter((r) => r.ref.includes('@restored@')).map((r) => r.points).sort((a, b) => a - b), [1, 3]);
  await syncSignals({ store, judge, drive: { get: async () => ({ files: [{ id: 'folder-fake', name: 'Example Customer', createdTime: at }] }) } });
  const verdicts = (await store.query('SELECT * FROM verdicts')).rows;
  assert.equal(verdicts.some((v) => v.evidence.source === 'drive' && v.points === 50), true);
});
test('a direct-feature scoring retry reuses the original split and gate evidence', async (t) => {
  const { store } = await testStore(t, at); await store.upsertPr(pr(-20, { commits: ['sha1'] }));
  let splits = 0, gates = 0, limited = true;
  const evaluator = createEvaluator({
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
