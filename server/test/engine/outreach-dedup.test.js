// Per-party dedup and first-to-reach credit, through offer() on the real Store: outreach, reply and meeting count once
// per party (one email address or one LinkedIn profile); qualified and deal once per signed document with a
// counterparty; each stage goes to whoever reached it first and is never reassigned; parties scored under the old
// per-thread keys are not scored again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { fromPGlite } from '../../src/core/db.js';
import { migrate } from '../../src/core/migrate.js';
import { Store } from '../../src/engine/store.js';
import { createOutreachPipeline } from '../../src/engine/outreach-pipeline.js';
import { configure, conversation, outbound, inbound, meeting, notice, folder, scriptedJudge } from './helpers.js';

const AT = '2026-11-18T12:00:00Z';
const pipelineFor = (store, clock, judge = null) => createOutreachPipeline({ store, judge, now: () => clock.at });
const rows = async (store) => (await store.ledgerRows()).filter((r) => r.kind === 'outreach').map((r) => [r.player, r.ref]).sort();
const busy = () => Object.assign(new Error('usage limit'), { transient: true });
async function fresh(t) {
  const db = fromPGlite(new PGlite());
  await migrate(db); await db.exec("SET timezone = 'UTC'"); await configure(db);
  t.after(() => db.close());
  const clock = { at: new Date(AT) };
  return { db, clock, store: new Store(db, { now: () => clock.at }) };
}
// A LinkedIn conversation: the player wrote to a profile and the profile answered.
const linkedin = (ref, player, profile, at) => ({
  channel: 'linkedin', ref, title: '', player, owner: `${player}-profile`,
  participants: [{ role: 'player', identity: `${player}-profile` }, { role: 'party', identity: profile }],
  messages: [{ sender: `${player}-profile`, to: [profile], at: new Date(Date.parse(at) - 3_600_000).toISOString(), text: 'Hi' }, { sender: profile, to: [`${player}-profile`], at, text: 'Hello' }],
});
// Only the player's opening message: an outreach without a reply.
const opened = (ref, player, party, at) => conversation(ref, player, [{ from: `${player}@northwind.example`, to: [party], at }]);

test('outreach, reply and meeting count once per party: more threads add nothing, three people at a company count three times', async (t) => {
  const { store, clock } = await fresh(t);
  const receipt = await pipelineFor(store, clock).offer([
    outbound('t1', 'ada', 'pat@acme.example', '2026-11-18T09:00:00Z'),
    outbound('t2', 'ada', 'pat@acme.example', '2026-11-18T10:00:00Z'),
    outbound('t3', 'ada', 'kim@acme.example', '2026-11-18T10:00:00Z'),
    inbound('t4', 'ada', 'lee@acme.example', '2026-11-18T10:00:00Z'),
    meeting('m1', 'ada', 'pat@acme.example', '2026-11-18T11:00:00Z'),
    meeting('m2', 'ada', 'pat@acme.example', '2026-11-18T11:30:00Z'),
    // The same person on LinkedIn is a separate party: the channels are never linked.
    linkedin('li1', 'ada', 'pat-profile', '2026-11-18T10:00:00Z'),
  ]);
  assert.deepEqual(receipt, { counted: 8, rejected: 3, waiting: 0 });
  assert.deepEqual(await rows(store), [
    ['ada', 'kim@acme.example:outreach'], ['ada', 'kim@acme.example:reply'], ['ada', 'lee@acme.example:reply'],
    ['ada', 'pat-profile:outreach'], ['ada', 'pat-profile:reply'],
    ['ada', 'pat@acme.example:meeting'], ['ada', 'pat@acme.example:outreach'], ['ada', 'pat@acme.example:reply'],
  ]);
  // The earliest thread holds each stage, and the company is still the prospect it is grouped and excluded under.
  const pat = (await store.query("SELECT ref, prospect FROM outreach WHERE entry_key = 'pat@acme.example' AND stage = 'outreach'")).rows[0];
  assert.deepEqual(pat, { ref: 't1:outreach', prospect: 'acme.example' });
});

