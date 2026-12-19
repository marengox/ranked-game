
import test from 'node:test';
import assert from 'node:assert/strict';
import { MailboxPass, OutreachSource } from '../../../src/connectors/google/outreach.js';
import { GoogleClient } from '../../../src/connectors/google/client.js';
import { createGoogleHandlers } from '../../../src/connectors/google/sync.js';
import { createOutreachPipeline } from '../../../src/engine/outreach-pipeline.js';
import { testStore, conversation, inbound, meeting, scriptedJudge } from '../../engine/helpers.js';

const owner = 'ada@northwind.example';
const since = '2026-10-01T00:00:00Z';
const memory = () => { const values = new Map(); return { getState: async k => values.get(k) ?? null, setState: async (k,v) => values.set(k,v) }; };
const message = (id, from, subject = 'Hello', at = '2026-11-01T12:00:00Z') => ({ id, internalDate: String(Date.parse(at)), snippet: 'Evidence', payload: { headers: [{ name: 'From', value: from }, { name: 'Subject', value: subject }] } });
const thread = id => ({ id, messages: [message(id+'a', owner, 'Hello', '2026-10-31T12:00:00Z'), message(id+'b','pat@acme.com'), message(id+'s','notice@docusign.net','Completed: MSA')] });
function fixture(overrides = {}) {
  const calls = [];
  const google = { get: async (who, scope, raw) => {
    const url = new URL(raw); calls.push(url.pathname + url.search);
    if (url.pathname.endsWith('/profile')) return { historyId: '100' };
    if (url.pathname.endsWith('/messages')) return { messages: [{ id:'a', threadId:'t' }] };
    if (url.pathname.includes('/threads/')) return thread(url.pathname.split('/').at(-1));
    if (url.pathname.endsWith('/history')) return { historyId:'101', history: [] };
    throw new Error('Unexpected request');
  }, listEvents: async () => ({ items: [] }), ...overrides };
  return { google, calls };
}
const make = (google, store, extra = {}) => new MailboxPass({ google, player: 'ada', owner, store, since, ...extra });
// One pass over the mailbox: { conversations, signed }, or the Gmail error.
const read = async (box) => { const result = await box.refreshAll(); if (result.error) throw result.error; return result; };
const handlersFor = (store, google, judge = null, players = [{ id: 'ada', email: owner }]) =>
  createGoogleHandlers({ store, judge, createSource: () => new OutreachSource({ google, players }), now: () => new Date('2026-11-18T12:00:00Z') });

test('one durable scan serves both consumers; unchanged passes use history only, even after restart', async () => {
  const store = memory(), { google, calls } = fixture();
  const box = make(google, store);
  assert.equal((await read(box)).conversations.length, 1);
  assert.equal((await read(box)).signed.length, 1);
  assert.equal(calls.filter(x=>x.includes('/threads/')).length, 1);
  const restarted = make(google, store);
  await read(restarted); await read(restarted);
  assert.equal(calls.filter(x=>x.includes('/messages?')).length, 1);
  assert.equal(calls.filter(x=>x.includes('/history?')).length, 1);
  assert.equal(JSON.parse(await store.getState('gmail_mailbox:'+owner)).consumed, '101');
});

test('history pages and duplicate changes fetch each changed thread once; observed push never consumes', async () => {
  const store = memory(), f = fixture(); await read(make(f.google,store));
  await store.setState('gmail_history:'+owner, JSON.stringify({historyId:'999'}));
  const asked = [];
  const google = { ...f.google, get: async (...args) => {
    const u = new URL(args[2]);
    if (u.pathname.endsWith('/history')) { asked.push(u.searchParams.get('startHistoryId')); return u.searchParams.has('pageToken') ? {historyId:'120',history:[{messagesAdded:[{message:{id:'b',threadId:'u'}}]}]} : {historyId:'120',nextPageToken:'p2',history:[{messagesAdded:[{message:{id:'b',threadId:'u'}}]}]}; }
    return f.google.get(...args);
  }};
  await read(make(google,store));
  assert.deepEqual(asked,['100','100']);
  assert.equal(f.calls.filter(x=>x.includes('/threads/u?')).length,1);
  assert.equal(JSON.parse(await store.getState('gmail_mailbox:'+owner)).consumed,'120');
});

