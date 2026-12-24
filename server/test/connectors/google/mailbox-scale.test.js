import test from 'node:test';
import assert from 'node:assert/strict';
import { MailboxCache } from '../../../src/connectors/google/mailbox.js';
import { createOutreachPipeline } from '../../../src/engine/outreach-pipeline.js';
import { Store } from '../../../src/engine/store.js';
import { testStore, inbound } from '../../engine/helpers.js';

const owner = 'ada@northwind.example';
const at = '2026-11-17T12:00:00.000Z';

// Observe both sides of the actual SQL boundary, including transaction queries.
function meter(db) {
  const calls = [];
  const wrap = db => ({
    query: async (sql, params) => {
      const result = await db.query(sql, params);
      calls.push({ sql, bytes: Buffer.byteLength(JSON.stringify([params, result.rows])) });
      return result;
    },
    tx: db.tx && (fn => db.tx(tx => fn(wrap(tx)))),
  });
  return { store: new Store(wrap(db)), calls };
}

test('80 changed threads checkpoint in batches independent of 15,000 cached threads', async t => {
  const { db } = await testStore(t);
  await db.query('INSERT INTO gmail_mailboxes VALUES ($1,$2)', [owner, '{"v":2,"consumed":"10"}']);
  await db.query(`INSERT INTO gmail_evidence SELECT $1,'conversations','old-' || n,'2026-01-01',
    jsonb_build_object('title', repeat('z',200), 'reader', 2) FROM generate_series(1,15000) n`, [owner]);
  const { store, calls } = meter(db);
  const ids = Array.from({length:80}, (_, i) => 't' + i);
  const cache = new MailboxCache({ store, owner, since: at, extract: ({id}) => ({ conversations: [{ref:id, at}] }),
    get: async url => new URL(url).pathname.endsWith('/history')
      ? {historyId:'11',history:[{messagesAdded:ids.map(threadId => ({message:{threadId}}))}]}
      : {id:new URL(url).pathname.split('/').at(-1)},
  });
  await cache.refresh();
  assert.equal((await cache.read()).consumed, '11');
  assert.equal((await cache.evidence({ conversations: at })).conversations.length, 80);
  assert.ok(calls.filter(c => c.sql.startsWith('UPDATE gmail_mailboxes')).length <= 5);
  assert.ok(calls.reduce((n,c) => n + c.bytes, 0) < 80_000, 'no historical payload crosses the SQL boundary');
  assert.equal((await db.query('SELECT count(*)::int AS n FROM gmail_evidence')).rows[0].n, 15080);
});

test('legacy in-flight evidence migrates once, remains private until consumed, and is readable for attribution', async t => {
  const { store } = await testStore(t);
  const key = 'gmail_mailbox:' + owner;
  await store.setState(key, JSON.stringify({v:2, consumed:'10', replies:{old:{at,ref:'old'}},
    work:{mode:'history',baseline:'10',latest:'11',done:true,pending:['next'],seen:{first:true}, replies:{first:{ref:'first',at}}}}));
  const attribution = async () => (await store.gmailAttributionEvidence([{id:'ada',email:owner}])).mailboxes[0];
  assert.deepEqual((await attribution()).replies.map(r => r.ref), ['old']);
  assert.equal(await store.getState(key), null);
  const fetched = [];
  const cache = new MailboxCache({store, owner, since:at,
    get: async url => { fetched.push(new URL(url).pathname); return {}; },
    extract: () => ({ replies:[{ref:'next',at}] }),
  });
  await cache.refresh();
  assert.equal((await cache.read()).consumed,'11');
  assert.deepEqual(fetched,['/gmail/v1/users/me/threads/next']);
  const box = await attribution();
  assert.equal(box.player,'ada');
  assert.deepEqual(box.replies.map(r => r.ref).sort(), ['first','next','old']);
});

test('40 offered conversations share one candidate upsert; settlement runs once per party and stage', async t => {
  const {db} = await testStore(t);
  const {store,calls} = meter(db);
  const conversations = Array.from({length:40}, (_,i) => inbound('t'+i, 'ada', 'pat@acme.com', at));
  const receipt = await createOutreachPipeline({ store, now: () => new Date('2026-11-18T12:00:00Z') }).offer(conversations);
  assert.deepEqual(receipt, { counted: 1, rejected: 39, waiting: 0 }, 'one reply per party');
  assert.equal(calls.filter(c => c.sql.startsWith('INSERT INTO outreach_candidates')).length,1);
  assert.equal(calls.filter(c => c.sql.includes('FROM outreach_candidates') && c.sql.includes('FOR UPDATE')).length,1);
});
