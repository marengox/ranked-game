import test from 'node:test';
import assert from 'node:assert/strict';
import { testStore } from './helpers.js';
import { judgePrs } from '../../src/engine/judge-work.js';
import { runRaid } from '../../src/engine/raids.js';
import { syncOutreach, syncSignals } from '../../src/engine/sync.js';
import { createEvaluator } from '../../src/engine/relevance.js';

const deferred = () => { let resolve; const promise = new Promise((done) => { resolve = done; }); return { promise, resolve }; };
async function until(check) {
  for (let i = 0; i < 200; i++) { if (check()) return; await new Promise((done) => setTimeout(done, 5)); }
  assert.fail('Expected work did not start');
}
const at = '2026-11-18T12:00:00Z';
async function addPrs(store, count) {
  for (let number = 1; number <= count; number++) await store.upsertPr({ repo: 'o/r', number, player: 'cleo', author: 'z', title: `T${number}`, url: 'u', mergedAt: at, isRevert: false, reverts: null });
}
const ruling = { size: 'S', summary: 'Feature', reason: 'Useful', promptVersion: 'v', model: 'fake' };
const gate = () => ({ answers: [{ name: 'real', type: 'predicate', probability: 1 }, { name: 'category', type: 'choice', choice: 'customer' }] });

test('atomic claims elect one owner, reject foreign releases and allow release and expiry takeover', async (t) => {
  const { store } = await testStore(t, at);
  const claims = await Promise.all(['a', 'b'].map((owner) => store.claim('pr', 'one', owner, 60_000)));
  assert.equal(claims.filter(Boolean).length, 1);
  const owner = claims[0] ? 'a' : 'b', other = owner === 'a' ? 'b' : 'a';
  await store.release('pr', 'one', other);
  assert.equal(await store.claim('pr', 'one', other, 60_000), false);
  assert.equal(await store.claim('pr', 'one', owner, 60_000), false, 'even the same boot cannot run the event twice');
  await store.release('pr', 'one', owner);
  assert.equal(await store.claim('pr', 'one', other, 60_000), true);
  await store.query("UPDATE judge_claims SET claimed_until = now() - interval '1 second'");
  assert.equal(await store.claim('pr', 'one', owner, 60_000), true);
  await store.release('pr', 'one', other);
  assert.equal(await store.claim('pr', 'one', other, 60_000), false);
});

for (const concurrency of [32, 2]) test(`five PRs run up to cap ${concurrency}`, async (t) => {
  const previous = process.env.RANKED_JUDGE_CONCURRENCY;
  process.env.RANKED_JUDGE_CONCURRENCY = String(concurrency);
  t.after(() => { if (previous === undefined) delete process.env.RANKED_JUDGE_CONCURRENCY; else process.env.RANKED_JUDGE_CONCURRENCY = previous; });
  const { store } = await testStore(t, at);
  await addPrs(store, 5);
  let running = 0, peak = 0;
  const started = [], releases = [];
  const judge = { sizePr: async ({ number }) => {
    const done = deferred(); releases.push(done); started.push(number);
    running += 1; peak = Math.max(peak, running);
    await done.promise; running -= 1; return ruling;
  } };
  const pass = judgePrs({ store, github: { prDetails: async (_repo, number) => ({ number }) }, judge });
  await until(() => started.length === Math.min(concurrency, 5));
  assert.equal(running, Math.min(concurrency, 5));
  for (let i = 0; i < 5; i++) { await until(() => releases[i]); releases[i].resolve(); }
  assert.deepEqual(await pass, { judged: 5, failed: 0 });
  assert.equal(peak, Math.min(concurrency, 5));
});

test('overlapping passes make exactly one gate and score call for one event', async (t) => {
  const { store } = await testStore(t, at);
  await addPrs(store, 1);
  const done = deferred(); let gates = 0, scores = 0;
  const evaluator = createEvaluator({ client: async () => { gates += 1; return gate(); }, run: async () => { scores += 1; await done.promise; return { tier: 'minimal', rationale: 'Useful' }; } });
  const options = { store, github: { prDetails: async () => ({ title: 'Feature' }) }, judge: { evaluator } };
  const first = judgePrs(options);
  await until(() => scores === 1);
  const second = await judgePrs(options);
  assert.equal(second.judged, 0); assert.equal(second.waitingCount, 1);
  done.resolve(); assert.equal((await first).judged, 1);
  assert.equal(gates, 1); assert.equal(scores, 1);
  assert.equal((await store.query('SELECT * FROM judge_claims')).rows.length, 0);
});

test('one usage-limited event remains pending while its siblings score', async (t) => {
  const { store } = await testStore(t, at); await addPrs(store, 3);
  const evaluator = createEvaluator({ client: async () => gate(), run: async ({ prompt }) => {
    if (prompt.includes('Feature 2')) throw Object.assign(new Error('usage limit'), { transient: true });
    return { tier: 'minimal', rationale: 'Useful' };
  } });
  const options = { store, github: { prDetails: async (_repo, number) => ({ title: `Feature ${number}` }) }, judge: { evaluator } };
  const result = await judgePrs(options);
  assert.equal(result.judged, 2); assert.equal(result.failed, 0); assert.equal(result.waitingCount, 1);
  assert.deepEqual((await store.unjudgedPrs(10)).map((pr) => pr.number), [2]);
  assert.equal((await store.getVerdict('pr', 'o/r#2')).scorePending, true);
  assert.equal((await store.getPr('o/r', 2)).judge_attempts, 0);
});

