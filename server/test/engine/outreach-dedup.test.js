// Per-party dedup and first-to-reach credit, through offer() on the real Store: outreach, reply and meeting count once
// per party (one email address or one LinkedIn profile); qualified once per counterparty; deal once per signed
// document. Each stage goes to whoever reached it first and is never reassigned; parties scored under the old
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

test('outreach and reply count once per party, follow-up meetings each count, and three people at a company count three times', async (t) => {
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
  assert.deepEqual(receipt, { counted: 9, rejected: 2, waiting: 0 });
  assert.deepEqual(await rows(store), [
    ['ada', 'kim@acme.example:outreach'], ['ada', 'kim@acme.example:reply'], ['ada', 'lee@acme.example:reply'],
    ['ada', 'pat-profile:outreach'], ['ada', 'pat-profile:reply'],
    ['ada', 'pat@acme.example#m1:meeting'], ['ada', 'pat@acme.example#m2:meeting'],
    ['ada', 'pat@acme.example:outreach'], ['ada', 'pat@acme.example:reply'],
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

const ndaJudge = { classifySignal: async () => ({ stage: 'qualified', counterparty: 'Acme Ltd', reason: 'NDA', promptVersion: 'v', model: 'm' }) };
const nda = (id, player, at, document = `message:${id}@clerky.com`) =>
  notice(`gmail:${id}`, player, at, 'Acme NDA has been fully signed', { document, sender: 'docs@clerky.com' });

test('qualified counts once across a customer folder, duplicate NDA emails and later folders', async (t) => {
  const { store, clock } = await fresh(t);
  const pipeline = pipelineFor(store, clock, ndaJudge);
  await pipeline.offer([folder('first', 'Acme', '2026-11-16T08:00:00Z')]);
  const copies = [nda('a', 'ada', '2026-11-16T10:00:00Z'), nda('b', 'ada', '2026-11-16T10:00:01Z')];
  assert.deepEqual(await pipeline.offer(copies), { counted: 0, rejected: 2, waiting: 0 });
  await pipeline.offer([...copies, folder('later', 'Acme LLC', '2026-11-17T10:00:00Z')]);
  assert.deepEqual(await rows(store), [['ada', 'acme#drive:first:qualified']]);
  assert.equal((await store.weeklyScores())[0].score, 15);
});

test('qualification identity: spacing variants in the same import share the earliest folder', async (t) => {
  const { store, clock } = await fresh(t);
  await pipelineFor(store, clock).offer([
    folder('later', 'Northwind', '2026-11-17T10:00:00Z'),
    folder('earlier', 'North Wind', '2026-11-16T10:00:00Z'),
  ]);
  assert.deepEqual(await rows(store), [['ada', 'north wind#drive:earlier:qualified']]);
});

test('qualification identity: a substring is not a customer alias', async (t) => {
  const { store, clock } = await fresh(t);
  const pipeline = pipelineFor(store, clock);
  await pipeline.offer([folder('a', 'Brightline', '2026-11-16T10:00:00Z')]);
  await pipeline.offer([folder('b', 'Brightline Dental', '2026-11-17T10:00:00Z')]);
  assert.deepEqual(await rows(store), [['ada', 'brightline dental#drive:b:qualified'], ['ada', 'brightline#drive:a:qualified']]);
});

test('qualification identity: changing the canonical alias preserves a previous qualification', async (t) => {
  const { store, clock } = await fresh(t);
  await pipelineFor(store, clock).offer([folder('first', 'Acme', '2026-11-16T08:00:00Z')]);
  const pipeline = createOutreachPipeline({ store, judge: ndaJudge, now: () => clock.at, aliases: 'acme.example=Acme|Acme Ltd' });
  await pipeline.offer([nda('second', 'ada', '2026-11-17T08:00:00Z')]);
  await pipeline.offer([folder('third', 'acme.example', '2026-11-18T08:00:00Z')]);
  assert.deepEqual(await rows(store), [['ada', 'acme#drive:first:qualified']]);
});

test('an NDA can qualify first; only a copy of that same notice can add its co-recipient', async (t) => {
  const { store, clock } = await fresh(t);
  const pipeline = pipelineFor(store, clock, ndaJudge);
  await pipeline.offer([
    folder('later', 'Acme', '2026-11-16T11:00:00Z'),
    nda('other', 'cleo', '2026-11-16T10:00:01Z'),
    nda('first', 'ada', '2026-11-16T10:00:00Z'),
  ]);
  await pipeline.offer([nda('copy', 'ben', '2026-11-16T10:00:02Z', 'message:first@clerky.com')]);
  assert.deepEqual(await rows(store), [
    ['ada', 'acme#message:first@clerky.com:qualified'],
    ['ben', 'acme#message:first@clerky.com:qualified@ben'],
  ]);
  assert.equal((await store.query("SELECT * FROM outreach WHERE stage = 'qualified'")).rows.length, 1);
});

test('previously qualified counterparties stay qualified across an upgrade without changing ledger references', async (t) => {
  const { db, store, clock } = await fresh(t);
  await db.exec(`DELETE FROM schema_migrations WHERE version = '104_qualified_counterparty';
    INSERT INTO outreach (entry_key, dedup_key, prospect, stage, source, ref, status, occurred_at) VALUES
      ('acme#drive:f', 'acme#drive:f', 'acme', 'qualified', 'drive', 'drive:f', 'counted', '2026-11-16T08:00:00Z'),
      ('acme#message:a', 'acme#message:a', 'acme', 'qualified', 'signed', 'gmail:a', 'counted', '2026-11-16T09:00:00Z');
    INSERT INTO ledger (player, week, points, kind, ref, event_at)
      SELECT 'ada', '2026-11-20', 15, 'outreach', entry_key || ':qualified', occurred_at FROM outreach;
    INSERT INTO outreach_candidates (source, ref, prospect, stage, occurred_at, entry_key, payload, state)
      VALUES ('drive', 'drive:g', 'acme', 'qualified', '2026-11-17T10:00:00Z', 'acme#drive:g',
        '{"source":"drive","ref":"drive:g","stage":"qualified","prospect":"acme","player":"ada","at":"2026-11-17T10:00:00Z","key":"acme#drive:g"}', 'ready');`);
  await migrate(db);
  const pipeline = pipelineFor(store, clock, ndaJudge);
  assert.equal((await pipeline.offer([nda('b', 'ada', '2026-11-18T10:00:00Z')])).counted, 0);
  assert.deepEqual((await db.query("SELECT entry_key FROM outreach WHERE stage='qualified' AND dedup_key='acme'")).rows, [{ entry_key: 'acme#drive:f' }]);
  assert.deepEqual(await rows(store), [['ada', 'acme#drive:f:qualified'], ['ada', 'acme#message:a:qualified']]);
  assert.equal((await db.query("SELECT entry_key FROM outreach_candidates WHERE ref = 'drive:g' AND settled")).rows[0].entry_key, 'acme');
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
  assert.deepEqual(receipt, { counted: 2, rejected: 3, waiting: 0 });
  assert.deepEqual(await rows(store), [['ada', 'kim@initech.example#m2:meeting'], ['ada', 'sam@globex.example:outreach']]);
});

test('stagesOf credits a teammate replying to an inbound contact-form thread opened by an internal alias', async () => {
  const { stagesOf } = await import('../../src/engine/outreach-pipeline.js');
  const thread = {
    channel: 'email', ref: 'web-lead-1', title: 'Site for Marengo', player: 'emil', owner: 'emil@northwind.example',
    participants: [
      { role: 'player', identity: 'contact@northwind.example', name: 'Northwind' },
      { role: 'player', identity: 'emil@northwind.example', name: 'Emil' },
      { role: 'party', identity: 'alex@agentwebstudy.com', name: 'Alex' },
    ],
    messages: [
      { sender: 'contact@northwind.example', to: ['contact@northwind.example'], at: '2026-12-17T17:33:50Z', text: 'New site lead from alex@agentwebstudy.com' },
      { sender: 'emil@northwind.example', to: ['alex@agentwebstudy.com'], at: '2026-12-17T19:00:55Z', text: 'Hi Alex, happy to look at the site.' },
    ],
  };
  const stages = stagesOf(thread, { since: '2026-12-05T00:00:00Z' });
  assert.deepEqual(stages.map((s) => [s.stage, s.party, s.prospect]), [['outreach', 'alex@agentwebstudy.com', 'agentwebstudy.com']]);
  // When Alex answers, reply counts too.
  const withAnswer = { ...thread, messages: [...thread.messages, { sender: 'alex@agentwebstudy.com', to: ['emil@northwind.example'], at: '2026-12-17T20:00:00Z', text: 'Great, here is the KMZ.' }] };
  assert.deepEqual(stagesOf(withAnswer, { since: '2026-12-05T00:00:00Z' }).map((s) => [s.stage, s.party]), [
    ['outreach', 'alex@agentwebstudy.com'],
    ['reply', 'alex@agentwebstudy.com'],
  ]);
});

// A follow-up on a conversation older than the history: the first message from the history start on is that party's
// outreach and their first answer after it the reply; a reply already counted under the usual rule is kept.
test('a follow-up on a conversation from before the history counts as outreach, then the answer as the reply', async () => {
  const { stagesOf } = await import('../../src/engine/outreach-pipeline.js');
  const since = '2026-12-05T00:00:00.000Z', me = 'emil-profile', them = 'party-profile';
  const chat = (ref, messages) => ({ channel: 'linkedin', ref, player: 'emil', owner: me,
    participants: [{ role: 'player', identity: me }, { role: 'party', identity: them }],
    messages: messages.map(([who, at]) => ({ sender: who === 'me' ? me : them, at, text: 'x' })) });
  // what offer() keeps: the stages from the history start on
  const stages = (c) => stagesOf(c, { since }).filter((e) => e.at >= since).map((e) => [e.stage, e.at.slice(0, 10), Boolean(e.continued)]);
  // Bob: opened Dec 2, followed up Dec 5
  assert.deepEqual(stages(chat('bob', [['me', '2026-12-02T10:00:00Z'], ['me', '2026-12-05T09:00:00Z']])), [['outreach', '2026-12-05', true]]);
  // Kaleb: outreach and reply Dec 1, a message Dec 3, a follow-up Dec 6: outreach on Dec 6, no reply yet
  assert.deepEqual(stages(chat('kaleb', [['me', '2026-12-01T10:00:00Z'], ['them', '2026-12-01T12:00:00Z'], ['me', '2026-12-03T10:00:00Z'], ['me', '2026-12-06T11:00:00Z']])),
    [['outreach', '2026-12-06', true]]);
  // Victoria: started Nov 13; Emil wrote Dec 5 and she answered: outreach and reply
  assert.deepEqual(stages(chat('victoria', [['me', '2026-11-13T01:00:00Z'], ['them', '2026-11-16T13:00:00Z'], ['me', '2026-12-05T19:12:00Z'], ['them', '2026-12-05T19:19:00Z']])),
    [['outreach', '2026-12-05', true], ['reply', '2026-12-05', true]]);
  // They answered an old message after the start: that reply counts as it always did; Emil's next message is outreach
  assert.deepEqual(stages(chat('zack', [['me', '2026-12-02T10:00:00Z'], ['them', '2026-12-05T08:00:00Z'], ['me', '2026-12-05T09:00:00Z']])),
    [['reply', '2026-12-05', false], ['outreach', '2026-12-05', true]]);
  // A conversation that starts after the history start is unchanged
  assert.deepEqual(stages(chat('new', [['me', '2026-12-05T10:00:00Z'], ['them', '2026-12-05T11:00:00Z']])),
    [['outreach', '2026-12-05', false], ['reply', '2026-12-05', false]]);
  // Only their messages since the start: nothing new
  assert.deepEqual(stages(chat('quiet', [['me', '2026-12-01T10:00:00Z'], ['them', '2026-12-05T11:00:00Z']])), [['reply', '2026-12-05', false]]);
});

test('a follow-up on an old conversation, found after its day closed, counts on its own day', async (t) => {
  const { store, clock } = await fresh(t);
  const { historyStart, dayOf } = await import('../../src/engine/weeks.js');
  const start = Date.parse(historyStart());
  const iso = (ms) => new Date(ms).toISOString();
  const followUp = iso(start + 2 * 3_600_000);
  const c = conversation('old-thread', 'ada', [
    { from: 'ada@northwind.example', to: ['pat@acme.example'], at: iso(start - 3 * 86_400_000), text: 'Hello Pat' },
    { from: 'ada@northwind.example', to: ['pat@acme.example'], at: followUp, text: 'Just following up' },
  ]);
  clock.at = new Date(start + 5 * 86_400_000); // found days later
  await pipelineFor(store, clock).offer([c]);
  const row = (await store.ledgerRows()).find((r) => r.kind === 'outreach');
  assert.ok(row, 'the follow-up counts as outreach');
  assert.equal(row.player, 'ada');
  assert.equal(new Date(row.event_at).toISOString(), followUp);
  assert.equal(row.history, true, 'counted on its own day, as history');
  assert.equal(dayOf(row.event_at), dayOf(followUp));
});

