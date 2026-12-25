// Each teammate earns outreach and reply with a person in their own exchange, once, and someone new on a thread counts when
// a player writes to them. Both only from the upgrade that brought them on (migration 111): nothing older moves.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createOutreachPipeline, stagesOf } from '../../src/engine/outreach-pipeline.js';
import { eventDetail, eventId, listEvents, rescoreEvent } from '../../src/admin/events.js';
import { testStore, conversation, outbound, inbound, scriptedJudge } from './helpers.js';

const ADA = 'ada@northwind.example', BEN = 'ben@northwind.example';
const PAT = 'pat@acme.example', KIM = 'kim@acme.example', LEE = 'lee@globex.example', ZOE = 'zoe@initech.example';
const h = (hour) => `2026-11-18T${String(hour).padStart(2, '0')}:00:00Z`;
const ADMIN = { id: null, email: 'cleo@northwind.example' };
const NO = { relevant: false, category: 'not_relevant', points: 0, tier: 'none', rationale: 'Only small talk.' };
const sql = readFileSync(new URL('../../migrations/111_teammate_credit.sql', import.meta.url), 'utf8');
const awards = async (store) => (await store.ledgerRows()).filter((r) => r.kind === 'outreach').map((r) => [r.player, r.ref]).sort((a, b) => a.join().localeCompare(b.join()));
const stages = (item, options = {}) => stagesOf(item, { since: '2026-11-01T00:00:00.000Z', ...options }).map((e) => [e.stage, e.party, e.ref]);
const opened = (ref, player, party, at) => conversation(ref, player, [{ from: `${player}@northwind.example`, to: [party], at }]);

// upgrade: when the two rules began here; without it they have always applied.
async function world(t, { verdict = () => ({}), upgrade = null } = {}) {
  const w = await testStore(t, h(20));
  if (upgrade) await w.db.query("INSERT INTO scoring_since (rule, since) VALUES ('teammate_credit', $1), ('thread_newcomers', $1)", [upgrade]);
  const pipeline = createOutreachPipeline({ store: w.store, judge: scriptedJudge(verdict), now: () => w.clock.at });
  // Offers these, then again, then as a full read again: only the first may award anything.
  const offer = async (...items) => {
    const receipt = await pipeline.offer(items);
    const paid = await awards(w.store);
    await pipeline.offer(items);
    await pipeline.offer(items.map((item) => ({ ...item, fullReadAt: h(20) })));
    assert.deepEqual(await awards(w.store), paid, 'read again, nothing is paid again');
    return receipt;
  };
  return { ...w, pipeline, offer };
}

test('two teammates each earn their own outreach and reply with one person, once, on the day of their own message', async (t) => {
  const { store, offer } = await world(t);
  await offer(outbound('a', 'ada', PAT, h(9)), outbound('b', 'ben', PAT, h(11)));
  const both = [['ada', `${PAT}:outreach`], ['ada', `${PAT}:reply`], ['ben', `${PAT}:outreach@ben`], ['ben', `${PAT}:reply@ben`]];
  assert.deepEqual(await awards(store), both);
  const reply = (await store.ledgerRows()).find((r) => r.ref === `${PAT}:reply@ben`);
  assert.equal(new Date(reply.event_at).toISOString(), '2026-11-18T11:00:00.000Z');
  assert.equal((await store.query('SELECT count(*)::int AS n FROM outreach')).rows[0].n, 2, 'one row a stage, the first teammate\'s');
  // More threads with the same person add nothing for either.
  await offer(outbound('a2', 'ada', PAT, h(12)), outbound('b2', 'ben', PAT, h(13)));
  assert.deepEqual(await awards(store), both);
});

test('LinkedIn works the same way', async (t) => {
  const { store, offer } = await world(t);
  const chat = (ref, player, at) => ({ channel: 'linkedin', ref, player, owner: `${player}-member`, title: '',
    participants: [{ role: 'player', identity: `${player}-member` }, { role: 'party', identity: 'pat-member', name: 'Pat Lee' }],
    messages: [{ sender: `${player}-member`, at: h(at), text: 'Hello' }, { sender: 'pat-member', at: h(at + 1), text: 'Hi' }] });
  await offer(chat('c1', 'ada', 8), chat('c2', 'ben', 10));
  assert.deepEqual(await awards(store), [['ada', 'pat-member:outreach'], ['ada', 'pat-member:reply'], ['ben', 'pat-member:outreach@ben'], ['ben', 'pat-member:reply@ben']]);
});