test('bounded bootstrap checkpoints pages and thread work; no candidate escapes before chronological backlog complete', async () => {
  const store = memory(), f = fixture();
  const google = { ...f.google, get: async (...args) => {
    const u = new URL(args[2]);
    if(u.pathname.endsWith('/messages')) return u.searchParams.has('pageToken') ? {messages:[{threadId:'c'}]} : {messages:[{threadId:'a'},{threadId:'b'}],nextPageToken:'next'};
    return f.google.get(...args);
  }};
  for (let i=0;i<3;i++) {
    const box=make(google,store,{maxCalls:2});
    try { await read(box); } catch(e) { assert.equal(e.transient,true); }
  }
  const state=JSON.parse(await store.getState('gmail_mailbox:'+owner));
  assert.equal(state.consumed,'100'); assert.equal(Object.keys(state.conversations).length,3);
});

test('expired history recovers with paged bootstrap, keeping old cursor until durable completion', async () => {
  const store=memory(), f=fixture(); await read(make(f.google,store));
  const google={...f.google,get:async (...args)=>{
    if(new URL(args[2]).pathname.endsWith('/history')) throw Object.assign(new Error('expired'),{status:404});
    return f.google.get(...args);
  }};
  await assert.rejects(read(make(google,store,{maxCalls:2})), /checkpoint/);
  assert.equal(JSON.parse(await store.getState('gmail_mailbox:'+owner)).consumed,'100');
  await read(make(google,store));
  assert.equal(JSON.parse(await store.getState('gmail_mailbox:'+owner)).consumed,'100');
});

test('shared persistent 429 cooldown honors retry-after, retains cursor and recovers without sleeps', async () => {
  const store=memory(), f=fixture(); let now=1000, fail=true, hits=0;
  const google={...f.google,get:async (...args)=>{ hits++; if(fail) throw Object.assign(new Error('safe quota'),{status:429,retryAfterMs:120000,reason:'userRateLimitExceeded',endpoint:'gmail.messages.list'}); return f.google.get(...args); }};
  const logs=[], box=make(google,store,{now:()=>now,random:()=>0,log:(...x)=>logs.push(x)});
  await assert.rejects(read(box), /safe quota/);
  await assert.rejects(read(box), /cooldown/);
  await assert.rejects(read(make(google,store,{now:()=>now})), /cooldown/);
  assert.equal(hits,1); assert.equal(JSON.parse(await store.getState('gmail_mailbox:'+owner)).consumed,undefined);
  assert.equal(logs[0][1].reason,'userRateLimitExceeded');
  now+=120001; fail=false;
  assert.equal((await read(make(google,store,{now:()=>now}))).conversations.length,1);
});

test('Google errors expose only safe endpoint/reason and retry-after, never error text or credentials', async () => {
  const client=new GoogleClient({now:()=>new Date(0),tokenFor:async()=>'SECRET_TOKEN',fetch:async()=>({ok:false,status:429,headers:{get:()=> '120'},json:async()=>({error:{message:'SECRET email body',errors:[{reason:'userRateLimitExceeded'}]}})})});
    await assert.rejects(client.get(owner,'scope','https://gmail.googleapis.com/gmail/v1/users/me/messages?q=SECRET'), e=>{
    assert.equal(e.reason,'userRateLimitExceeded'); assert.equal(e.retryAfterMs,120000);
    assert.equal(e.endpoint,'gmail.messages.list'); assert.doesNotMatch(e.message,/SECRET|ada@/); return true;
  });
});

test('Gmail 429 does not prevent real Calendar meeting ingestion; failed model does not roll back Gmail cursor', async t => {
  const {store}=await testStore(t,'2026-11-18T12:00:00Z'), f=fixture();
  const google={...f.google,get:async()=>{throw Object.assign(new Error('quota'),{status:429});},listEvents:async()=>({items:[{id:'meeting',summary:'Intro',end:{dateTime:'2026-11-17T12:00:00Z'},attendees:[{email:owner},{email:'pat@acme.com'}]}]})};
  const handlers=handlersFor(store,google);
  assert.ok((await handlers.gmail({player:'ada'})).retryAt, 'the unread mailbox is retried');
  assert.deepEqual(await handlers.calendar({player:'ada'}), {});
  assert.deepEqual((await store.ledgerRows()).map((r)=>r.ref),['pat@acme.com#meeting:meeting']);
});

