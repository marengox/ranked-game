// Judging a "no" again: an outreach or reply the judge turned down gets one more judgement when a person writes in the
// conversation, on all of it. A yes, an admin's decision, an excluded prospect and a held stage stay as they are.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createOutreachPipeline } from '../../src/engine/outreach-pipeline.js';
import { applyTier, eventDetail, eventId, openDispute } from '../../src/admin/events.js';
import { listLogs, logEntry } from '../../src/admin/logs.js';
import { testStore, conversation, meeting, notice, scriptedJudge } from './helpers.js';

const ME = 'ada@northwind.example', PAT = 'pat@acme.example', NOW = '2026-11-18T12:00:00Z';
const ADMIN = { id: null, email: 'ben@northwind.example' };
const h = (hour, day = 18) => `2026-11-${day}T${String(hour).padStart(2, '0')}:00:00Z`;
const mine = (at, text = 'Hello') => ({ from: ME, to: [PAT], at, text });
const theirs = (at, text = 'Hi', extra = {}) => ({ from: PAT, to: [ME], at, text, ...extra });
const thread = (...messages) => conversation('t', 'ada', messages);
const OPENING = [mine(h(6)), theirs(h(7))];
const NOTHING = { counted: 0, rejected: 0, waiting: 0 };
const awards = async (store) => (await store.ledgerRows()).map((r) => [r.player, r.ref, r.points]);
const sql = readFileSync(new URL('../../migrations/110_joint_meetings_second_look.sql', import.meta.url), 'utf8');

// verdict(event, number of messages it reads) -> what the judge says. asked: [ref, number of messages] per judgement.
async function world(t, verdict) {
  const w = await testStore(t, NOW);
  const asked = [];
  const judge = scriptedJudge((event) => { const n = event.conversation?.messages.length ?? 0; asked.push([event.ref, n]); return verdict(event, n); });
  return { ...w, asked, pipeline: createOutreachPipeline({ store: w.store, judge, now: () => w.clock.at }) };
}
const NO = { relevant: false, category: 'not_relevant', points: 0, tier: 'none', rationale: 'Only small talk.' };

test('a no becomes a yes when something new is said: judged once more on the whole conversation, and counted from then', async (t) => {
  const { store, db, clock, asked, pipeline } = await world(t, (e, n) => (n > 2 ? {} : NO));
  assert.deepEqual(await pipeline.offer([thread(...OPENING)]), { counted: 0, rejected: 2, waiting: 0 });
  assert.deepEqual(await pipeline.offer([thread(...OPENING)]), NOTHING, 'nothing new, nothing judged');
  clock.at = new Date('2026-11-24T12:00:00Z'); // The week has closed.
  const longer = thread(...OPENING, theirs(h(9, 24), 'We would like to buy'), mine(h(10, 24), 'Great'));
  assert.deepEqual(await pipeline.offer([longer]), { counted: 2, rejected: 0, waiting: 0 });
  assert.deepEqual(asked.slice(2).sort(), [['email:t', 4], ['email:t:outreach', 4]], 'the outreach is judged on more than its opening');
  assert.deepEqual((await awards(store)).sort(), [['ada', `${PAT}:outreach`, 1], ['ada', `${PAT}:reply`, 1]]);
  assert.ok((await store.ledgerRows()).every((r) => r.week === '2026-11-27' && !r.history && new Date(r.event_at).toISOString() === '2026-11-24T10:00:00.000Z'));
  // A yes is never judged again.
  assert.deepEqual(await pipeline.offer([thread(...longer.messages.map((m) => ({ from: m.sender, ...m })), theirs(h(11, 24)))]), NOTHING);
  assert.equal(asked.length, 4);

  // The earlier verdict stays on record.
  const [entry] = (await listLogs(db, { days: 3, now: clock.at })).players.find((p) => p.id === 'ada').entries.filter((e) => e.stage === 'reply');
  assert.deepEqual([entry.outcome, entry.flags.includes('judged again after a new message')], ['scored', true]);
  const record = await logEntry(db, entry.id, { now: clock.at });
  assert.deepEqual([record.verdict.relevant, record.earlierVerdicts.map((v) => [v.relevant, v.rationale])], [true, [[false, 'Only small talk.']]]);
  assert.ok(new Date(record.timings.seen_at) >= clock.at, 'timed from the message that had it judged again');
  const detail = await eventDetail(db, eventId('l', 'outreach', `${PAT}:reply`));
  assert.deepEqual(detail.earlierVerdicts.map((v) => v.relevant), [false]);
});

