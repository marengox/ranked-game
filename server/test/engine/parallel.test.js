import test from 'node:test';
import assert from 'node:assert/strict';
import { testStore, legacyEvaluator, legacyJudge } from './helpers.js';
import { judgeConcurrency, setJudgeConcurrency } from '../../src/engine/concurrency.js';
import { judgePrs } from '../../src/engine/judge-work.js';
import { runRaid } from '../../src/engine/raids.js';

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
  const previous = judgeConcurrency();
  setJudgeConcurrency(concurrency);
  t.after(() => setJudgeConcurrency(previous));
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
  const evaluator = legacyEvaluator({ client: async () => { gates += 1; return gate(); }, run: async () => { scores += 1; await done.promise; return { tier: 'minimal', rationale: 'Useful' }; } });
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
  const evaluator = legacyEvaluator({ client: async () => gate(), run: async ({ prompt }) => {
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

test('direct features evaluate concurrently and completed siblings survive a pending-score retry', async (t) => {
  const { store } = await testStore(t, at);
  await store.upsertPr({ repo: 'o/r', number: -1, player: 'cleo', author: 'z', title: 'Direct features', url: 'u', mergedAt: at, commits: ['a', 'b'], isRevert: false, reverts: null });
  const releases = new Map(); let limited = true, gates = 0, splits = 0, scores = 0;
  const evaluator = legacyEvaluator({ client: async () => { gates += 1; return gate(); }, run: async ({ prompt }) => {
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

test('goal reading covers every pending goal rather than the former ten-row batch', async (t) => {
  const { store } = await testStore(t, at); let reads = 0;
  const company = { goals: async () => Array.from({ length: 12 }, (_, i) => ({ text: `Goal ${i}`, status: 'open' })) };
  const judge = { readGoal: async () => { reads += 1; return { measurable: false, metric: 'none', reason: 'Manual', promptVersion: 'v', model: 'fake' }; } };
  const result = await runRaid({ store, company, judge, now: at });
  assert.equal(result.judged, 24); assert.equal(reads, 24);
});