test('one thread in two mailboxes: a line on a colleague\'s opening mail is no outreach, being copied in is nothing, an answer to both is a reply for each', async (t) => {
  const messages = [{ from: BEN, to: [PAT, KIM, ADA], at: h(8) }, { from: ADA, to: [PAT, KIM, BEN], at: h(9) }, { from: PAT, to: [BEN, ADA], at: h(10) }];
  assert.deepEqual(stages(conversation('a', 'ada', messages)), [['reply', PAT, 'a']]);
  const { store, offer } = await world(t);
  await offer(conversation('b', 'ben', messages));
  await offer(conversation('a', 'ada', messages));
  assert.deepEqual(await awards(store), [['ada', `${PAT}:reply@ada`], ['ben', `${KIM}:outreach`], ['ben', `${PAT}:outreach`], ['ben', `${PAT}:reply`]]);
  // Kim answers Ben. Ada, who never wrote to her, is only copied in.
  assert.deepEqual(stages(conversation('c', 'ada', [{ from: ADA, to: [PAT, BEN], at: h(8) }, { from: BEN, to: [PAT, KIM, ADA], at: h(9) }, { from: KIM, to: [BEN, ADA], at: h(10) }])),
    [['outreach', PAT, 'c:outreach']]);
});

test('each is judged on their own conversation: a no for one takes nothing from another, before or after', async (t) => {
  const { store, offer } = await world(t, { verdict: (e) => (e.ref.startsWith('email:no') ? NO : {}) });
  await offer(opened('no-a', 'ada', PAT, h(8)), opened('b', 'ben', PAT, h(9)));
  await offer(opened('no-c', 'cleo', PAT, h(10)));
  assert.deepEqual(await awards(store), [['ben', `${PAT}:outreach`]]);
  await offer(opened('a2', 'ada', PAT, h(11)));
  assert.deepEqual(await awards(store), [['ada', `${PAT}:outreach@ada`], ['ben', `${PAT}:outreach`]]);
});

test('someone new on a thread: writing to them is an outreach; people already on it, only copied in too, are not new', () => {
  const thread = conversation('t', 'ada', [
    { from: PAT, to: [ADA, LEE], at: h(8) },
    { from: ADA, to: [PAT, LEE, KIM], at: h(9) },
    { from: ADA, to: [ZOE], at: h(10) },
    { from: ADA, to: [PAT, LEE, KIM, ZOE], at: h(11) },
  ]);
  const kim = ['outreach', KIM, `t:outreach:${KIM}`], zoe = ['outreach', ZOE, `t:outreach:${ZOE}`], reply = ['reply', PAT, 't'];
  assert.deepEqual(stages(thread), [reply, kim, zoe]);
  assert.deepEqual(stages(thread, { newcomersSince: h(10) }), [reply, zoe], 'only from the upgrade on');
  // The judge reads the thread up to that message, with whoever was on it.
  const seen = stagesOf(thread, { since: null }).find((e) => e.party === KIM);
  assert.ok(seen.conversation.messages.some((m) => m.to.includes(KIM)));
  assert.equal(seen.at, '2026-11-18T09:00:00.000Z');
  // Somebody a colleague brought in is on the thread already.
  assert.deepEqual(stages(conversation('t', 'ada', [{ from: PAT, to: [ADA, BEN], at: h(8) }, { from: BEN, to: [PAT, KIM, ADA], at: h(9) }, { from: ADA, to: [PAT, KIM], at: h(10) }])), [reply]);
});

test('an answer that goes to another address of whoever wrote is not a message to someone new', () => {
  const desk = conversation('t', 'ada', [{ from: 'support@desk.example', to: [ADA], at: h(8) }, { from: ADA, to: ['support+481@desk.example'], at: h(9) }]);
  assert.deepEqual(stages(desk), [['reply', 'support@desk.example', 't']]);
  const named = conversation('t', 'ada', [{ from: PAT, to: [ADA], at: h(8) }, { from: ADA, to: ['pl@home.example'], at: h(9) }]);
  for (const p of named.participants) if (p.role === 'party') p.name = 'Pat Lee';
  assert.deepEqual(stages(named), [['reply', PAT, 't']]);
});

test('someone new is paid once, through more mail to them and their answer', async (t) => {
  const { store, offer } = await world(t);
  const messages = [{ from: PAT, to: [ADA, LEE], at: h(8) }, { from: ADA, to: [PAT, LEE, KIM], at: h(9) }];
  await offer(conversation('t', 'ada', messages));
  assert.deepEqual(await awards(store), [['ada', `${KIM}:outreach`], ['ada', `${PAT}:reply`]]);
  await offer(conversation('t', 'ada', [...messages, { from: ADA, to: [KIM], at: h(10) }, { from: KIM, to: [ADA], at: h(11) }]));
  assert.deepEqual(await awards(store), [['ada', `${KIM}:outreach`], ['ada', `${KIM}:reply`], ['ada', `${PAT}:reply`]]);
});

