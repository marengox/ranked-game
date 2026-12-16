import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import { createHmac } from 'node:crypto';
import { testStore, TEST_PLAYERS } from '../engine/helpers.js';
import { createLive } from '../../src/engine/live.js';
import { createHandler, LAUNCH_WEEK } from './harness.js';
import { createProcessing } from '../../src/engine/processing.js';
import { createGame, PgGameStore, SYSTEM } from '../../src/game/index.js';
import { readBoard } from '../../src/engine/view.js';
import { loadEngine } from '../../src/engine/config.js';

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
  // The demo needs a signed-in user too (sessions replace the proxy), but not a player.
  const outsider={'x-forwarded-user':'outside@northwind.example'};
  assert.equal((await fetch(base+'live?demo=1')).status,401);
  assert.equal((await fetch(base+'live?demo=1',{headers:outsider})).status,204);
  assert.equal((await(await fetch(base+'versions?demo=1',{headers:outsider})).json()).boardVersion,'demo');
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
  assert.equal(after.worldVersion,before.worldVersion, 'scoring alone does not invalidate the Village');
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

test('publication skips inactive recipients, retries a failed store write, then materializes once after trophies', async (t) => {
  const { store, clock, db } = await testStore(t, AT, { players: TEST_PLAYERS.filter((p) => p.id !== 'cleo') });
  const board = () => readBoard(store, clock.at);
  const game = createGame({ db: new PgGameStore(store), board, now: () => clock.at, launchWeek: LAUNCH_WEEK });
  await store.award({ player: 'ada', eventAt: AT, points: 1, kind: 'pr', ref: 'before-deactivation' });
  await game.act(SYSTEM, { type: 'grant', key: 'grant:ada:diamond-circlet', payload: {
    player: 'ada', item: 'diamond-circlet', week: LAUNCH_WEEK, reason: 'Earlier promotion',
  } });
  const oldGrants = await game.db.grants();
  await store.query("UPDATE players SET active = false WHERE id = 'ada'");
  await loadEngine(db);
  // Every participant qualifies for a new boss drop; the former player sorts before ben.
  await store.syncRaidGoals('2026-11-01', [{ text: 'Finish the project', status: 'hit' }]);
  const publications = [];
  const processing = createProcessing({ store, game, now: () => clock.at, feed: {
    materialize: async () => publications.push((await game.db.events()).map((e) => e.type)),
  } });
  t.after(() => processing.close());
  await store.award({ player: 'ben', eventAt: AT, points: 2, kind: 'pr', ref: 'publish' });
  const head = async () => (await store.query('SELECT board_version, published_version FROM processing_head WHERE id=1')).rows[0];
  await store.query("ALTER TABLE game_grants ADD CONSTRAINT reject_test_grant CHECK (player <> 'ben')");
  await processing.publish();
  const pending = await head();
  assert.notEqual(pending.board_version, pending.published_version);
  assert.deepEqual(publications, []);
  await store.query('ALTER TABLE game_grants DROP CONSTRAINT reject_test_grant');
  await processing.publish();
  await processing.publish();
  const done = await head();
  assert.equal(done.published_version, pending.board_version);
  assert.deepEqual(publications, [['grant', 'grant', 'home.trophies']]);
  const grants = await game.db.grants();
  assert.deepEqual(grants.filter((g) => g.player === 'ada'), oldGrants);
  assert.equal(grants.filter((g) => g.player === 'ben').length, 1);
  assert.deepEqual((await board()).players.map((p) => p.id).sort(), ['ada', 'ben']);
});