test('two teammates on one party: the earliest message wins each stage, a later candidate waits, and credit is never reassigned', async (t) => {
  const { store, clock } = await fresh(t);
  let blocked = true;
  const judge = scriptedJudge((event) => { if (blocked && event.ref === 'email:early:outreach') throw busy(); return {}; });
  const pipeline = pipelineFor(store, clock, judge);
  // Ada wrote to Pat first and got no answer; Cleo wrote later and Pat answered Cleo.
  const first = await pipeline.offer([opened('early', 'ada', 'pat@acme.example', '2026-11-18T08:00:00Z'), outbound('late', 'cleo', 'pat@acme.example', '2026-11-18T10:00:00Z')]);
  assert.deepEqual(first, { counted: 1, rejected: 0, waiting: 2, reason: 'usage limit' }, 'Cleo\'s outreach waits behind Ada\'s');
  assert.deepEqual(await rows(store), [['cleo', 'pat@acme.example:reply']], 'a reply in her own conversation is hers');
  blocked = false;
  assert.deepEqual(await pipeline.offer([]), { counted: 1, rejected: 1, waiting: 0 });
  assert.deepEqual(await rows(store), [['ada', 'pat@acme.example:outreach'], ['cleo', 'pat@acme.example:reply']]);
  // An even earlier message seen after the stage settled changes nothing.
  assert.deepEqual(await pipeline.offer([outbound('earliest', 'ben', 'pat@acme.example', '2026-11-18T07:00:00Z')]), { counted: 0, rejected: 2, waiting: 0 });
  assert.deepEqual(await rows(store), [['ada', 'pat@acme.example:outreach'], ['cleo', 'pat@acme.example:reply']]);
});

test('one signed document counts once however many notices name it; two documents with one counterparty count twice', async (t) => {
  const { store, clock } = await fresh(t);
  const judge = { classifySignal: async () => ({ stage: 'deal', counterparty: 'Acme Ltd', reason: 'Signed', promptVersion: 'v', model: 'm' }) };
  const pipeline = pipelineFor(store, clock, judge);
  const signed = (ref, player, at, document) => notice(ref, player, at, 'Order form completed', { document });
  assert.equal((await pipeline.offer([signed('gmail:a1', 'ada', '2026-11-16T10:00:00Z', 'envelope:one')])).counted, 1);
  // The same document seen again (a teammate's copy, a reminder) adds no deal; the teammate who received it is credited.
  assert.equal((await pipeline.offer([signed('gmail:b1', 'ben', '2026-11-16T10:00:05Z', 'envelope:one'), signed('gmail:a2', 'ada', '2026-11-17T09:00:00Z', 'envelope:one')])).counted, 1);
  // A second document with the same counterparty the next day is another deal: there is no cooldown.
  assert.equal((await pipeline.offer([signed('gmail:a3', 'ada', '2026-11-17T10:00:00Z', 'envelope:two')])).counted, 1);
  // Ben's mailbox has seen Acme by now, so the second deal is his too.
  assert.deepEqual(await rows(store), [['ada', 'acme#envelope:one:deal'], ['ada', 'acme#envelope:two:deal@ada'], ['ben', 'acme#envelope:one:deal@ben'], ['ben', 'acme#envelope:two:deal@ben']]);
  assert.equal((await store.query("SELECT count(*)::int AS n FROM outreach WHERE stage = 'deal'")).rows[0].n, 2);
});

test('a customer folder is a qualified signal, never a deal, so a signed deal with that customer counts once', async (t) => {
  const { store, clock } = await fresh(t);
  const judge = { classifySignal: async () => ({ stage: 'deal', counterparty: 'Example Customer', reason: 'Signed', promptVersion: 'v', model: 'm' }) };
  const pipeline = pipelineFor(store, clock, judge);
  // Even an adapter that states a deal for a folder gets a qualified signal.
  await pipeline.offer([folder('f1', 'Example Customer', '2026-11-16T10:00:00Z'), { ...folder('f2', 'Other Customer', '2026-11-16T10:00:00Z'), stage: 'deal' }]);
  await pipeline.offer([notice('gmail:n1', 'ada', '2026-11-16T11:00:00Z', 'Order form completed', { document: 'envelope:x' })]);
  const stages = (await store.query('SELECT prospect, stage, source FROM outreach ORDER BY prospect, stage')).rows;
  assert.deepEqual(stages, [
    { prospect: 'example customer', stage: 'deal', source: 'signed' },
    { prospect: 'example customer', stage: 'qualified', source: 'drive' },
    { prospect: 'other customer', stage: 'qualified', source: 'drive' },
  ]);
});