test('a follow-up on an old conversation counts unless a colleague had written to that person there; then only for the first teammate', async (t) => {
  const old = conversation('t', 'ada', [{ from: BEN, to: [PAT, ADA], at: h(6) }, { from: PAT, to: [BEN, ADA], at: h(7) }, { from: ADA, to: [PAT, KIM], at: h(10) }]);
  assert.deepEqual(stagesOf(old, { since: h(9) }).filter((e) => e.stage === 'outreach').map((e) => [e.party, Boolean(e.joined)]), [[PAT, true], [KIM, false]]);
  const { store } = await world(t);
  const record = (player, party, extra = {}) => store.recordAutomatic({ prospect: 'x.example', stage: 'outreach', at: h(10), source: 'email', ref: `${player}-${party}`, key: party, party, player, title: '', ...extra });
  await record('ben', PAT);
  assert.equal(await record('ada', PAT, { joined: true }), false);
  assert.equal(await record('ada', LEE, { joined: true }), true, 'nobody had it');
  assert.equal(await record('ada', PAT), true, 'her own exchange');
});

test('after the upgrade nothing older comes back; the next exchange in another conversation counts', async (t) => {
  const { store, offer, db } = await world(t, { upgrade: h(12) });
  const added = conversation('n', 'ada', [{ from: LEE, to: [ADA], at: h(8) }, { from: ADA, to: [LEE, ZOE], at: h(9) }]);
  const late = outbound('b', 'ben', PAT, h(10));
  await offer(outbound('a', 'ada', PAT, h(9)), late, added);
  const before = [['ada', `${LEE}:reply`], ['ada', `${PAT}:outreach`], ['ada', `${PAT}:reply`]];
  assert.deepEqual(await awards(store), before, 'once for the team, and nobody new');
  // His settled stages stay settled, whatever else is said on that thread. Neither does a released hold bring Zoe back.
  await db.query("INSERT INTO outreach_holds (channel, owner, before, released) VALUES ('email', $1, $2, true)", [ADA, h(11)]);
  await offer(conversation('b', 'ben', [...late.messages.map((m) => ({ from: m.sender, ...m })), { from: BEN, to: [PAT], at: h(13) }, { from: PAT, to: [BEN], at: h(14) }]), added);
  assert.deepEqual(await awards(store), before);
  await offer(outbound('b2', 'ben', PAT, h(15)));
  assert.deepEqual(await awards(store), [...before, ['ben', `${PAT}:outreach@ben`], ['ben', `${PAT}:reply@ben`]]);
});

test('a message from before the upgrade that is read after it goes to the first teammate from then, whoever wrote since', async (t) => {
  const { store, offer } = await world(t, { upgrade: h(12) });
  await offer(opened('a', 'ada', PAT, h(13)));
  await offer(opened('b', 'ben', PAT, h(10)));
  await offer(opened('c', 'cleo', PAT, h(11)));
  assert.deepEqual(await awards(store), [['ada', `${PAT}:outreach`], ['ben', `${PAT}:outreach@ben`]]);
});

test('an award an admin added by hand counts as paid, with or without a row for the person', async (t) => {
  const { store, offer } = await world(t, { upgrade: h(12) });
  await offer(outbound('a', 'ada', PAT, h(9)));
  for (const party of [PAT, KIM]) await store.award({ player: 'ben', eventAt: h(10), points: 1, kind: 'outreach', ref: `${party}:reply@ben`, note: 'By hand' });
  await offer(inbound('b', 'ben', PAT, h(14)), inbound('b2', 'ben', KIM, h(14)));
  assert.deepEqual(await awards(store), [['ada', `${PAT}:outreach`], ['ada', `${PAT}:reply`], ['ben', `${KIM}:reply@ben`], ['ben', `${PAT}:reply@ben`]]);
  await offer(inbound('a2', 'ada', KIM, h(15)));
  assert.equal((await awards(store)).filter(([player, ref]) => player === 'ada' && ref === `${KIM}:reply`).length, 1, 'Ada still earns her own');
});

test('a second look is about one teammate: a colleague who has the stage does not stop it, their own award does', async (t) => {
  const longer = (e) => (e.conversation.messages.length > 2 || !e.ref.startsWith('email:t') ? {} : NO);
  const first = [{ from: ADA, to: [PAT], at: h(8) }, { from: PAT, to: [ADA], at: h(9) }], next = { from: PAT, to: [ADA], at: h(13) };
  for (const [upgrade, holder, paid] of [[null, 'ben', true], [h(12), 'ben', true], [h(14), 'ben', false], [null, 'ada', false]]) {
    const { store, offer } = await world(t, { verdict: longer, upgrade });
    await offer(conversation('t', 'ada', first));
    await offer(outbound('other', holder, PAT, h(10)));
    await offer(conversation('t', 'ada', [...first, next]));
    assert.equal((await awards(store)).filter(([player]) => player === 'ada').length, paid || holder === 'ada' ? 2 : 0, `${upgrade} ${holder}`);
    assert.equal((await store.ledgerRows()).length, paid ? 4 : 2);
  }
});

