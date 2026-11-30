import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import { createHmac } from 'node:crypto';
import { testStore } from '../engine/helpers.js';
import { createLive } from '../../src/engine/live.js';
import { createHandler } from '../../src/engine/server.js';
import { createProcessing } from '../../src/engine/processing.js';
import { createHooks } from '../../src/engine/hooks.js';

const AT='2026-11-18T12:00:00Z';
const user={'x-forwarded-user':'cleo@northwind.example'};
async function until(check){for(let i=0;i<100;i++){if(check())return;await new Promise((r)=>setTimeout(r,5));}assert.fail('condition not reached');}
function response(){
  const res=new EventEmitter();res.headersSent=false;res.output=[];
  res.writeHead=(status,headers)=>{res.statusCode=status;res.headers=headers;res.headersSent=true;};
  res.write=(text)=>{res.output.push(text);return true;};
  res.end=()=>{res.writableEnded=true;res.emit('close');};
  res.destroy=()=>{res.destroyed=true;res.emit('close');};
  return res;
}
function request(body,headers={}){const req=Readable.from([Buffer.from(JSON.stringify(body))]);req.method='POST';req.headers=headers;return req;}

test('live routes enforce player auth, isolate demo and invalidate board even without any game grant',async(t)=>{
  const {store,clock}=await testStore(t,AT);
  const p=createProcessing({store,now:()=>clock.at});
  const live=createLive({versions:p.versions,activity:p.activity,pollMs:60000});
  const server=http.createServer(createHandler({store,live,prefix:'/ranked',now:()=>clock.at,log:()=>{}}));
  await new Promise((r)=>server.listen(0,r));const base='http://127.0.0.1:'+server.address().port+'/ranked/api/';
  t.after(async()=>{live.close();p.close();await p.wait();await new Promise((r)=>server.close(r));});
  for(const path of ['live','versions','activity']){
    assert.equal((await fetch(base+path)).status,401);
    assert.equal((await fetch(base+path,{headers:{'x-forwarded-user':'outside@northwind.example'}})).status,403);
  }
  assert.equal((await fetch(base+'live?demo=1')).status,204);
  assert.equal((await(await fetch(base+'versions?demo=1')).json()).boardVersion,'demo');
  const abort=new AbortController();
  const stream=await fetch(base+'live',{headers:user,signal:abort.signal});
  assert.match(stream.headers.get('content-type'),/text\/event-stream/);
  assert.equal(stream.headers.get('x-accel-buffering'),'no');
  const reader=stream.body.getReader();
  const first=new TextDecoder().decode((await reader.read()).value);
  const before=JSON.parse(first.split('data: ')[1].split('\n')[0]);
  assert.equal(before.gameVersion,'0');
  await store.award({player:'cleo',eventAt:AT,points:2,kind:'pr',ref:'no-grant'});
  await live.poll();
  const next=new TextDecoder().decode((await reader.read()).value);
  const after=JSON.parse(next.split('data: ')[1].split('\n')[0]);
  assert.notEqual(after.boardVersion,before.boardVersion);assert.equal(after.gameVersion,before.gameVersion);
  assert.equal(live.size,1);
  abort.abort();await reader.cancel().catch(()=>{});await until(()=>live.size===0);
  assert.equal((await(await fetch(base+'activity',{headers:user})).json()).items.length,0);
});

test('shared live loop drops backpressured/disconnected viewers and closes streams before HTTP shutdown',async()=>{
  let cancels=0;
  const live=createLive({versions:async()=>({boardVersion:'1',gameVersion:'0',activityVersion:'0'}),activity:async()=>({items:[]}),
    setInterval:()=>({unref(){}}),clearInterval:()=>{cancels++;}});
  const slow=response();slow.write=()=>false;
  await live.attach({},slow);assert.equal(live.size,0);assert.ok(slow.writableEnded);
  const res=response();await live.attach({},res);assert.equal(live.size,1);
  live.close();assert.equal(live.size,0);assert.ok(res.writableEnded);assert.equal(cancels,1);
  const stopped=response();await live.attach({},stopped);assert.equal(stopped.statusCode,503);
});

test('signed exact PR webhook persists scoped work before ACK and duplicate delivery is harmless',async(t)=>{
  const {store,clock}=await testStore(t,AT);
  const p=createProcessing({store,now:()=>clock.at,handlers:{github:async()=>{},direct:async()=>{}}});
  const secret='s',body={action:'closed',repository:{full_name:'northwind/r'},pull_request:{number:99,merged:true}};
  const headers={'x-github-event':'pull_request','x-github-delivery':'same',
    'x-hub-signature-256':'sha256='+createHmac('sha256',secret).update(JSON.stringify(body)).digest('hex')};
  let release,entered=false;
  const enqueue=async(...args)=>{await p.request(...args);entered=true;await new Promise((r)=>{release=r;});};
  const hooks=createHooks({store,config:{enabled:true,githubEnabled:true,githubSecret:secret},enqueue});
  const res=response(),pending=hooks(request(body,headers),res,'/hooks/github');
  await until(()=>entered);assert.equal(res.headersSent,false);
  const row=(await store.query('SELECT key,payload FROM processing_jobs')).rows[0];
  assert.equal(row.key,'github:northwind/r#99');assert.deepEqual(row.payload,{repo:'northwind/r',number:99});
  release();await pending;assert.equal(res.statusCode,200);
  const fast=createHooks({store,config:{enabled:true,githubEnabled:true,githubSecret:secret},enqueue:p.request});
  await fast(request(body,headers),response(),'/hooks/github');
  assert.equal((await store.query('SELECT requested FROM processing_jobs')).rows[0].requested,1);
  const failed=createHooks({store,config:{enabled:true,githubEnabled:true,githubSecret:secret},enqueue:async()=>{throw new Error('disk');}});
  const error=response();await failed(request(body,headers),error,'/hooks/github');assert.equal(error.statusCode,500);
  p.close();
});

test('Calendar change enqueues the identified calendar and independent attendance before ACK, never a full sync',async()=>{
  const queued=[];
  const hooks=createHooks({store:{},config:{enabled:true,calendarEnabled:true,calendarToken:'token'},attendance:true,
    players:[{id:'cleo',email:'cleo@northwind.example'}],
    watches:{hasChannel:async()=>true,playerOfChannel:async()=> 'cleo',refreshTimers:async()=>{}},
    enqueue:async(...args)=>{queued.push(args);}});
  const req=request({}, {'x-goog-channel-id':'ours','x-goog-channel-token':'token','x-goog-resource-state':'exists','x-goog-message-number':'7'});
  const res=response();await hooks(req,res,'/hooks/calendar');
  assert.equal(res.statusCode,200);
  assert.deepEqual(queued.map((x)=>x[0]),['calendar:cleo','attendance:scan']);
  assert.equal(queued[0][2].receipt,'calendar:ours:7:cleo');
});
