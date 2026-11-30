import test from 'node:test';
import assert from 'node:assert/strict';
import { testStore } from './helpers.js';
import { createProcessing, readVersions, readActivity } from '../../src/engine/processing.js';
import { createSourceHandlers } from '../../src/engine/sources.js';
import { parseLogins } from '../../src/engine/github-intake.js';
import { judgePrs } from '../../src/engine/judge-work.js';
import { syncOutreach } from '../../src/engine/sync.js';

const AT = '2026-11-18T12:00:00Z';
const deferred = () => { let resolve; const promise=new Promise((r) => {resolve=r;}); return {promise,resolve}; };
async function until(check) {
  for(let i=0;i<300;i++) { if(await check()) return; await new Promise((r) => setTimeout(r,5)); }
  assert.fail('Timed out waiting for processing');
}
const pr = (number) => ({repo:'northwind/r',number,player:'cleo',author:'z',title:'PR'+number,url:'u',mergedAt:AT,isRevert:false,reverts:null});
const ruling = {size:'S',summary:'work',reason:'useful',promptVersion:'v',model:'m'};
const award = (store,ref) => store.award({player:'cleo',eventAt:AT,points:2,kind:'pr',ref});

test('score and durable revision roll back together; outreach cannot commit without its award', async(t) => {
  const {store}=await testStore(t,AT);
  const before=await readVersions(store);
  await assert.rejects(store.tx(async(db) => {await award(db,'rollback');throw new Error('crash');}),/crash/);
  assert.equal((await store.ledgerRows()).length,0);
  assert.equal((await readVersions(store)).boardVersion,before.boardVersion);
  const connect=store.pool.connect;
  store.pool.connect=async() => {
    const client=await connect();
    return {...client,query:(sql,args) => /INSERT INTO ledger/.test(sql) ? Promise.reject(new Error('disk unavailable')) : client.query(sql,args)};
  };
  await assert.rejects(store.recordAutomatic({prospect:'acme.example',stage:'reply',at:AT,source:'gmail',ref:'a'}),/disk/);
  assert.equal((await store.query('SELECT * FROM outreach')).rows.length,0);
  assert.equal((await readVersions(store)).boardVersion,before.boardVersion);
});

test('durable requests deduplicate receipts, survive restart, and ack only the captured generation',async(t) => {
  const {store,clock}=await testStore(t,AT);
  const hold=deferred(); let calls=0;
  const handlers={gmail:async() => {calls++; if(calls===1) await hold.promise;}};
  const first=createProcessing({store,handlers,now:()=>clock.at});
  await first.request('gmail:cleo',{player:'cleo'},{receipt:'delivery'});
  await first.request('gmail:cleo',{player:'cleo'},{receipt:'delivery'});
  first.close(); await first.wait();
  const next=createProcessing({store,handlers,now:()=>clock.at});
  await next.drainJobs(); await until(()=>calls===1);
  await next.request('gmail:cleo',{player:'cleo'},{receipt:'second'});
  hold.resolve();
  await until(async() => (await store.query("SELECT completed FROM processing_jobs")).rows[0].completed===1);
  let row=(await store.query('SELECT requested,completed FROM processing_jobs')).rows[0];
  assert.equal(row.requested,2);assert.equal(row.completed,1);
  await next.drainJobs();await next.wait();
  row=(await store.query('SELECT requested,completed FROM processing_jobs')).rows[0];
  assert.equal(calls,2);assert.equal(row.completed,2);
  next.close();
});

test('expired source lease is fenced: a paused old worker cannot acknowledge a newer generation',async(t)=>{
  const {store,clock}=await testStore(t,AT),old=deferred(),current=deferred();
  let oldStarted=false,currentStarted=false;
  const first=createProcessing({store,now:()=>clock.at,handlers:{gmail:async()=>{oldStarted=true;await old.promise;}}});
  const second=createProcessing({store,now:()=>clock.at,handlers:{gmail:async()=>{currentStarted=true;await current.promise;}}});
  await first.request('gmail:cleo');
  await first.drainJobs();await until(()=>oldStarted);
  await second.request('gmail:cleo');
  await store.query("UPDATE processing_jobs SET lease_until='2000-01-01' WHERE key='gmail:cleo'");
  await second.drainJobs();await until(()=>currentStarted);
  const owner=(await store.query("SELECT lease_owner FROM processing_jobs")).rows[0].lease_owner;
  old.resolve();await first.wait();
  const row=(await store.query("SELECT lease_owner,completed FROM processing_jobs")).rows[0];
  assert.equal(row.lease_owner,owner);assert.equal(row.completed,0);
  current.resolve();await second.wait();
  assert.equal((await store.query("SELECT completed FROM processing_jobs")).rows[0].completed,2);
  first.close();second.close();
});

