// Outreach and reply credit each outside person on a thread, once per person across threads for each teammate. The person a thread
// credited when it credited only one keeps the thread's own refs, so what is settled never changes or repeats. Stages an
// upgrade finds in older threads are held back: held-outreach.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createOutreachPipeline, stagesOf } from '../../src/engine/outreach-pipeline.js';
import { conversationRef } from '../../src/engine/conversation.js';
import { setOwnDomains } from '../../src/engine/counterparty-intake.js';
import { listLogs } from '../../src/admin/logs.js';
import { testStore, conversation, scriptedJudge } from './helpers.js';

const AT = '2026-11-18T12:00:00Z';
const ME = 'ada@northwind.example', PAT = 'pat@acme.example', KIM = 'kim@acme.example', LEE = 'lee@globex.example';
const h = (hour) => `2026-11-18T${String(hour).padStart(2, '0')}:00:00Z`;
const stages = (item, options = { since: '2026-11-01T00:00:00.000Z' }) => stagesOf(item, options).map((e) => [e.stage, e.party, e.ref]);
const awards = async (store) => (await store.ledgerRows()).filter((r) => r.kind === 'outreach').map((r) => r.ref).sort();
// A pipeline whose judge records what it was asked.
function setup(store, clock, verdict = () => ({})) {
  const asked = [];
  const judge = scriptedJudge((event) => { asked.push(event.ref); return verdict(event); });
  return { asked, pipeline: createOutreachPipeline({ store, judge, now: () => clock.at }) };
}

test('outreach: each outside person the opening message was addressed to, never teammates or machines', () => {
  const item = conversation('t', 'ada', [
    { from: ME, to: [PAT, 'ben@northwind.example', KIM, 'no-reply@acme.example', LEE], at: h(8) },
    { from: ME, to: [PAT, 'late@acme.example'], at: h(9) },
  ]);
  item.participants.find((p) => p.identity === 'no-reply@acme.example').automated = true;
  const opening = [['outreach', PAT, 't:outreach'], ['outreach', KIM, `t:outreach:${KIM}`], ['outreach', LEE, `t:outreach:${LEE}`]];
  // Whoever the player adds later is someone new (teammate-credit.test.js).
  assert.deepEqual(stages(item), [...opening, ['outreach', 'late@acme.example', 't:outreach:late@acme.example']]);
  assert.deepEqual(stages(item, { since: '2026-11-01T00:00:00.000Z', newcomersSince: h(10) }), opening);
});

test('reply: each outside person who wrote and had an exchange with the player; people only copied in earn nothing', () => {
  // The player opened: Kim and Lee answered, Pat never wrote.
  assert.deepEqual(stages(conversation('t', 'ada', [
    { from: ME, to: [PAT, KIM], at: h(8) }, { from: KIM, to: [ME, PAT, LEE], at: h(9) }, { from: LEE, to: [ME, KIM], at: h(10) }, { from: KIM, to: [ME], at: h(11) },
  ])).filter(([stage]) => stage === 'reply'), [['reply', KIM, 't'], ['reply', LEE, `t:reply:${LEE}`]]);
  // They opened, and the player answered only Kim: Pat wrote but had no exchange, Lee was only copied in.
  const inbound = [{ from: PAT, to: [ME, KIM, LEE], at: h(8) }, { from: KIM, to: [ME, PAT, LEE], at: h(9) }, { from: ME, to: [KIM], at: h(10) }];
  assert.deepEqual(stages(conversation('t', 'ada', inbound)), [['reply', KIM, `t:reply:${KIM}`]]);
  // Answering everyone is an exchange with each who had written, at the moment of the answer.
  const all = stagesOf(conversation('t', 'ada', [...inbound.slice(0, 2), { from: ME, to: [PAT, KIM, LEE], at: h(10) }]), { since: null });
  assert.deepEqual(all.map((e) => [e.party, e.ref, e.at]), [[PAT, 't', '2026-11-18T10:00:00.000Z'], [KIM, `t:reply:${KIM}`, '2026-11-18T10:00:00.000Z']]);
  // The answer went to a reply-to address that never wrote: it is still an answer to whoever wrote.
  assert.deepEqual(stages(conversation('t', 'ada', [{ from: PAT, to: [ME], at: h(8) }, { from: ME, to: ['pat.home@acme.example'], at: h(9) }])), [['reply', PAT, 't']]);
  // An auto-reply is nobody writing.
  assert.deepEqual(stages(conversation('t', 'ada', [{ from: ME, to: [PAT], at: h(8) }, { from: PAT, to: [ME], at: h(9), automated: true }])), [['outreach', PAT, 't:outreach']]);
});

