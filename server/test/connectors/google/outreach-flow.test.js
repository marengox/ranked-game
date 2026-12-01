// Outreach and deal passes end to end on the real Store: verdicts, stage caps, earliest-sighting ownership, parallel
// judging, scoped mailbox passes and the source handlers. Ported with the Google connector from the engine's suites.
import test from 'node:test';
import assert from 'node:assert/strict';
import { testStore, legacyEvaluator, legacyJudge } from '../../engine/helpers.js';
import { featureNumber } from '../../../src/engine/store.js';
import { judgePrs } from '../../../src/engine/judge-work.js';
import { historyStart, sinceDate, syncOutreach, syncSignals as syncSignalsWith, createGoogleHandlers as createSourceHandlers } from '../../../src/connectors/google/sync.js';

const at = '2026-11-17T12:00:00Z';
const AT = '2026-11-18T12:00:00Z';
// A drive argument reads a customers folder (layout: one folder per customer).
const syncSignals = (options) => syncSignalsWith(options.drive ? { customers: { folderId: 'customers-folder' }, ...options } : options);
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
const createEvaluator = legacyEvaluator;
const deferred = () => { let resolve; const promise = new Promise((done) => { resolve = done; }); return { promise, resolve }; };
async function until(check) {
  for (let i = 0; i < 300; i++) { if (await check()) return; await new Promise((done) => setTimeout(done, 5)); }
  assert.fail('Expected work did not start');
}
const gate = () => ({ answers: [{ name: 'real', type: 'predicate', probability: 1 }, { name: 'category', type: 'choice', choice: 'customer' }] });
const notices = () => [
  { ref: 'early', source: 'signed', at: '2026-11-18T10:00:00Z', subject: 'Earlier', player: 'cleo' },
  { ref: 'late', source: 'signed', at: '2026-11-18T11:00:00Z', subject: 'Later', player: 'ada' },
];
const signalRuling = { stage: 'deal', counterparty: 'Acme Ltd', reason: 'Signed', promptVersion: 'v', model: 'fake' };