test('corrections act on one teammate\'s award, and each event shows the verdict on its own conversation', async (t) => {
  const { store, db, clock, offer } = await world(t);
  await offer(inbound('a', 'ada', PAT, h(9)), inbound('b', 'ben', PAT, h(10)));
  const event = (ref) => eventDetail(db, eventId('l', 'outreach', ref));
  const mine = `${PAT}:reply`, his = `${PAT}:reply@ben`;
  assert.deepEqual([(await event(mine)).verdict.ref, (await event(his)).verdict.ref], ['email:a', 'email:b']);
  assert.deepEqual((await listEvents(db, { view: 'unscored' })).events, [], 'both verdicts scored');
  const total = async () => Object.fromEntries((await db.query('SELECT player, sum(points)::float8 AS points FROM ledger GROUP BY player')).rows.map((r) => [r.player, r.points]));
  await store.addExcluded('acme.example', 'Known', ADMIN.email);
  assert.deepEqual(await total(), { ada: 0, ben: 0 });
  await store.removeExcluded('acme.example');
  assert.deepEqual(await total(), { ada: 1, ben: 1 });
  await rescoreEvent(db, eventId('l', 'outreach', his), { evaluate: async () => ({ ...NO, gateModel: 'm', gateVersion: 'v', gateAnswers: [] }), actor: ADMIN, now: clock.at });
  assert.deepEqual(await total(), { ada: 1, ben: 0 });
  assert.deepEqual([(await event(mine)).verdict.relevant, (await event(his)).verdict.relevant], [true, false]);
  // Taken back is not unpaid: another thread does not earn it again.
  await offer(inbound('b2', 'ben', PAT, h(11)));
  assert.deepEqual(await total(), { ada: 1, ben: 0 });
});

test('a person behind a relay who was credited under the shared address: once for that teammate, still open for another', async (t) => {
  const SHARED = 'bookface@ycombinator.com', ANA = 'bookface+ana-lee@ycombinator.com';
  const { store, offer, pipeline } = await world(t);
  const old = conversation('old', 'ada', [{ from: SHARED, to: [ADA], at: h(6), text: 'New messages from Ana Lee\nHi Ada' }, { from: ADA, to: [SHARED], at: h(7) }]);
  await store.addCandidates([{ source: 'email', ref: 'old', stage: 'reply', party: SHARED, prospect: 'ycombinator.com', key: SHARED, at: h(7), player: 'ada', conversation: old }]);
  await pipeline.offer([]);
  await offer(inbound('a', 'ada', ANA, h(9)), inbound('b', 'ben', ANA, h(10)));
  assert.deepEqual(await awards(store), [['ada', `${SHARED}:reply`], ['ben', `${ANA}:reply`]]);
});

test('the migration awards nothing, starts both rules now and links awards made by hand to that teammate\'s conversation', async (t) => {
  const { store, db, offer } = await world(t, { upgrade: h(19) });
  await offer(inbound('a', 'ada', PAT, h(9)), inbound('b', 'ben', PAT, h(10)));
  await store.award({ player: 'ben', eventAt: h(10), points: 1, kind: 'outreach', ref: `${PAT}:reply@ben` });
  await store.award({ player: 'cleo', eventAt: h(11), points: 1, kind: 'outreach', ref: `${PAT}:reply@cleo` });
  await db.exec('ALTER TABLE outreach_candidates DROP COLUMN award_ref; DELETE FROM scoring_since');
  const before = await store.ledgerRows();
  await db.exec(sql);
  assert.deepEqual(await store.ledgerRows(), before);
  assert.deepEqual(Object.keys(await store.scoringSince()).sort(), ['judge_rule', 'teammate_credit', 'thread_newcomers']);
  assert.deepEqual((await db.query('SELECT ref, award_ref FROM outreach_candidates WHERE award_ref IS NOT NULL')).rows, [{ ref: 'b', award_ref: `${PAT}:reply@ben` }]);
  const verdict = async (player) => (await eventDetail(db, eventId('l', 'outreach', `${PAT}:reply@${player}`))).verdict?.ref ?? null;
  assert.deepEqual([await verdict('ben'), await verdict('cleo')], ['email:b', null], 'and never shows a colleague\'s verdict');
  assert.deepEqual(await (await testStore(t, h(12))).store.scoringSince(), {}, 'a new installation has always had both');
});