test('outreach verdicts run in parallel but earliest sighting wins even when it finishes last', async (t) => {
  const { store } = await testStore(t, at); const releases = new Map();
  const rows = [
    { prospect: 'acme.example', ref: 'later', title: 'Later', player: 'ben', at: '2026-11-18T11:00:00Z' },
    { prospect: 'acme.example', ref: 'earlier', title: 'Earlier', player: 'cleo', at: '2026-11-18T10:00:00Z' },
  ];
  const evaluator = createEvaluator({ client: async () => gate(), run: async ({ prompt }) => {
    const key = prompt.includes('Meeting evidence') ? 'meeting' : prompt.includes('Earlier') ? 'earlier' : 'later'; const done = deferred(); releases.set(key, done); await done.promise;
    return { tier: 'minimal', rationale: 'Useful' };
  } });
  const pass = syncOutreach({ store, source: { replies: async () => rows, meetings: async () => [{ prospect: 'meeting.example', ref: 'meeting', title: 'Meeting evidence', player: 'ben', at: '2026-11-18T11:30:00Z' }] }, judge: { evaluator }, now: at });
  await until(() => releases.size === 3); releases.get('later').resolve(); releases.get('meeting').resolve(); releases.get('earlier').resolve();
  assert.deepEqual(await pass, { reply: 1, meeting: 1 });
  assert.equal((await store.ledgerRows())[0].player, 'cleo');
});

const notices = () => [
  { ref: 'early', source: 'signed', at: '2026-11-18T10:00:00Z', subject: 'Earlier', player: 'cleo' },
  { ref: 'late', source: 'signed', at: '2026-11-18T11:00:00Z', subject: 'Later', player: 'ben' },
];
const signalRuling = { stage: 'deal', counterparty: 'Acme Ltd', reason: 'Signed', promptVersion: 'v', model: 'fake' };
test('an unclassified earlier notice cannot block a known later deal; retry is a duplicate', async (t) => {
  const { store } = await testStore(t, at); let limited = true;
  const source = { signedDocs: async () => notices() };
  const judge = { classifySignal: async ({ ref }) => {
    if (limited && ref === 'early') throw Object.assign(new Error('usage limit'), { transient: true });
    return signalRuling;
  } };
  const first = await syncSignals({ store, source, judge });
  assert.equal(first.waitingCount, 1); assert.equal(first.judged, 1); assert.equal(first.counted, 1);
  assert.equal((await store.ledgerRows())[0].player, 'ben');
  limited = false;
  assert.equal((await syncSignals({ store, source, judge })).counted, 0);
  assert.equal((await store.ledgerRows()).length, 1);
  assert.equal((await store.ledgerRows())[0].player, 'ben');
});

test('known classification and gate survive score failure, preserving earliest deal ownership', async (t) => {
  const { store } = await testStore(t, at); let limited = true, classifications = 0, gates = 0;
  const source = { signedDocs: async () => notices() };
  const evaluator = createEvaluator({ client: async () => { gates += 1; return gate(); }, run: async ({ prompt }) => {
    if (limited && prompt.includes('Earlier')) throw Object.assign(new Error('usage limit'), { transient: true });
    return { tier: 'exceptional', rationale: 'Signed' };
  } });
  const judge = { evaluator, classifySignal: async () => { classifications += 1; return signalRuling; } };
  const first = await syncSignals({ store, source, judge });
  assert.equal(first.waitingCount, 1); assert.equal(first.counted, 0);
  assert.equal(classifications, 2); assert.equal(gates, 2);
  limited = false;
  assert.equal((await syncSignals({ store, source, judge })).counted, 1);
  assert.equal(classifications, 2); assert.equal(gates, 2);
  assert.equal((await store.ledgerRows())[0].player, 'cleo');
});

test('customer folder verdicts run concurrently and one transient failure does not cancel others', async (t) => {
  const { store } = await testStore(t, at); const releases = new Map();
  const evaluator = createEvaluator({ client: async () => gate(), run: async ({ prompt }) => {
    const key = prompt.includes('Acme') ? 'Acme' : 'Other'; const done = deferred(); releases.set(key, done); await done.promise;
    if (key === 'Acme') throw Object.assign(new Error('usage limit'), { transient: true });
    return { tier: 'exceptional', rationale: 'New customer' };
  } });
  const pass = syncSignals({ store, judge: { evaluator }, drive: { get: async () => ({ files: [
    { id: 'a', name: 'Acme', createdTime: at }, { id: 'b', name: 'Other', createdTime: at },
  ] }) } });
  await until(() => releases.size === 2); for (const done of releases.values()) done.resolve();
  const result = await pass; assert.equal(result.counted, 1); assert.equal(result.waitingCount, 1);
  assert.equal((await store.ledgerRows()).length, 1);
});