test('parties scored under the old per-thread keys are not scored again; ambiguous old keys stay valid', async (t) => {
  // A database as it was before party keys: 097 not applied yet, with rows the old pipeline wrote.
  const db = fromPGlite(new PGlite());
  t.after(() => db.close());
  await migrate(db); await db.exec("SET timezone = 'UTC'"); await configure(db);
  await db.exec(`DROP INDEX outreach_dedup_key; ALTER TABLE outreach DROP COLUMN dedup_key;
    DROP INDEX outreach_candidates_key; ALTER TABLE outreach_candidates DROP COLUMN entry_key;
    CREATE INDEX outreach_candidates_order ON outreach_candidates (prospect, stage, occurred_at);
    DELETE FROM schema_migrations WHERE version = '099_party_dedup';`);
  const old = (entryKey, prospect, stage, ref, source = 'email') => db.query(`INSERT INTO outreach (entry_key, prospect, stage, status, occurred_at, source, ref, title)
    VALUES ($1, $2, $3, 'counted', '2026-11-14T10:00:00Z', $5, $4, 'Old')`, [entryKey, prospect, stage, ref, source]);
  const settled = (ref, prospect, stage, parties, source = 'email') => db.query(`INSERT INTO outreach_candidates (source, ref, prospect, stage, occurred_at, payload, state, settled)
    VALUES ($5, $1, $2, $3, '2026-11-14T10:00:00Z', $4, 'ready', true)`, [ref, prospect, stage, JSON.stringify({ source, ref, prospect, stage,
    ...(source === 'calendar' ? { participants: parties.map((identity) => ({ role: 'party', identity })) } : { conversation: { participants: [{ role: 'player', identity: 'ada@northwind.example' }, ...parties.map((identity) => ({ role: 'party', identity }))] } }) }), source]);
  // A thread with one outside person maps to that person; a free-mail key is the address; a thread with two people does not map.
  await old('acme.example#t1', 'acme.example', 'outreach', 't1:outreach'); await settled('t1:outreach', 'acme.example', 'outreach', ['pat@acme.example']);
  await old('acme.example#t1', 'acme.example', 'reply', 't1'); await settled('t1', 'acme.example', 'reply', ['pat@acme.example']);
  await old('jo@gmail.com#t2', 'jo@gmail.com', 'outreach', 't2:outreach');
  await old('globex.example#t3', 'globex.example', 'outreach', 't3:outreach'); await settled('t3:outreach', 'globex.example', 'outreach', ['sam@globex.example', 'max@globex.example']);
  await old('initech.example', 'initech.example', 'meeting', 'm1', 'calendar'); await settled('m1', 'initech.example', 'meeting', ['kim@initech.example'], 'calendar');
  await migrate(db);
  const clock = { at: new Date(AT) };
  const store = new Store(db, { now: () => clock.at });
  const receipt = await pipelineFor(store, clock).offer([
    outbound('n1', 'ada', 'pat@acme.example', '2026-11-18T10:00:00Z'),
    opened('n2', 'ada', 'jo@gmail.com', '2026-11-18T10:00:00Z'),
    opened('n3', 'ada', 'sam@globex.example', '2026-11-18T10:00:00Z'),
    meeting('m2', 'ada', 'kim@initech.example', '2026-11-18T10:00:00Z'),
  ]);
  assert.deepEqual(receipt, { counted: 1, rejected: 4, waiting: 0 });
  assert.deepEqual(await rows(store), [['ada', 'sam@globex.example:outreach']]);
});
