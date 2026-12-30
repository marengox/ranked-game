// The outreach pipeline end to end on the real Store, through offer(): what the messages say (outreach, reply), stages
// a channel states (meeting, signed deal, customer folder), classify-only verdicts and the points table, earliest-sighting ownership,
// parallel judging, idempotent re-offers, waiting and retries, atomic settlement, and the Google passes that offer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { testStore, legacyEvaluator, legacyJudge, conversation, outbound, inbound, meeting, notice, folder, scriptedJudge } from '../../engine/helpers.js';
import { Store } from '../../../src/engine/store.js';
import { judgePrs } from '../../../src/engine/judge-work.js';
import { createOutreachPipeline } from '../../../src/engine/outreach-pipeline.js';
import * as sync from '../../../src/connectors/google/sync.js';

const { historyStart, sinceDate, createGoogleHandlers } = sync;
const at = '2026-11-17T12:00:00Z';
const AT = '2026-11-18T12:00:00Z';
const ADA = 'ada@northwind.example';
const pipelineFor = (store, clock, judge = null, options = {}) => createOutreachPipeline({ store, judge, now: () => clock.at, ...options });
const outreachRows = async (store) => (await store.ledgerRows()).filter((r) => r.kind === 'outreach').map((r) => [r.player, r.ref, Number(r.points)]).sort();
const pr = (number, extra = {}) => ({ repo: 'example/project', number, player: 'cleo', author: 'example', title: 'Synthetic feature', url: 'https://example.test/pr', mergedAt: at, isRevert: false, reverts: null, ...extra });
function api({ relevant = true, tier = 'small' } = {}) {
  const calls = [];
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
const deferred = () => { let resolve; const promise = new Promise((done) => { resolve = done; }); return { promise, resolve }; };
async function until(check) {
  for (let i = 0; i < 300; i++) { if (await check()) return; await new Promise((done) => setTimeout(done, 5)); }
  assert.fail('Expected work did not start');
}
const gate = () => ({ answers: [{ name: 'real', type: 'predicate', probability: 1 }, { name: 'category', type: 'choice', choice: 'customer' }] });
const busy = () => Object.assign(new Error('usage limit'), { transient: true });
// Two notices about one signed document, in two teammates' mailboxes.
const notices = () => [notice('early', 'cleo', '2026-11-18T10:00:00Z', 'Earlier', { document: 'envelope:1' }), notice('late', 'ada', '2026-11-18T11:00:00Z', 'Later', { document: 'envelope:1' })];
const signalRuling = { stage: 'deal', counterparty: 'Acme Ltd', reason: 'Signed', promptVersion: 'v', model: 'fake' };

test('the pipeline reads outreach and replies from the messages: who opened the conversation, who answered whom', async (t) => {
  const { store, clock } = await testStore(t, AT);
  const pat = 'pat@acme.example', ben = 'ben@northwind.example';
  const receipt = await pipelineFor(store, clock).offer([
    outbound('opened', 'ada', pat, '2026-11-18T10:00:00Z'),
    inbound('answered', 'ada', 'lee@fund.example', '2026-11-18T10:00:00Z'),
    // An auto-reply is not a reply, and a thread only between teammates is not outreach.
    conversation('auto', 'ada', [{ from: ADA, to: ['sam@globex.example'], at: '2026-11-18T09:00:00Z' }, { from: 'sam@globex.example', to: [ADA], at: '2026-11-18T09:05:00Z', automated: true }]),
    conversation('internal', 'ada', [{ from: ADA, to: [ben], at: '2026-11-18T09:00:00Z' }, { from: ben, to: [ADA], at: '2026-11-18T09:05:00Z' }]),
    // A teammate opened it, an outside person wrote, the owner answered: the owner's reply.
    conversation('joined', 'ada', [{ from: ben, to: ['kim@initech.example'], at: '2026-11-18T08:00:00Z' }, { from: 'kim@initech.example', to: [ben, ADA], at: '2026-11-18T08:30:00Z' }, { from: ADA, to: ['kim@initech.example'], at: '2026-11-18T09:00:00Z' }]),
  ]);
  assert.deepEqual(receipt, { counted: 5, rejected: 0, waiting: 0 });
  assert.deepEqual(await outreachRows(store), [
    ['ada', 'kim@initech.example:reply', 1], ['ada', 'lee@fund.example:reply', 1], ['ada', 'pat@acme.example:outreach', 1],
    ['ada', 'pat@acme.example:reply', 1], ['ada', 'sam@globex.example:outreach', 1],
  ]);
  const replied = (await store.query("SELECT occurred_at FROM outreach WHERE entry_key = 'pat@acme.example' AND stage = 'reply'")).rows[0];
  assert.equal(new Date(replied.occurred_at).toISOString(), '2026-11-18T10:00:00.000Z', 'a reply is dated by the answer');
  assert.deepEqual((await store.query("SELECT DISTINCT source FROM outreach")).rows.map((r) => r.source), ['email'], 'filed under the channel');
});

test('the classifier vetoes an email stage it finds irrelevant, as it does a meeting; the impact scorer is never asked', async (t) => {
  const { store, clock } = await testStore(t, at), { judge, calls } = api({ relevant: false, tier: 'none' });
  const pipeline = pipelineFor(store, clock, judge);
  const thread = inbound('synthetic-thread', 'ben', 'sales@vendor.example', at, { title: 'Payroll demo' });
  assert.deepEqual(await pipeline.offer([thread]), { counted: 0, rejected: 1, waiting: 0 });
  assert.deepEqual(calls.map((c) => c.path), ['decisions']);
  assert.match(calls[0].body.input, /Our owner message/); assert.match(calls[0].body.input, /Their message/);
  const verdict = await store.getVerdict('outreach', 'email:synthetic-thread');
  assert.equal(verdict.relevant, false); assert.equal(verdict.points, 0); assert.equal(verdict.gateAnswers.find((a) => a.name === 'real').probability, 0.1);
  // Nothing earned, nothing recorded, and offering the thread again judges nothing.
  assert.equal((await store.ledgerRows()).length, 0);
  assert.equal((await store.query('SELECT 1 FROM outreach')).rows.length, 0);
  assert.deepEqual(await pipeline.offer([thread]), { counted: 0, rejected: 0, waiting: 0 }); assert.equal(calls.length, 1);
  await pipeline.offer([meeting('vendor-call', 'ben', 'sales@vendor.example', at, 'Payroll demo call')]);
  assert.deepEqual(calls.map((c) => c.path), ['decisions', 'decisions']);
  assert.equal((await store.getVerdict('outreach', 'calendar:vendor-call')).relevant, false);
  assert.equal((await store.ledgerRows()).length, 0);
});

test('signed-document notices retain their full body and a gate rejection blocks LP', async (t) => {
  const { store, clock } = await testStore(t, at), { judge, calls } = api({ relevant: false });
  await pipelineFor(store, clock, judge).offer([notice('gmail:fake-signature', 'ada', at, 'Executed charter', { body: 'Own corporate paperwork' })]);
  assert.equal((await store.ledgerRows()).length, 0);
  assert.equal((await store.getVerdict('outreach', 'signed:gmail:fake-signature')).relevant, false);
  assert.match(calls.find((c) => c.path === 'decisions').body.input, /Own corporate paperwork/);
});

test('a transient judge error waits and costs no PR attempts; offer([]) retries the waiting candidate', async (t) => {
  const { store, clock } = await testStore(t, at); await store.upsertPr(pr(3));
  const judge = { evaluator: { evaluate: async () => { throw busy(); } } };
  const result = await judgePrs({ store, judge, github: { prDetails: async () => ({ title: 'Feature' }) } });
  assert.equal(result.waiting, 'usage limit'); assert.equal((await store.getPr('example/project', 3)).judge_attempts, 0);
  const receipt = await pipelineFor(store, clock, judge).offer([inbound('thread', 'ada', 'pat@fake.example', at)]);
  assert.deepEqual(receipt, { counted: 0, rejected: 0, waiting: 1, reason: 'usage limit' });
  assert.equal((await store.pendingCandidates()).length, 1);
  // Nothing new to offer: retry what is waiting, not the mailbox.
  assert.deepEqual(await pipelineFor(store, clock, scriptedJudge()).offer([]), { counted: 1, rejected: 0, waiting: 0 });
  assert.equal((await store.pendingCandidates()).length, 0);
  assert.deepEqual(await outreachRows(store), [['ada', 'pat@fake.example:reply', 1]]);
});

test('offer is idempotent per (channel, ref): a pending conversation is replaced, a settled one is unchanged', async (t) => {
  const { store, clock } = await testStore(t, AT);
  let blocked = true; const judged = [];
  const judge = scriptedJudge((event) => { judged.push([event.ref, event.title]); if (blocked) throw busy(); return {}; });
  const pipeline = pipelineFor(store, clock, judge);
  await pipeline.offer([inbound('t1', 'ada', 'pat@acme.example', '2026-11-18T10:00:00Z', { title: 'First subject' })]);
  blocked = false;
  // Offered again while it waits, the newer read replaces it.
  assert.deepEqual(await pipeline.offer([inbound('t1', 'ada', 'pat@acme.example', '2026-11-18T10:00:00Z', { title: 'Second subject' })]), { counted: 1, rejected: 0, waiting: 0 });
  assert.deepEqual(judged, [['email:t1', 'First subject'], ['email:t1', 'Second subject']]);
  assert.equal((await store.query("SELECT title FROM outreach WHERE stage = 'reply'")).rows[0].title, 'Second subject');
  // Once settled, offering it again (even read differently) changes nothing and asks no one.
  const later = inbound('t1', 'ada', 'pat@acme.example', '2026-11-18T11:00:00Z', { title: 'Third subject' });
  assert.deepEqual(await pipeline.offer([later, later]), { counted: 0, rejected: 0, waiting: 0 });
  assert.equal(judged.length, 2);
  assert.deepEqual(await outreachRows(store), [['ada', 'pat@acme.example:reply', 1]]);
  // A teammate's copy of the same thread cannot take over a pending candidate.
  blocked = true;
  await pipeline.offer([meeting('shared', 'cleo', 'pat@acme.example', AT)]);
  blocked = false;
  await pipeline.offer([meeting('shared', 'ada', 'pat@acme.example', AT)]);
  assert.equal((await store.ledgerRows()).find((r) => r.ref === 'pat@acme.example#shared:meeting').player, 'cleo');
});

test('a store failure while settling leaves nothing half-settled, and the next offer settles it', async (t) => {
  const { db, clock } = await testStore(t, AT);
  let failing = true;
  const flaky = (inner) => ({
    query: async (sql, args) => {
      if (failing && sql.startsWith('INSERT INTO ledger')) { failing = false; throw new Error('connection lost'); }
      return inner.query(sql, args);
    },
    tx: inner.tx && ((work) => inner.tx((t2) => work(flaky(t2)))),
  });
  const store = new Store(flaky(db), { now: () => clock.at });
  const pipeline = pipelineFor(store, clock);
  await assert.rejects(pipeline.offer([inbound('t1', 'ada', 'pat@acme.example', '2026-11-18T10:00:00Z')]), /connection lost/);
  assert.equal((await store.query('SELECT count(*)::int AS n FROM outreach')).rows[0].n, 0);
  assert.equal((await store.ledgerRows()).length, 0);
  assert.equal((await store.query('SELECT count(*)::int AS n FROM outreach_candidates WHERE settled')).rows[0].n, 0);
  assert.deepEqual(await pipeline.offer([]), { counted: 1, rejected: 0, waiting: 0 });
  assert.deepEqual(await outreachRows(store), [['ada', 'pat@acme.example:reply', 1]]);
});

test('an accepted stage scores the points table once, whatever the conversation mentions; a new customer folder scores as qualified', async (t) => {
  const { store, clock } = await testStore(t, at);
  // A reply that reads like a signed deal is still a reply: the deal scores through its own stage, not twice.
  await pipelineFor(store, clock, api({ tier: 'exceptional' }).judge).offer([inbound('customer-thread', 'ada', 'buyer@customer.example', at)]);
  assert.deepEqual(await outreachRows(store), [['ada', 'buyer@customer.example:reply', 1]]);
  // A meeting scores its table points, and corrections use that original award.
  await pipelineFor(store, clock, api({ tier: 'small' }).judge).offer([meeting('customer-meeting', 'ada', 'buyer@customer.example', at)]);
  assert.equal((await store.ledgerRows()).find((r) => r.ref === 'buyer@customer.example#customer-meeting:meeting').points, 5);
  await store.addExcluded('customer.example', 'Operator correction', 'admin@northwind.example');
  assert.deepEqual((await store.ledgerRows()).filter((r) => r.kind === 'outreach-reversal').map((r) => r.points).sort((a, b) => a - b), [-5, -1]);
  await store.removeExcluded('customer.example');
  assert.deepEqual((await store.ledgerRows()).filter((r) => r.ref.includes('@restored@')).map((r) => r.points).sort((a, b) => a - b), [1, 5]);
  await pipelineFor(store, clock, api({ tier: 'exceptional' }).judge).offer([folder('folder-fake', 'Example Customer', at)]);
  const verdicts = (await store.query('SELECT * FROM verdicts')).rows;
  assert.equal(verdicts.some((v) => v.evidence.source === 'drive' && v.relevant), true);
  assert.ok((await outreachRows(store)).some(([, ref, points]) => ref.endsWith(':qualified') && points === 15));
});

test('verdicts run in parallel but a party\'s own ledger ref goes to the earliest sighting even when it finishes last', async (t) => {
  const { store, clock } = await testStore(t, AT); const releases = new Map();
  const evaluator = legacyEvaluator({ client: async (path, { input }) => {
    const key = input.includes('Other evidence') ? 'other' : input.includes('Earlier') ? 'earlier' : 'later'; const done = deferred(); releases.set(key, done); await done.promise;
    return gate();
  } });
  const pass = pipelineFor(store, clock, { evaluator }).offer([
    inbound('later', 'ada', 'pat@acme.example', '2026-11-18T11:00:00Z', { title: 'Later' }),
    inbound('earlier', 'cleo', 'pat@acme.example', '2026-11-18T10:00:00Z', { title: 'Earlier' }),
    inbound('other', 'ada', 'lee@other.example', '2026-11-18T11:30:00Z', { title: 'Other evidence' }),
  ]);
  await until(() => releases.size === 3); releases.get('later').resolve(); releases.get('other').resolve(); releases.get('earlier').resolve();
  assert.deepEqual(await pass, { counted: 3, rejected: 0, waiting: 0 });
  assert.equal((await store.ledgerRows()).find((r) => r.ref === 'pat@acme.example:reply').player, 'cleo');
  assert.equal((await store.ledgerRows()).find((r) => r.ref === 'pat@acme.example:reply@ada').player, 'ada');
});

test('a known earlier pending party holds back a later owner, not an unrelated party', async (t) => {
  const { store, clock } = await testStore(t, AT), hold = deferred();
  const pass = pipelineFor(store, clock, scriptedJudge(async (event) => { if (event.title === 'early') await hold.promise; return { points: 2 }; })).offer([
    inbound('early', 'cleo', 'pat@acme.example', '2026-11-18T10:00:00Z', { title: 'early' }),
    inbound('late', 'ada', 'pat@acme.example', '2026-11-18T11:00:00Z', { title: 'late' }),
    inbound('other', 'ada', 'lee@other.example', AT, { title: 'other' }),
  ]);
  await until(async () => (await store.ledgerRows()).some((r) => r.ref === 'lee@other.example:reply'));
  assert.equal((await store.ledgerRows()).some((r) => r.ref === 'pat@acme.example:reply'), false);
  hold.resolve(); await pass;
  assert.equal((await store.ledgerRows()).find((r) => r.ref === 'pat@acme.example:reply').player, 'cleo');
});

test('a stage the channel states for the future is not reached yet, and nothing before the season is read', async (t) => {
  const { store, clock } = await testStore(t, AT);
  const pipeline = pipelineFor(store, clock);
  const old = new Date(Date.parse(historyStart()) - 86_400_000).toISOString();
  await pipeline.offer([meeting('tomorrow', 'ada', 'pat@acme.example', '2026-11-19T12:00:00Z'), inbound('ancient', 'ada', 'kim@old.example', old)]);
  assert.equal((await store.ledgerRows()).length, 0);
  clock.at = new Date('2026-11-20T12:00:00Z');
  await pipeline.offer([meeting('tomorrow', 'ada', 'pat@acme.example', '2026-11-19T12:00:00Z')]);
  assert.deepEqual(await outreachRows(store), [['ada', 'pat@acme.example#tomorrow:meeting', 5]]);
});

test('an unclassified earlier notice cannot block a known later deal; a retry is a duplicate', async (t) => {
  const { store, clock } = await testStore(t, AT); let limited = true;
  const judge = { classifySignal: async ({ ref }) => { if (limited && ref === 'early') throw busy(); return signalRuling; } };
  const first = await pipelineFor(store, clock, judge).offer(notices());
  assert.deepEqual(first, { counted: 1, rejected: 0, waiting: 1, reason: 'usage limit' });
  assert.equal((await store.ledgerRows())[0].player, 'ada');
  limited = false;
  assert.equal((await pipelineFor(store, clock, judge).offer(notices())).counted, 0);
  assert.equal((await store.ledgerRows()).length, 1);
  assert.equal((await store.ledgerRows())[0].player, 'ada');
});

test('a known classification survives a gate failure, preserving the earliest deal\'s ownership', async (t) => {
  const { store, clock } = await testStore(t, AT); let limited = true, classifications = 0, gates = 0;
  const evaluator = legacyEvaluator({ client: async (path, { input }) => {
    gates += 1;
    if (limited && input.includes('Earlier')) throw busy();
    return gate();
  } });
  const judge = { evaluator, classifySignal: async () => { classifications += 1; return signalRuling; } };
  const first = await pipelineFor(store, clock, judge).offer(notices());
  assert.equal(first.waiting, 2, 'the earlier one waits for its gate and the later one waits behind it'); assert.equal(first.counted, 0);
  assert.equal(classifications, 2); assert.equal(gates, 2);
  limited = false;
  assert.equal((await pipelineFor(store, clock, judge).offer([])).counted, 1);
  assert.equal(classifications, 2); assert.equal(gates, 3, 'only the failed gate is asked again');
  assert.equal((await store.ledgerRows())[0].player, 'cleo');
});

test('customer folder verdicts run concurrently and one transient failure does not cancel others', async (t) => {
  const { store, clock } = await testStore(t, AT); const releases = new Map();
  const evaluator = legacyEvaluator({ client: async (path, { input }) => {
    const key = input.includes('Acme') ? 'Acme' : 'Other'; const done = deferred(); releases.set(key, done); await done.promise;
    if (key === 'Acme') throw busy();
    return gate();
  } });
  const pass = pipelineFor(store, clock, { evaluator }).offer([folder('a', 'Acme', at), folder('b', 'Other', at)]);
  await until(() => releases.size === 2); for (const done of releases.values()) done.resolve();
  assert.deepEqual(await pass, { counted: 1, rejected: 0, waiting: 1, reason: 'usage limit' });
  assert.equal((await store.ledgerRows()).length, 1);
});

test('all pending signals enter the capped judging pool', async (t) => {
  const { store, clock } = await testStore(t, AT); const releases = [];
  const judge = { classifySignal: async ({ ref }) => {
    const done = deferred(); releases.push(done); await done.promise;
    return { ...signalRuling, counterparty: ref };
  } };
  const pass = pipelineFor(store, clock, judge).offer(Array.from({ length: 35 }, (_, i) => notice(`signal-${i}`, 'ada', at, `Deal ${i}`)));
  await until(() => releases.length === 32);
  for (const done of releases) done.resolve();
  await until(() => releases.length === 35);
  for (const done of releases) done.resolve();
  assert.deepEqual(await pass, { counted: 35, rejected: 0, waiting: 0 });
});

test('an overlapping offer respects another worker judging the known earlier notice', async (t) => {
  const { store, clock } = await testStore(t, AT); const done = deferred(); let started = false;
  const evaluator = legacyEvaluator({ client: async (path, { input }) => {
    if (input.includes('Earlier')) { started = true; await done.promise; }
    return gate();
  } });
  const judge = { evaluator, classifySignal: async () => signalRuling };
  const first = pipelineFor(store, clock, judge).offer(notices()); await until(() => started);
  const second = await pipelineFor(store, clock, judge).offer(notices());
  assert.equal(second.counted, 0); assert.ok(second.waiting >= 1);
  done.resolve(); assert.equal((await first).counted, 1);
  assert.equal((await store.ledgerRows())[0].player, 'cleo');
});

test('the legacy duck-typed syncOutreach path is gone: Google passes only offer to the pipeline', () => {
  assert.equal('syncOutreach' in sync, false); assert.equal('syncSignals' in sync, false); assert.equal('syncGmail' in sync, false);
});

// The Gmail pass reads each mailbox from its cache (ingestPass) and offers the conversations and notices.
const gmailSource = (boxes, { scoped = [] } = {}) => ({
  ingestPass: ({ mailboxes }) => {
    scoped.push(mailboxes);
    return {
      passes: Object.entries(boxes).map(([player, refreshAll]) => ({ player, pass: { active: mailboxes.includes(player), refreshAll } })),
      tag: (player, rows) => rows.map((row) => ({ ...row, player })),
      status: async () => Object.keys(boxes).map((player) => ({ player, pending: false })),
    };
  },
});

test('a scoped Gmail outage still offers the cached conversations and keeps that mailbox\'s checkpoint', async (t) => {
  const { store } = await testStore(t, AT); const reads = [], scoped = [];
  const cached = inbound('cached', 'ada', 'pat@acme.example', AT);
  const source = gmailSource({
    ada: async () => { reads.push('ada'); return { conversations: [cached], signed: [], error: Object.assign(new Error('quota'), { transient: true }) }; },
    cleo: async () => { reads.push('cleo-cache'); return { conversations: [], signed: [], error: null }; },
  }, { scoped });
  const handlers = createGoogleHandlers({ store, createSource: () => source, now: () => new Date(AT) });
  const result = await handlers.gmail({ player: 'ada' });
  assert.ok(result.retryAt, 'the unread mailbox is retried');
  assert.deepEqual(scoped, [['ada']]);
  assert.deepEqual(await outreachRows(store), [['ada', 'pat@acme.example:reply', 1]]);
  assert.equal(await store.getState('outreach_synced_at:ada'), null);
  assert.equal(await store.getState('outreach_synced_at:cleo'), null);
  assert.deepEqual(reads, ['ada', 'cleo-cache']);
});

test('the Gmail and Calendar passes keep their own checkpoints, and the retry pass settles what waited', async (t) => {
  const { store } = await testStore(t, AT); const calls = [];
  let blocked = true;
  const judge = scriptedJudge(() => { if (blocked) throw busy(); return {}; });
  const source = {
    ...gmailSource({ ada: async () => { calls.push('gmail:ada'); return { conversations: [outbound('t1', 'ada', 'pat@acme.example', at)], signed: [], error: null }; } }),
    meetings: async (player) => { calls.push(`calendar:${player}`); return [meeting('m1', player, 'kim@globex.example', at)].map(({ player: _, ...item }) => item); },
  };
  const handlers = createGoogleHandlers({ store, judge, createSource: () => source, now: () => new Date(AT) });
  assert.ok((await handlers.gmail({ player: 'ada' })).retryAt, 'waiting candidates ask for a retry');
  await handlers.calendar({ player: 'cleo' });
  assert.deepEqual(calls.sort(), ['calendar:cleo', 'gmail:ada']);
  assert.equal(await store.getState('outreach_synced_at:ada'), new Date(AT).toISOString());
  assert.equal(await store.getState('meetings_synced_at:cleo'), new Date(AT).toISOString());
  assert.equal(await store.getState('meetings_synced_at:ada'), null);
  blocked = false;
  assert.deepEqual(await handlers.outreach({}), {});
  assert.deepEqual(await outreachRows(store), [['ada', 'pat@acme.example:outreach', 1], ['ada', 'pat@acme.example:reply', 1], ['cleo', 'kim@globex.example#m1:meeting', 5]]);
});

test('Calendar retries from history, then resumes from each player\'s own successful checkpoint', async (t) => {
  const { store } = await testStore(t, AT);
  const gmailCheckpoint = '2026-11-17T12:00:00.000Z';
  await store.setState('outreach_synced_at:ada', gmailCheckpoint);
  const old = new Date(Date.parse(historyStart()) + 86_400_000).toISOString();
  const reads = [];
  let unavailable = true;
  const source = { meetings: async (player, since) => {
    reads.push([player, since]);
    if (unavailable) throw new Error('calendar unavailable');
    return [old, gmailCheckpoint].filter((when) => when >= since).map((when) => ({ ...meeting(`${player}:${when}`, player, `buyer@buyer-${when.slice(0, 10)}.example`, when, 'Customer meeting'), player: undefined }));
  } };
  const handlers = createGoogleHandlers({ store, createSource: () => source, now: () => new Date(AT) });
  assert.ok((await handlers.calendar({ player: 'ada' })).retryAt);
  assert.equal(await store.getState('meetings_synced_at:ada'), null);
  unavailable = false;
  await handlers.calendar({ player: 'ada' });
  assert.equal((await store.ledgerRows()).length, 2);
  await handlers.calendar({ player: 'ada' });
  assert.equal((await store.ledgerRows()).length, 2);
  await handlers.calendar({ player: 'ben' });
  assert.deepEqual(reads, [['ada', historyStart()], ['ada', historyStart()], ['ada', sinceDate(AT)], ['ben', historyStart()]]);
  assert.equal(await store.getState('outreach_synced_at:ada'), gmailCheckpoint);
});