test('direct features evaluate concurrently and completed siblings survive a pending-score retry', async (t) => {
  const { store } = await testStore(t, at);
  await store.upsertPr({ repo: 'o/r', number: -1, player: 'cleo', author: 'z', title: 'Direct features', url: 'u', mergedAt: at, commits: ['a', 'b'], isRevert: false, reverts: null });
  const releases = new Map(); let limited = true, gates = 0, splits = 0, scores = 0;
  const evaluator = createEvaluator({ client: async () => { gates += 1; return gate(); }, run: async ({ prompt }) => {
    scores += 1;
    if (limited) {
      const key = prompt.includes('Feature A') ? 'a' : 'b'; const done = deferred(); releases.set(key, done); await done.promise;
      if (key === 'a') throw Object.assign(new Error('usage limit'), { transient: true });
    }
    return { tier: 'minimal', rationale: 'Work' };
  } });
  const options = { store, github: { commitDetails: async () => ({ perCommit: [{ sha: 'a' }, { sha: 'b' }] }) }, judge: {
    evaluator, splitDirect: async () => { splits += 1; return { features: [
      { title: 'Feature A', summary: 'Feature A', commits: ['a'] }, { title: 'Feature B', summary: 'Feature B', commits: ['b'] },
    ], promptVersion: 'v', model: 'fake' }; },
  } };
  const pass = judgePrs(options);
  await until(() => releases.size === 2); for (const done of releases.values()) done.resolve();
  assert.equal((await pass).waitingCount, 1); assert.equal(scores, 2); assert.equal(gates, 2);
  limited = false;
  assert.equal((await judgePrs(options)).judged, 1);
  assert.equal(scores, 3); assert.equal(gates, 2); assert.equal(splits, 1);
  assert.equal((await store.ledgerRows()).length, 2);
});

test('a stale legacy pass reuses the ruling before its first ledger write finishes', async (t) => {
  const { store } = await testStore(t, at); await addPrs(store, 1);
  let calls = 0, writes = 0; const done = deferred();
  const applyRuling = store.applyRuling.bind(store);
  store.applyRuling = async (...args) => { writes += 1; if (writes === 1) await done.promise; return applyRuling(...args); };
  const options = { store, github: { prDetails: async () => ({}) }, judge: { sizePr: async () => { calls += 1; return ruling; } } };
  const first = judgePrs(options);
  await until(() => writes === 1);
  assert.equal((await judgePrs(options)).judged, 1);
  done.resolve(); assert.equal((await first).judged, 1);
  assert.equal(calls, 1); assert.equal((await store.ledgerRows()).length, 1);
});

test('all pending signals enter the capped pool rather than the former twenty-row batch', async (t) => {
  const { store } = await testStore(t, at); const releases = [];
  const source = { signedDocs: async () => Array.from({ length: 35 }, (_, i) => ({ ref: `signal-${i}`, source: 'signed', at, subject: `Deal ${i}` })) };
  const judge = { classifySignal: async ({ ref }) => {
    const done = deferred(); releases.push(done); await done.promise;
    return { ...signalRuling, counterparty: ref };
  } };
  const pass = syncSignals({ store, source, judge });
  await until(() => releases.length === 32);
  for (const done of releases) done.resolve();
  await until(() => releases.length === 35);
  for (const done of releases) done.resolve();
  const result = await pass; assert.equal(result.judged, 35); assert.equal(result.counted, 35);
});

test('goal reading covers every pending goal rather than the former ten-row batch', async (t) => {
  const { store } = await testStore(t, at); let reads = 0;
  const company = { goals: async () => Array.from({ length: 12 }, (_, i) => ({ text: `Goal ${i}`, status: 'open' })) };
  const judge = { readGoal: async () => { reads += 1; return { measurable: false, metric: 'none', reason: 'Manual', promptVersion: 'v', model: 'fake' }; } };
  const result = await runRaid({ store, company, judge, now: at });
  assert.equal(result.judged, 24); assert.equal(reads, 24);
});

test('an overlapping signals pass respects another worker scoring the known earlier notice', async (t) => {
  const { store } = await testStore(t, at); const done = deferred(); let started = false;
  const evaluator = createEvaluator({ client: async () => gate(), run: async ({ prompt }) => {
    if (prompt.includes('Earlier')) { started = true; await done.promise; }
    return { tier: 'exceptional', rationale: 'Signed' };
  } });
  const options = { store, source: { signedDocs: async () => notices() }, judge: { evaluator, classifySignal: async () => signalRuling } };
  const first = syncSignals(options); await until(() => started);
  const second = await syncSignals(options);
  assert.equal(second.counted, 0); assert.equal(second.waitingCount, 1);
  done.resolve(); assert.equal((await first).counted, 1);
  assert.equal((await store.ledgerRows())[0].player, 'cleo');
});