test('an email the scorer rates at nothing has a persisted verdict but no counted row; the gate cannot veto it, but still vetoes a meeting', async (t) => {
  const { store } = await testStore(t, at), { judge, calls } = api({ relevant: false, tier: 'none' });
  const source = { replies: async () => [{ prospect: 'vendor.example', at, ref: 'synthetic-thread', title: 'Payroll demo', player: 'ben', messages: [{ text: 'Our owner message' }, { text: 'Vendor sales reply' }] }], meetings: async () => [] };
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
  const meetings = { replies: async () => [], meetings: async () => [{ prospect: 'vendor.example', at, ref: 'vendor-call', player: 'ben', title: 'Payroll demo call' }] };
  await syncOutreach({ store, source: meetings, judge, now: at });
  assert.deepEqual(calls.map((c) => c.path), ['decisions', 'judge', 'decisions']);
  assert.equal((await store.getVerdict('outreach', 'calendar:vendor-call')).relevant, false);
  assert.equal((await store.ledgerRows()).length, 0);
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

test('accepted outreach scores its tier once and never above its stage; a new customer folder scores as a deal', async (t) => {
  const { store } = await testStore(t, at), { judge } = api({ tier: 'exceptional' });
  // A reply thread that reads like a signed deal is still a reply: the deal scores through its own stage, not twice.
  const source = { replies: async () => [{ prospect: 'customer.example', at, ref: 'customer-thread', player: 'ada', messages: [{ text: 'Synthetic reply' }] }], meetings: async () => [] };
  await syncOutreach({ store, source, judge, now: at });
  assert.equal((await store.ledgerRows())[0].points, 1);
  assert.equal((await store.ledgerRows())[0].player, 'ada');
  // Below the stage's value the tier decides, and corrections use that original award, not the stage's fixed points.
  await syncOutreach({ store, judge: api({ tier: 'small' }).judge, now: at, source: { replies: async () => [], meetings: async () => [{ prospect: 'customer.example', at, ref: 'customer-meeting', player: 'ada', title: 'Call' }] } });
  assert.equal((await store.ledgerRows()).find((r) => r.ref === 'customer.example:meeting').points, 3);
  await store.addExcluded('customer.example', 'Operator correction', 'admin@northwind.example');
  assert.deepEqual((await store.ledgerRows()).filter((r) => r.kind === 'outreach-reversal').map((r) => r.points).sort((a, b) => a - b), [-3, -1]);
  await store.removeExcluded('customer.example');
  assert.deepEqual((await store.ledgerRows()).filter((r) => r.ref.includes('@restored@')).map((r) => r.points).sort((a, b) => a - b), [1, 3]);
  await syncSignals({ store, judge, drive: { get: async () => ({ files: [{ id: 'folder-fake', name: 'Example Customer', createdTime: at }] }) } });
  const verdicts = (await store.query('SELECT * FROM verdicts')).rows;
  assert.equal(verdicts.some((v) => v.evidence.source === 'drive' && v.points === 50), true);
});

test('outreach verdicts run in parallel but earliest sighting wins even when it finishes last', async (t) => {
  const { store } = await testStore(t, AT); const releases = new Map();
  const rows = [
    { prospect: 'acme.example', ref: 'later', title: 'Later', player: 'ada', at: '2026-11-18T11:00:00Z' },
    { prospect: 'acme.example', ref: 'earlier', title: 'Earlier', player: 'cleo', at: '2026-11-18T10:00:00Z' },
  ];
  const evaluator = createEvaluator({ client: async () => gate(), run: async ({ prompt }) => {
    const key = prompt.includes('Meeting evidence') ? 'meeting' : prompt.includes('Earlier') ? 'earlier' : 'later'; const done = deferred(); releases.set(key, done); await done.promise;
    return { tier: 'minimal', rationale: 'Useful' };
  } });
  const pass = syncOutreach({ store, source: { replies: async () => rows, meetings: async () => [{ prospect: 'meeting.example', ref: 'meeting', title: 'Meeting evidence', player: 'ada', at: '2026-11-18T11:30:00Z' }] }, judge: { evaluator }, now: AT });
  await until(() => releases.size === 3); releases.get('later').resolve(); releases.get('meeting').resolve(); releases.get('earlier').resolve();
  assert.deepEqual(await pass, { reply: 1, meeting: 1 });
  assert.equal((await store.ledgerRows())[0].player, 'cleo');
});


test('an unclassified earlier notice cannot block a known later deal; retry is a duplicate', async (t) => {
  const { store } = await testStore(t, AT); let limited = true;
  const source = { signedDocs: async () => notices() };
  const judge = { classifySignal: async ({ ref }) => {
    if (limited && ref === 'early') throw Object.assign(new Error('usage limit'), { transient: true });
    return signalRuling;
  } };
  const first = await syncSignals({ store, source, judge });
  assert.equal(first.waitingCount, 1); assert.equal(first.judged, 1); assert.equal(first.counted, 1);
  assert.equal((await store.ledgerRows())[0].player, 'ada');
  limited = false;
  assert.equal((await syncSignals({ store, source, judge })).counted, 0);
  assert.equal((await store.ledgerRows()).length, 1);
  assert.equal((await store.ledgerRows())[0].player, 'ada');
});

test('known classification and gate survive score failure, preserving earliest deal ownership', async (t) => {
  const { store } = await testStore(t, AT); let limited = true, classifications = 0, gates = 0;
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
  const { store } = await testStore(t, AT); const releases = new Map();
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

test('all pending signals enter the capped pool rather than the former twenty-row batch', async (t) => {
  const { store } = await testStore(t, AT); const releases = [];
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

test('an overlapping signals pass respects another worker scoring the known earlier notice', async (t) => {
  const { store } = await testStore(t, AT); const done = deferred(); let started = false;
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

test('known earlier pending prospect blocks later owner, not an unrelated completed prospect',async(t) => {
  const {store}=await testStore(t,AT), hold=deferred();
  const rows=[
    {prospect:'acme.example',ref:'early',title:'early',player:'cleo',at:'2026-11-18T10:00:00Z'},
    {prospect:'acme.example',ref:'late',title:'late',player:'ada',at:'2026-11-18T11:00:00Z'},
    {prospect:'other.example',ref:'other',title:'other',player:'ada',at:AT},
  ];
  const pass=syncOutreach({store,source:{replies:async()=>rows,meetings:async()=>[]},now:AT,judge:{evaluator:{
    evaluate:async(event)=>{if(event.title==='early')await hold.promise;return {kind:event.kind,ref:event.ref,gateModel:'g',gateVersion:'v',
      relevant:true,category:'customer',gateAnswers:[],scoreModel:'s',scoreVersion:'v',tier:'minimal',points:2,rationale:'Useful',scorePending:false};},
  }}});
  await until(async()=>(await store.ledgerRows()).some((r)=>r.ref==='other.example:reply'));
  assert.equal((await store.ledgerRows()).some((r)=>r.ref==='acme.example:reply'),false);
  hold.resolve();await pass;
  assert.equal((await store.ledgerRows()).find((r)=>r.ref==='acme.example:reply').player,'cleo');
});

test('scoped Gmail outage still scores committed cached replies and never calls Calendar',async(t)=>{
  const {store}=await testStore(t,AT),reads=[];
  const cached={prospect:'acme.example',ref:'cached',title:'Cached reply',player:'ada',at:AT};
  const source={
    prepare(options){assert.deepEqual(options.mailboxes,['ada']);},
    status:async()=>[{player:'ada',pending:true,retryAt:Date.now()+60000}],
    mailboxes:()=>[
      {player:'ada',replies:async()=>{reads.push('ada');throw Object.assign(new Error('quota'),{rows:[cached]});},
        meetings:async()=>{throw new Error('must not call Calendar');}},
      {player:'cleo',replies:async()=>{reads.push('cleo-cache');return[];},meetings:async()=>{throw new Error('inactive Calendar');}},
    ],
  };
  const result=await syncOutreach({store,source,now:AT,mailboxes:['ada'],calendar:false});
  assert.equal(result.reply,1);assert.deepEqual(result.unread,['ada']);
  assert.equal((await store.ledgerRows())[0].player,'ada');
  assert.equal(await store.getState('outreach_synced_at:ada'),null);
  assert.equal(await store.getState('outreach_synced_at:cleo'),null);
  assert.deepEqual(reads,['ada','cleo-cache']);
});

test('fresh source adapters scope actual Gmail/Calendar reads and share one refresh for replies/signatures',async(t)=>{
  const {store}=await testStore(t,AT),calls=[],instances=[];
  const createSource=()=>{
    const instance=instances.length;instances.push(instance);
    let scope=new Set(),pass=null,refreshed=false;
    const refresh=(player)=>{
      if(!scope.has(player))return;
      if(!refreshed){calls.push('gmail:'+player+':'+instance);refreshed=true;}
    };
    return{
      prepare({mailboxes,now}){scope=new Set(mailboxes);if(pass!==now){pass=now;refreshed=false;}},
      status:async()=>[{player:'ada',pending:false},{player:'cleo',pending:false}],
      mailboxes:()=>['ada','cleo'].map((player)=>({player,
        replies:async()=>{refresh(player);return[];},
        signedDocs:async()=>{refresh(player);return[];},
        meetings:async()=>{calls.push('calendar:'+player+':'+instance);return[];},
      })),
    };
  };
  const handlers=createSourceHandlers({store,createSource,now:()=>new Date(AT)});
  await Promise.all([handlers.gmail({player:'ada'}),handlers.calendar({player:'cleo'})]);
  assert.equal(instances.length,2);
  assert.deepEqual(calls.sort(),['calendar:cleo:1','gmail:ada:0']);
  assert.equal(await store.getState('meetings_synced_at:ada'),null);
  assert.equal(await store.getState('meetings_synced_at:cleo'),new Date(AT).toISOString());
  assert.equal(await store.getState('outreach_synced_at:ada'),new Date(AT).toISOString());
  assert.equal(await store.getState('outreach_synced_at:cleo'),null);
});


test('Calendar retries from history, then resumes from each player’s own successful checkpoint', async (t) => {
  const { store } = await testStore(t, AT);
  const gmailCheckpoint = '2026-11-17T12:00:00.000Z';
  await store.setState('outreach_synced_at:ada', gmailCheckpoint);
  await store.setState('outreach_synced_at', gmailCheckpoint);
  const old = new Date(Date.parse(historyStart()) + 86_400_000).toISOString();
  const reads = [];
  let unavailable = true;
  const source = { mailboxes: () => ['ada', 'ben'].map((player) => ({
    player,
    meetings: async (since) => {
      reads.push([player, since]);
      if (unavailable) throw new Error('calendar unavailable');
      return [old, gmailCheckpoint].filter((at) => at >= since).map((at) => ({
        at, player, prospect: `buyer-${at.slice(0, 10)}.example`, ref: `${player}:${at}`, title: 'Customer meeting',
      }));
    },
  })) };
  const run = (player) => syncOutreach({ store, source, now: AT, gmail: false, mailboxes: [player] });
  await assert.rejects(run('ada'), /calendar unavailable/);
  assert.equal(await store.getState('meetings_synced_at:ada'), null);
  unavailable = false;
  assert.equal((await run('ada')).meeting, 2);
  assert.equal((await run('ada')).meeting, 0);
  await run('ben');
  assert.deepEqual(reads, [
    ['ada', historyStart()], ['ada', historyStart()], ['ada', sinceDate(AT)], ['ben', historyStart()],
  ]);
  assert.equal(await store.getState('outreach_synced_at:ada'), gmailCheckpoint);
  assert.equal(await store.getState('outreach_synced_at'), gmailCheckpoint);
});