test('a failed job acknowledgement retains intent and retries its idempotent committed score',async(t)=>{
  const {store,clock}=await testStore(t,AT);let calls=0,fail=true;
  const query=store.query.bind(store);
  store.query=(sql,args)=>{
    if(fail&&sql.startsWith('UPDATE processing_jobs SET completed')){fail=false;return Promise.reject(new Error('ack transport failed'));}
    return query(sql,args);
  };
  const handlers={github:async()=>{calls++;await award(store,'one-score');}};
  const first=createProcessing({store,handlers,now:()=>clock.at});
  await first.request('github:one');await first.drainJobs();await first.wait();first.close();
  assert.equal((await store.ledgerRows()).length,1);
  const row=(await query('SELECT requested,completed,retry_at FROM processing_jobs')).rows[0];
  assert.equal(row.completed,0);clock.at=new Date(row.retry_at);
  const restored=createProcessing({store,handlers,now:()=>clock.at});
  await restored.drainJobs();await restored.wait();restored.close();
  assert.equal(calls,2);assert.equal((await store.ledgerRows()).length,1);
  assert.equal((await query('SELECT completed FROM processing_jobs')).rows[0].completed,1);
});

test('held mailbox lane does not block a fast source or publication; failed jobs retain retry intent',async(t) => {
  const {store,clock}=await testStore(t,AT), hold=deferred();
  const published=[];
  const p=createProcessing({store,now:()=>clock.at,handlers:{
    gmail:async()=>hold.promise,
    github:async()=>award(store,'fast'),
    calendar:async()=>{throw new Error('raw-token-secret');},
  },game:{refreshGrants:async()=>{published.push((await store.ledgerRows()).length);}}});
  await p.request('gmail:cleo');await p.request('github:one');await p.request('calendar:cleo');
  await p.drainJobs();await until(async()=>(await store.ledgerRows()).length===1);
  await p.publish();assert.ok(published.includes(1));
  await until(async()=>(await store.query("SELECT last_error FROM processing_jobs WHERE key='calendar:cleo'")).rows[0].last_error);
  const activity=await p.activity();
  assert.equal(activity.items.find((x)=>x.id==='source:calendar:cleo').state,'delayed');
  assert.ok(!JSON.stringify(activity).includes('raw-token'));
  hold.resolve();await p.wait();p.close();
});

test('publisher observes fast committed PR before unrelated slow model/batch finishes',async(t) => {
  const {store,clock}=await testStore(t,AT),hold=deferred();let slowStarted=false,completed=false;
  await store.upsertPr(pr(1));await store.upsertPr(pr(2));
  const observed=[];
  const p=createProcessing({store,now:()=>clock.at,pollMs:5,game:{refreshGrants:async()=>{observed.push((await store.ledgerRows()).map((r)=>r.ref));}}});
  t.after(async()=>{p.close();await p.wait();});
  p.start();
  const batch=judgePrs({store,github:{prDetails:async(_r,n)=>({number:n})},judge:{sizePr:async({number})=>{
    if(number===1){slowStarted=true;await hold.promise;}return ruling;
  }}}).then(()=>{completed=true;});
  await until(()=>slowStarted);
  await until(()=>observed.some((rows)=>rows.includes('northwind/r#2')));
  assert.equal(completed,false);assert.equal((await store.getPr('northwind/r',1)).size,null);
  hold.resolve();await batch;
});

test('known earlier pending prospect blocks later owner, not an unrelated completed prospect',async(t) => {
  const {store}=await testStore(t,AT), hold=deferred();
  const rows=[
    {prospect:'acme.example',ref:'early',title:'early',player:'cleo',at:'2026-11-18T10:00:00Z'},
    {prospect:'acme.example',ref:'late',title:'late',player:'ben',at:'2026-11-18T11:00:00Z'},
    {prospect:'other.example',ref:'other',title:'other',player:'ben',at:AT},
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

test('exact PR source never searches and bypasses unrelated backlog',async(t) => {
  const {store}=await testStore(t,AT);
  await store.upsertPr(pr(1));
  const calls=[];
  const github={mergedPr:async(repo,number)=>({...pr(number),repo,author:'z'}),prDetails:async(_r,n)=>{calls.push(n);return{};},
    mergedSince:async()=>{throw new Error('must not search');}};
  const h=createSourceHandlers({store,github,judge:{sizePr:async()=>ruling},org:'marengox',logins:parseLogins('cleo=z'),batch:1});
  await h.github({repo:'northwind/r',number:99});
  assert.deepEqual(calls,[99]);assert.equal((await store.getPr('northwind/r',1)).size,null);
});

test('clock publication rechecks daily grants with no scores; board, game and activity versions are distinct',async(t) => {
  const {store,clock}=await testStore(t,'2026-11-18T23:59:59Z');let grants=0;
  const p=createProcessing({store,now:()=>clock.at,game:{refreshGrants:async()=>{grants++;}}});
  await p.tick();const before=await p.versions();
  clock.at=new Date('2026-11-18T23:58:01Z');
  const intraday=await p.versions();
  assert.notEqual(intraday.boardVersion,before.boardVersion);
  assert.equal(intraday.gameVersion,before.gameVersion);
  clock.at=new Date('2026-11-19T00:00:01Z'); // 16:00 Pacific game close
  await p.tick();const after=await p.versions();
  assert.notEqual(before.boardVersion,after.boardVersion);assert.equal(before.gameVersion,after.gameVersion);
  assert.equal(after.gameVersion,'0');assert.equal(grants,2);
  await store.upsertPr(pr(3));const status=await readActivity(store,{now:()=>clock.at});
  assert.equal(status.items[0].state,'detected');assert.ok(!('lp' in status.items[0]));
  await award(store,'no-grant');await p.publish();
  assert.equal((await p.versions()).gameVersion,'0');
  p.close();await p.wait();
});