test('a no that stays a no is judged once per new message, not once per pass', async (t) => {
  const { store, clock, asked, pipeline } = await world(t, () => NO);
  await pipeline.offer([thread(...OPENING)]);
  clock.at = new Date(h(20));
  const next = thread(...OPENING, theirs(h(13)));
  assert.deepEqual(await pipeline.offer([next]), { counted: 0, rejected: 2, waiting: 0 });
  assert.deepEqual(await pipeline.offer([next]), NOTHING);
  assert.deepEqual(await pipeline.offer([{ ...next, fullReadAt: h(20) }]), NOTHING, 'nor by a full read again');
  assert.equal(asked.length, 4);
  // Machines say nothing new.
  assert.deepEqual(await pipeline.offer([thread(...OPENING, theirs(h(13)), theirs(h(14), 'Out of office', { automated: true }))]), NOTHING);
  assert.deepEqual(await pipeline.offer([thread(...OPENING, theirs(h(13)), mine(h(15)), theirs(h(16)))]), { counted: 0, rejected: 2, waiting: 0 }, 'two messages in one pass are one judgement');
  assert.equal(asked.length, 6);
  assert.deepEqual(await awards(store), []);
  assert.equal((await store.query("SELECT count(*)::int AS n FROM earlier_verdicts WHERE ref = 'email:t'")).rows[0].n, 2);
});

test('a judge that is away is asked again later, about everything written by then, and nothing is judged twice', async (t) => {
  let away = false;
  const { clock, store, asked, pipeline } = await world(t, (e, n) => { if (away) throw Object.assign(new Error('busy'), { transient: true }); return n > 3 ? {} : NO; });
  await pipeline.offer([thread(...OPENING)]);
  clock.at = new Date(h(20));
  away = true;
  assert.equal((await pipeline.offer([thread(...OPENING, theirs(h(13)))])).waiting, 2);
  away = false; asked.length = 0;
  assert.deepEqual(await pipeline.offer([thread(...OPENING, theirs(h(13)), theirs(h(14)))]), { counted: 2, rejected: 0, waiting: 0 });
  assert.deepEqual(asked.sort(), [['email:t', 4], ['email:t:outreach', 4]]);
  assert.ok((await store.ledgerRows()).every((r) => new Date(r.event_at).toISOString() === '2026-11-18T14:00:00.000Z'));
});

test('an admin\'s decision, a dispute, an excluded prospect and a stage recorded elsewhere are left alone', async (t) => {
  const next = thread(...OPENING, theirs(h(13)));
  const cases = {
    override: async ({ db, clock }) => {
      for (const ref of ['email:t', 'email:t:outreach']) await applyTier(db, eventId('v', 'outreach', ref), { tier: 'small', reason: 'It is business', actor: ADMIN, now: clock.at });
    },
    dispute: async ({ db, users }) => {
      for (const ref of ['email:t', 'email:t:outreach']) await openDispute(db, eventId('v', 'outreach', ref), { user: { id: users.ada, email: ME }, player: { id: 'ada' }, note: 'It is business' });
    },
    excluded: ({ store }) => store.addExcluded('acme.example', 'Known', ADMIN.email),
    recorded: async ({ store }) => {
      for (const stage of ['outreach', 'reply']) await store.recordAutomatic({ prospect: 'acme.example', stage, at: h(8), source: 'email', ref: `other:${stage}`, key: PAT, party: PAT, player: 'ada' });
    },
  };
  for (const [name, decide] of Object.entries(cases)) {
    const w = await world(t, (e, n) => (n > 2 ? {} : NO));
    await w.pipeline.offer([thread(...OPENING)]);
    await decide(w);
    w.clock.at = new Date(h(20));
    const before = await awards(w.store);
    assert.deepEqual(await w.pipeline.offer([next]), NOTHING, name);
    assert.deepEqual([w.asked.length, await awards(w.store)], [2, before], name);
  }
});