test('failed thread fetch retains consumed cursor and durable staged evidence, then resumes without refetch', async () => {
  const store=memory(), f=fixture(); await read(make(f.google,store));
  let broken=true, fetched=[];
  const google={...f.google,get:async (...args)=>{
    const u=new URL(args[2]);
    if(u.pathname.endsWith('/history')) return {historyId:'200',history:[{messagesAdded:[{message:{threadId:'a'}},{message:{threadId:'b'}}]}]};
    if(u.pathname.includes('/threads/')) { const id=u.pathname.split('/').at(-1); fetched.push(id); if(id==='b' && broken) throw Object.assign(new Error('unavailable'),{status:503}); }
    return f.google.get(...args);
  }};
  const box=make(google,store,{now:()=>0,random:()=>0});
  await assert.rejects(read(box), /unavailable/);
  let state=JSON.parse(await store.getState('gmail_mailbox:'+owner));
  assert.equal(state.consumed,'100'); assert.deepEqual(Object.keys(state.work.conversations),['a']);
  broken=false;
  await read(make(google,store,{now:()=>1e9}));
  state=JSON.parse(await store.getState('gmail_mailbox:'+owner));
  assert.equal(state.consumed,'200'); assert.deepEqual(fetched,['a','b','b']);
});

test('403 safe quota reasons share cooldown with evidence lookups; checkpoint exhaustion is not quota', async () => {
  const store=memory(), f=fixture(); let hits=0;
  const google={...f.google,get:async()=>{hits++; throw Object.assign(new Error('quota'),{status:403,reason:'userRateLimitExceeded'});}};
  const box=make(google,store,{now:()=>0});
  await assert.rejects(read(box), /quota/);
  await assert.rejects(box.messageIds('anything'), /cooldown/);
  assert.equal(hits,1);
  const fresh=memory();
  await assert.rejects(read(make(f.google,fresh,{maxCalls:1})),/checkpoint/);
  assert.equal(JSON.parse(await fresh.getState('gmail_mailbox:'+owner)).retryAt,undefined);
});

test('model failure leaves Gmail consumed, holds a later reply to the same party behind the delayed one, and retries beyond watermark', async t => {
  const {store}=await testStore(t,'2026-11-18T12:00:00Z'), f=fixture();
  const google={...f.google,get:async (...args)=>{
    const u=new URL(args[2]);
    if(u.pathname.endsWith('/messages')) return {messages:[{threadId:'early'},{threadId:'late'}]};
    if(u.pathname.includes('/threads/')) { const id=u.pathname.split('/').at(-1), value=thread(id); value.messages=value.messages.slice(0,2); value.messages[1].internalDate=String(Date.parse(id==='early'?'2026-11-01T12:00:00Z':'2026-11-17T12:00:00Z')); return value; }
    return f.google.get(...args);
  }};
  let blocked=true;
  const judge={evaluator:{evaluate:async event=>{
    if(event.ref==='email:early' && blocked) throw Object.assign(new Error('model busy'),{transient:true});
    return {kind:event.kind,ref:event.ref,relevant:true,points:1,tier:'minimal',gateAnswers:[],rationale:'Relevant',gateVersion:'test',gateModel:'test'};
  }}};
  const handlers=handlersFor(store,google,judge);
  assert.ok((await handlers.gmail({player:'ada'})).retryAt, 'the delayed thread asks for a retry');
  assert.deepEqual((await store.ledgerRows()).map((r)=>r.ref),[], 'the later reply to Pat waits behind the earlier one, so it cannot take the stage');
  assert.equal((await store.query('SELECT state FROM gmail_mailboxes')).rows[0].state.consumed,'100');
  await store.setState('outreach_synced_at:ada','2026-11-18T12:00:00Z');
  blocked=false;
  assert.deepEqual(await handlers.outreach({}), {}, 'the delayed thread retries beyond the overlap watermark and awards');
  const rows=(await store.query("SELECT entry_key, occurred_at FROM outreach WHERE prospect='acme.com' AND stage='reply' ORDER BY occurred_at")).rows;
  assert.equal(rows.length,1, 'a reply counts once per party, for the earliest thread');
  assert.equal(new Date(rows[0].occurred_at).toISOString(),'2026-11-01T12:00:00.000Z');
});