test('LinkedIn groups and conversations from before the history credit each person the same way', () => {
  const chat = (messages) => ({ channel: 'linkedin', ref: 'c', player: 'ada', owner: 'me',
    participants: ['me', 'p1', 'p2', 'p3'].map((identity) => ({ role: identity === 'me' ? 'player' : 'party', identity })),
    messages: messages.map(([sender, at]) => ({ sender, at, text: 'x' })) });
  assert.deepEqual(stages(chat([['me', h(8)], ['p2', h(9)], ['p3', h(10)]])), [
    ['outreach', 'p1', 'c:outreach'], ['outreach', 'p2', 'c:outreach:p2'], ['outreach', 'p3', 'c:outreach:p3'], ['reply', 'p2', 'c'], ['reply', 'p3', 'c:reply:p3']]);
  const since = '2026-11-18T09:30:00.000Z';
  const continued = stagesOf(chat([['me', h(7)], ['p1', h(8)], ['me', h(10)], ['p2', h(11)], ['p1', h(12)]]), { since });
  assert.deepEqual(continued.map((e) => [e.stage, e.party, e.ref, e.at.slice(11, 13), Boolean(e.continued)]), [
    ['reply', 'p2', 'c', '11', false],
    ['outreach', 'p1', 'c:outreach', '10', true], ['outreach', 'p2', 'c:outreach:p2', '10', true], ['outreach', 'p3', 'c:outreach:p3', '10', true],
    ['reply', 'p1', 'c:reply:p1', '12', true]]);
});

test('several people on one thread each count once, also across threads, and the same thread again changes nothing', async (t) => {
  const { store, clock } = await testStore(t, AT);
  const { pipeline, asked } = setup(store, clock);
  const group = conversation('t1', 'ada', [{ from: ME, to: [PAT, KIM, LEE], at: h(8) }, { from: PAT, to: [ME, KIM, LEE], at: h(9) }, { from: KIM, to: [ME, PAT, LEE], at: h(10) }]);
  assert.deepEqual(await pipeline.offer([group]), { counted: 5, rejected: 0, waiting: 0 });
  const expected = [`${KIM}:outreach`, `${KIM}:reply`, `${LEE}:outreach`, `${PAT}:outreach`, `${PAT}:reply`];
  assert.deepEqual(await awards(store), expected);
  const calls = asked.length;
  assert.deepEqual(await pipeline.offer([group]), { counted: 0, rejected: 0, waiting: 0 });
  // Read again in another order: nobody moves to another ref, so nobody is judged twice.
  const reordered = { ...group, participants: [...group.participants].reverse(), messages: group.messages.map((m) => ({ ...m, to: [...m.to].reverse() })) };
  assert.deepEqual(await pipeline.offer([reordered]), { counted: 0, rejected: 0, waiting: 0 });
  assert.equal(asked.length, calls);
  // A new thread to the same people: already counted.
  await pipeline.offer([conversation('t2', 'ada', [{ from: ME, to: [KIM, LEE], at: h(11) }])]);
  assert.deepEqual(await awards(store), expected);
  // A person who joins later is new; the thread's other rows stay as they are.
  await pipeline.offer([{ ...group, participants: [...group.participants, { role: 'party', identity: 'zoe@acme.example' }], messages: [...group.messages, { sender: 'zoe@acme.example', to: [ME], at: h(11), text: 'Hello' }] }]);
  assert.deepEqual(await awards(store), [...expected, 'zoe@acme.example:reply']);
  assert.deepEqual([...new Set((await store.query('SELECT ref FROM outreach_candidates')).rows.map((r) => conversationRef(r.ref)))].sort(), ['t1', 't2']);
});