test('meetings and signed documents are not judged again', async (t) => {
  const { store, clock, asked, pipeline } = await world(t, () => NO);
  const items = [meeting('call', 'ada', PAT, h(9)), notice('paper', 'ada', h(9), 'Completed: terms', { stage: 'deal', document: 'd1', counterparty: 'Acme' })];
  await pipeline.offer(items);
  const n = asked.length;
  clock.at = new Date(h(20));
  assert.deepEqual(await pipeline.offer([{ ...items[0], at: h(15) }, items[1]]), NOTHING);
  assert.equal(asked.length, n);
  assert.deepEqual(await awards(store), []);
});

test('after an upgrade only a message written since has an earlier no judged again; what is held stays held', async (t) => {
  const w = await world(t, (e, n) => (n > 2 ? {} : NO));
  const { store, db, clock, asked, pipeline } = w;
  await pipeline.offer([thread(...OPENING)]);
  // As the version before left it, with a message its last pass had read and one it had not.
  await db.exec('DROP TABLE scoring_since, meeting_attendees, earlier_verdicts; ALTER TABLE outreach_candidates DROP COLUMN read_through, DROP COLUMN reopened_at');
  await db.query('INSERT INTO gmail_mailboxes (owner) VALUES ($1)', [ME]);
  await store.setState('outreach_synced_at:ada', '2026-11-18T10:00:00.000Z');
  await db.query("INSERT INTO outreach_holds (channel, owner, before, released) VALUES ('email', $1, '2026-11-18T01:00:00Z', true), ('linkedin', 'ada-member', '2026-11-18T01:00:00Z', false)", [ME]);
  const [ledger, candidates] = [await store.ledgerRows(), async () => (await db.query('SELECT source, ref, state, settled, payload FROM outreach_candidates ORDER BY ref')).rows];
  const before = await candidates();
  await db.exec(sql);
  await db.query("UPDATE scoring_since SET since = '2026-11-18T12:00:00Z'");
  assert.deepEqual([await store.ledgerRows(), await candidates()], [ledger, before]);
  assert.deepEqual((await db.query('SELECT channel, before, released FROM outreach_holds ORDER BY channel')).rows.map((r) => [r.channel, new Date(r.before).toISOString(), r.released]),
    [['email', '2026-11-18T10:00:00.000Z', false], ['linkedin', '2026-11-18T01:00:00.000Z', false]], 'email holds move to the last pass before this upgrade');

  clock.at = new Date(h(20));
  // Somebody the version before never saw on the thread: held, not scored because of the upgrade.
  const KIM = 'kim@acme.example';
  const withKim = [...OPENING, { from: KIM, to: [ME], at: h(8) }, theirs(h(11))];
  assert.deepEqual(await pipeline.offer([thread(...withKim)]), NOTHING);
  assert.equal(asked.length, 2);
  assert.deepEqual(await pipeline.offer([thread(...withKim, theirs(h(13)))]), { counted: 2, rejected: 0, waiting: 0 });
  assert.deepEqual((await awards(store)).map((r) => r[1]).sort(), [`${PAT}:outreach`, `${PAT}:reply`]);
});

test('whoever was first credited under the address a relay shares is not paid again under their own', async (t) => {
  const { store, pipeline } = await world(t, () => ({}));
  const SHARED = 'bookface@ycombinator.com', ANA = 'bookface+ana-lee@ycombinator.com', BO = 'bookface+bo-chen@ycombinator.com';
  const relayed = (ref, party, at) => conversation(ref, 'ada', [{ from: party, to: [ME], at: h(at) }, { from: ME, to: [party], at: h(at + 1) }]);
  // The reply counted before people behind the relay were told apart, from Ana's thread.
  const old = conversation('ana', 'ada', [{ from: SHARED, to: [ME], at: h(6), text: 'New messages from Ana Lee\nHi Ada' }, { from: ME, to: [SHARED], at: h(7) }]);
  await store.addCandidates([{ source: 'email', ref: 'ana', stage: 'reply', party: SHARED, prospect: 'ycombinator.com', key: SHARED, at: h(7), player: 'ada', conversation: old }]);
  await pipeline.offer([]);
  assert.deepEqual(await awards(store), [['ada', `${SHARED}:reply`, 1]]);
  assert.deepEqual(await pipeline.offer([relayed('ana', ANA, 6)]), NOTHING, 'the same thread, read the new way');
  assert.equal((await pipeline.offer([relayed('ana-again', ANA, 8), relayed('bo', BO, 9)])).counted, 1);
  assert.deepEqual((await awards(store)).map((r) => r[1]), [`${SHARED}:reply`, `${BO}:reply`]);
});