test('outbound outreach and inbound replies both score per thread, and v1 mailbox caches re-bootstrap once', async t => {
  const {store}=await testStore(t,'2026-11-18T12:00:00Z');
  // Seed a legacy v1 cache missing v:2 so MailboxCache re-bootstraps it
  await store.setState('gmail_mailbox:'+owner, JSON.stringify({ consumed: '50', replies: {}, signed: {} }));
  const outboundThread = {
    id: 'out1',
    messages: [{ id: 'm1', internalDate: String(Date.parse('2026-11-10T10:00:00Z')), snippet: 'Intro', payload: { headers: [{ name: 'From', value: owner }, { name: 'To', value: 'buyer@fabrikam.example' }, { name: 'Subject', value: 'Northwind engineering' }] } }],
  };
  const inboundThread = {
    id: 'in1',
    messages: [
      { id: 'm2', internalDate: String(Date.parse('2026-11-11T09:00:00Z')), snippet: 'Can we chat?', payload: { headers: [{ name: 'From', value: 'founder@contoso.io' }, { name: 'To', value: owner }, { name: 'Subject', value: 'Data center design' }] } },
      { id: 'm3', internalDate: String(Date.parse('2026-11-11T10:00:00Z')), snippet: 'Happy to!', payload: { headers: [{ name: 'From', value: owner }, { name: 'To', value: 'founder@contoso.io' }, { name: 'Subject', value: 'Re: Data center design' }] } },
    ],
  };
  const google = {
    get: async (_who, _scope, raw) => {
      const u = new URL(raw);
      if (u.pathname.endsWith('/profile')) return { historyId: '99' };
      if (u.pathname.endsWith('/messages')) return { messages: [{ threadId: 'out1' }, { threadId: 'in1' }] };
      if (u.pathname.includes('/threads/out1')) return outboundThread;
      if (u.pathname.includes('/threads/in1')) return inboundThread;
      throw new Error('Unexpected ' + raw);
    },
    listEvents: async () => ({ items: [] }),
  };
  assert.deepEqual(await handlersFor(store, google, scriptedJudge()).gmail({ player: 'ada' }), {});
  assert.deepEqual((await store.ledgerRows()).map((r) => r.ref).sort(), ['buyer@fabrikam.example:outreach', 'founder@contoso.io:reply']);
});

test('a scoped pass does not wake an unrelated mailbox and reports checkpoint/cooldown status', async () => {
  const store=memory(), f=fixture(), asked=[];
  const google={...f.google,get:async (...args)=>{asked.push(args[0]);return f.google.get(...args);}};
  const source=new OutreachSource({google,players:[{id:'ada',email:owner},{id:'cleo',email:'cleo@northwind.example'}]});
  const pass=source.ingestPass({store,since,now:'pass',mailboxes:['ada']});
  for (const {pass: box} of pass.passes) await read(box);
  assert.deepEqual([...new Set(asked)],[owner]);
  const status=await pass.status();
  assert.equal(status[0].pending,false); assert.equal(status[1].bootstrapPending,true);
});

test('a stage never earns more than its own value: a reply thread about a signed SAFE is one reply point, a meeting stays a meeting', async t => {
  const {store}=await testStore(t,'2026-11-18T12:00:00Z');
  const judge={evaluator:{evaluate:async event=>({kind:event.kind,ref:event.ref,relevant:true,points:50,tier:'exceptional',gateAnswers:[],rationale:'The thread confirms a signed SAFE.',gateVersion:'v',gateModel:'m'})}};
  await createOutreachPipeline({store,judge,now:()=>new Date('2026-11-18T12:00:00Z')}).offer([
    inbound('t1','ada','jo@angel.example','2026-11-17T10:00:00Z',{title:'Wiring instructions'}),
    conversation('t2','ada',[{from:owner,to:['jo@angel.example'],at:'2026-11-16T10:00:00Z'}],{title:'Intro'}),
    meeting('m1','ada','jo@angel.example','2026-11-17T12:00:00Z'),
  ]);
  const rows=(await store.query("SELECT ref, points::float8 AS points FROM ledger WHERE kind='outreach' ORDER BY ref")).rows;
  assert.deepEqual(rows,[{ref:'jo@angel.example#m1:meeting',points:5},{ref:'jo@angel.example:outreach',points:1},{ref:'jo@angel.example:reply',points:1}]);
});