// A thread as the one-person-per-stage code left it: only the thread's own refs, settled.
async function settledThread(store, clock, item, verdict) {
  const { pipeline } = setup(store, clock, verdict);
  await store.addCandidates(stagesOf(item).filter((e) => e.ref === 'old' || e.ref === 'old:outreach').map((e) => ({ ...e, key: e.party })));
  await pipeline.offer([]);
}
test('a thread settled for someone who is not the first person now keeps that person on its own ref', async (t) => {
  const { store, clock } = await testStore(t, AT);
  const { pipeline, asked } = setup(store, clock);
  const kimFirst = conversation('old', 'ada', [{ from: ME, to: [KIM, PAT], at: h(6) }]);
  await settledThread(store, clock, kimFirst, () => ({ relevant: false }));
  await pipeline.offer([conversation('old', 'ada', [{ from: ME, to: [PAT, KIM], at: h(6) }])]);
  assert.deepEqual(asked, [`email:old:outreach:${PAT}`], 'Kim stays rejected and is not judged again');
  assert.deepEqual(await awards(store), [`${PAT}:outreach`]);
});

test('our other domains are never credited, however a stored conversation or candidate marks them', async (t) => {
  const { store, clock } = await testStore(t, AT, { settings: { 'company.otherDomains': ['old-northwind.example'] } });
  t.after(() => setOwnDomains(['northwind.example']));
  const OURS = 'ada@old-northwind.example', NOTES = 'notes@old-northwind.example';
  const item = conversation('t', 'ada', [{ from: ME, to: [OURS, PAT, NOTES], at: h(8) }, { from: OURS, to: [ME, PAT], at: h(9) }, { from: PAT, to: [ME], at: h(10) }]);
  assert.equal(item.participants.find((p) => p.identity === OURS).role, 'party', 'stored before the domain was known to be ours');
  const { pipeline, asked } = setup(store, clock);
  // A candidate already waiting for our own address is turned down without a model call.
  await store.addCandidates([{ source: 'email', ref: 'w:outreach', stage: 'outreach', party: OURS, prospect: 'old-northwind.example', key: OURS, player: 'ada', at: h(7), title: '' }]);
  await pipeline.offer([item]);
  assert.deepEqual(await awards(store), [`${PAT}:outreach`, `${PAT}:reply`]);
  assert.ok(asked.every((ref) => ref.startsWith('email:t:')), String(asked));
});

test('a thread\'s other people are not its history, and the log lists each person without calling the thread unread', async (t) => {
  const { store, clock, db } = await testStore(t, AT);
  const { pipeline } = setup(store, clock);
  const item = conversation('t1', 'ada', [{ from: ME, to: [PAT, KIM], at: h(8) }, { from: PAT, to: [ME], at: h(9) }]);
  await pipeline.offer([item]);
  const history = (ref) => store.prospectHistory({ parties: ['acme.example'], before: AT, ref });
  for (const ref of ['email:t1', 'email:t1:outreach', `email:t1:outreach:${KIM}`, `email:t1:reply:${KIM}`]) assert.deepEqual(await history(ref), {}, ref);
  assert.equal((await history('email:t2'))['acme.example'].length, 3);
  await db.query("INSERT INTO gmail_mailboxes (owner, state) VALUES ($1, '{}') ON CONFLICT DO NOTHING", [ME]);
  await db.query("INSERT INTO gmail_evidence (owner, kind, ref, occurred_at, payload) VALUES ($1, 'conversations', 't1', $2, $3)", [ME, h(9), JSON.stringify({ ...item, at: h(9) })]);
  await db.query("DELETE FROM outreach_candidates WHERE ref IN ('t1', 't1:outreach')");
  const { players } = await listLogs(db, { days: 3, now: clock.at });
  const entries = players.find((p) => p.id === 'ada').entries.filter((e) => ['candidate', 'read'].includes(e.type));
  assert.deepEqual(entries.map((e) => [e.type, e.party]), [['candidate', KIM]]);
});
