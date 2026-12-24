// Joint meetings: every teammate who attended gets the full meeting points, whichever calendar is read first and whenever
// their attendance is confirmed; an admin can add one nobody could see; and the upgrade pays nobody (migration 110).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createOutreachPipeline } from '../../src/engine/outreach-pipeline.js';
import { addAttendee, applyTier, eventDetail, eventId, listEvents, rescoreEvent } from '../../src/admin/events.js';
import { listLogs } from '../../src/admin/logs.js';
import { detect } from '../../src/connectors/slack/detect.js';
import { readBoard } from '../../src/engine/view.js';
import { testStore, meeting, scriptedJudge } from './helpers.js';

const AT = '2026-11-18T12:00:00Z', ENDED = '2026-11-18T10:00:00Z';
const PAT = 'pat@acme.example', REF = `${PAT}#call:meeting`;
const ADMIN = { id: null, email: 'ben@northwind.example' };
const sql = readFileSync(new URL('../../migrations/110_joint_meetings_second_look.sql', import.meta.url), 'utf8');
const seen = (player, { ref = 'call', at = ENDED, attendance = 'verified' } = {}) => ({ ...meeting(ref, player, PAT, at), ...(attendance ? { attendance } : {}) });
const awards = async (store) => (await store.ledgerRows()).filter((r) => r.kind.startsWith('outreach')).map((r) => [r.player, r.ref, r.points]);
const world = async (t, { judge = null } = {}) => {
  const w = await testStore(t, AT);
  return { ...w, pipeline: createOutreachPipeline({ store: w.store, judge, now: () => w.clock.at }) };
};
const NOTHING = { counted: 0, rejected: 0, waiting: 0 };

test('two teammates seen in a meeting are both paid, whichever calendar is read first, and a repeat pass pays nobody', async (t) => {
  for (const [first, second] of [['ada', 'ben'], ['ben', 'ada']]) {
    const { store, pipeline } = await world(t);
    assert.equal((await pipeline.offer([seen(first)])).counted, 1);
    assert.equal((await pipeline.offer([seen(second)])).counted, 1);
    const paid = [[first, REF, 5], [second, `${REF}@${second}`, 5]];
    assert.deepEqual(await awards(store), paid);
    for (const item of [seen(first), seen(second), { ...seen(second), fullReadAt: AT }]) assert.deepEqual(await pipeline.offer([item]), NOTHING);
    assert.deepEqual(await pipeline.offer([seen(second), seen(first)]), NOTHING);
    assert.deepEqual(await awards(store), paid);
  }
});

test('without evidence that they were there, a teammate gets nothing; the first one is credited as before', async (t) => {
  const { store, pipeline } = await world(t);
  await pipeline.offer([seen('ada', { attendance: null })]);
  await pipeline.offer([seen('ben', { attendance: null })]);
  assert.deepEqual(await awards(store), [['ada', REF, 5]]);
  // Confirmed on a later pass.
  assert.equal((await pipeline.offer([seen('ben')])).counted, 1);
  assert.deepEqual(await awards(store), [['ada', REF, 5], ['ben', `${REF}@ben`, 5]]);
});

test('a teammate confirmed while the judge is still away is paid when it answers, and nobody is when it says no', async (t) => {
  let answer = () => { throw Object.assign(new Error('busy'), { transient: true }); };
  const { store, pipeline } = await world(t, { judge: scriptedJudge((e) => answer(e)) });
  await pipeline.offer([seen('ada'), seen('ada', { ref: 'chat' })]);
  await pipeline.offer([seen('ben'), seen('ben', { ref: 'chat' })]);
  assert.deepEqual(await awards(store), []);
  let asked = 0;
  answer = (event) => { asked += 1; assert.equal(event.attendance, undefined, 'the judge reads what it read before'); return event.ref.endsWith('chat') ? { relevant: false } : {}; };
  assert.deepEqual(await pipeline.offer([]), { counted: 2, rejected: 1, waiting: 0 });
  assert.deepEqual([await awards(store), asked], [[['ada', REF, 5], ['ben', `${REF}@ben`, 5]], 2]);
});

test('confirmed after the week has closed, the points land in the open week and the closed one stays', async (t) => {
  const { store, clock, pipeline } = await world(t);
  await pipeline.offer([seen('ada')]);
  clock.at = new Date('2026-11-24T12:00:00Z');
  await pipeline.offer([seen('ben')]);
  assert.deepEqual((await store.ledgerRows()).map((r) => [r.player, r.week]), [['ada', '2026-11-20'], ['ben', '2026-11-27']]);
});

test('excluding the prospect takes the points back from everyone, and lifting it returns them', async (t) => {
  const { store, pipeline } = await world(t);
  await pipeline.offer([seen('ada'), seen('ben')]);
  const total = async () => Object.fromEntries((await store.query('SELECT player, sum(points)::int AS n FROM ledger GROUP BY player ORDER BY player')).rows.map((r) => [r.player, r.n]));
  await store.addExcluded('acme.example', 'Known already', ADMIN.email);
  assert.deepEqual(await total(), { ada: 0, ben: 0 });
  await pipeline.offer([seen('cleo')]);
  await assert.rejects(addAttendee(store.pool, eventId('l', 'outreach', REF), { player: 'cleo', reason: 'Was there', actor: ADMIN }), /does not count any more/);
  await store.removeExcluded('acme.example');
  await pipeline.offer([seen('ben')]);
  assert.deepEqual(await total(), { ada: 5, ben: 5 });
});

test('the board, the feed, the event list, the logs and the history the judge reads show both teammates', async (t) => {
  const { store, db, clock, pipeline } = await world(t, { judge: scriptedJudge() });
  await pipeline.offer([seen('ada'), seen('ben')]);
  const board = await readBoard(store, clock.at);
  const items = detect(board, { now: clock.at }).filter((i) => i.type === 'event');
  assert.deepEqual(items.map((i) => [i.player.id, i.event.stage, i.event.title]).sort(), [['ada', 'meeting', 'acme.example'], ['ben', 'meeting', 'acme.example']]);
  assert.equal(new Set(items.map((i) => i.key)).size, 2, 'each is its own message');
  const { events } = await listEvents(db);
  assert.deepEqual(events.map((e) => [e.player, e.stage, e.points, e.rationale]).sort(), [['ada', 'meeting', 5, 'Real.'], ['ben', 'meeting', 5, 'Real.']]);
  assert.deepEqual((await store.weekItems('2026-11-20')).map((r) => [r.player, r.stage, r.prospect]).sort(), [['ada', 'meeting', 'acme.example'], ['ben', 'meeting', 'acme.example']]);
  const log = await listLogs(db, { days: 3, now: clock.at });
  for (const id of ['ada', 'ben']) {
    assert.deepEqual(log.players.find((p) => p.id === id).entries.filter((e) => e.type !== 'close').map((e) => [e.type, e.outcome, e.points]), [['candidate', 'scored', 5]]);
  }
  const history = await store.prospectHistory({ parties: ['acme.example'] });
  assert.deepEqual(history['acme.example'].map((r) => [r.stage, r.player]), [['meeting', 'ada, ben']], 'one meeting, not two');
});

test('an admin adds a teammate nobody could see: the same points, on record, once', async (t) => {
  const { store, db, clock, pipeline } = await world(t, { judge: scriptedJudge() });
  await pipeline.offer([seen('ada')]);
  const id = eventId('l', 'outreach', REF);
  const before = await eventDetail(db, id);
  assert.deepEqual([before.meeting.attendees.map((a) => [a.player, a.basis]), before.meeting.teammates.map((p) => p.id)], [[['ada', 'verified']], ['cleo', 'ben']]);
  const add = (player, reason = 'Joined on one computer') => addAttendee(db, id, { player, reason, actor: ADMIN, now: clock.at });
  await assert.rejects(add('ben', ' '), /reason: say why/);
  await assert.rejects(add('nobody'), /player: pick a teammate/);
  assert.deepEqual(await add('ben'), { points: 5 });
  await assert.rejects(add('ben'), { status: 409 });
  await assert.rejects(add('ada'), { status: 409 }, 'whoever has the points already');
  // Google Meet confirms the same teammate later: nothing more to pay.
  await pipeline.offer([seen('ben')]);
  assert.deepEqual(await awards(store), [['ada', REF, 5], ['ben', `${REF}@ben`, 5]]);
  const after = await eventDetail(db, eventId('l', 'outreach', `${REF}@ben`));
  assert.deepEqual([after.event.player, after.event.stage, after.meeting.teammates.map((p) => p.id)], ['ben', 'meeting', ['cleo']]);
  assert.deepEqual(after.meeting.attendees.map((a) => [a.player, a.points, a.basis, a.addedBy, a.reason]),
    [['ada', 5, 'verified', null, null], ['ben', 5, 'admin', ADMIN.email, 'Joined on one computer']]);
  const { rows } = await db.query("SELECT actor_email, details FROM audit_log WHERE action = 'event.attendee'");
  assert.deepEqual(rows, [{ actor_email: ADMIN.email, details: { player: 'ben', points: 5, reason: 'Joined on one computer' } }]);
  await store.award({ player: 'ada', eventAt: ENDED, points: 1, kind: 'outreach', ref: `${PAT}:reply` });
  await assert.rejects(addAttendee(db, eventId('l', 'outreach', `${PAT}:reply`), { player: 'ben', reason: 'x', actor: ADMIN }), /Only a meeting/);
});

test('an override is about one teammate; a meeting that no longer counts is taken back from everyone', async (t) => {
  const { store, db, clock, pipeline } = await world(t, { judge: scriptedJudge() });
  await pipeline.offer([seen('ada'), seen('ben')]);
  const ada = eventId('l', 'outreach', REF), ben = eventId('l', 'outreach', `${REF}@ben`);
  await applyTier(db, ben, { tier: 'none', reason: 'Was not there', actor: ADMIN, now: clock.at });
  assert.deepEqual((await eventDetail(db, ada)).meeting.attendees.map((a) => [a.player, a.points]), [['ada', 5], ['ben', 0]]);
  assert.deepEqual([(await eventDetail(db, ada)).event.tier, (await eventDetail(db, ben)).event.tier], ['minimal', 'none']);
  await addAttendee(db, ada, { player: 'cleo', reason: 'Was there', actor: ADMIN, now: clock.at });
  const no = { relevant: false, category: 'not_relevant', gateAnswers: [], rationale: 'A social call.', gateVersion: 'v', gateModel: 'm', tier: 'none' };
  assert.equal((await rescoreEvent(db, ada, { evaluate: async () => no, actor: ADMIN, now: clock.at })).delta, -5);
  assert.deepEqual((await eventDetail(db, ada)).meeting.attendees.map((a) => a.points), [0, 0, 0]);
  // Nobody confirmed afterwards is paid for it either.
  await db.query("UPDATE meeting_attendees SET credited = false WHERE player = 'cleo'");
  await db.query("DELETE FROM ledger WHERE ref = $1 OR ref LIKE '%\\%40cleo@%'", [`${REF}@cleo`]);
  assert.deepEqual(await pipeline.offer([]), NOTHING);
  assert.equal((await store.ledgerRows()).some((r) => r.player === 'cleo'), false);
});

// Before migration 099 a meeting was keyed by its party alone, and teammates Google Meet missed were paid by hand under
// '<party>:meeting@<player>' or, for one meeting with no outreach row at all, '<party>#<event>:meeting@<player>'.
test('the upgrade changes no ledger row, pays nobody for an earlier meeting, and knows who was paid by hand', async (t) => {
  const { store, db, clock, pipeline } = await world(t);
  await db.exec('DROP TABLE scoring_since, meeting_attendees, earlier_verdicts; ALTER TABLE outreach_candidates DROP COLUMN read_through, DROP COLUMN reopened_at');
  const LEE = 'lee@globex.example';
  await store.recordAutomatic({ prospect: 'acme.example', stage: 'meeting', at: ENDED, source: 'calendar', ref: 'old-1', key: PAT, party: PAT, player: 'ada', title: 'Call' });
  await store.recordAutomatic({ prospect: 'acme.example', stage: 'meeting', at: ENDED, source: 'calendar', ref: 'old-2', key: `${PAT}#old-2`, party: PAT, player: 'ada', title: 'Call' });
  const byHand = (player, ref) => store.award({ player, eventAt: ENDED, points: 5, kind: 'outreach', ref, note: 'Attendance correction' });
  await byHand('ben', `${PAT}:meeting@ben`);
  await byHand('ben', `${LEE}#old-3:meeting@ben`);
  await byHand('ada', `${LEE}#old-3:meeting@ada`);
  // The last one's candidate settled under a key that could be another meeting's.
  for (const [ref, key] of [['old-1', PAT], ['old-2', `${PAT}#old-2`], ['old-3', LEE]]) {
    await db.query(`INSERT INTO outreach_candidates (source, ref, prospect, entry_key, stage, occurred_at, payload, state, settled) VALUES ('calendar', $1, 'acme.example', $2, 'meeting', $3, '{"player":"ada"}', 'ready', true)`, [ref, key, ENDED]);
  }
  const before = await store.ledgerRows();
  await db.exec(sql);
  assert.deepEqual(await store.ledgerRows(), before);
  assert.deepEqual((await db.query('SELECT rule FROM scoring_since ORDER BY rule')).rows.map((r) => r.rule), ['joint_meetings', 'second_look']);
  await db.query("UPDATE scoring_since SET since = '2026-11-18T11:00:00Z'");

  const all = ['old-1', 'old-2', 'old-3'].flatMap((ref) => ['ada', 'ben', 'cleo'].map((player) => seen(player, { ref })));
  assert.deepEqual(await pipeline.offer(all), NOTHING);
  assert.deepEqual(await store.ledgerRows(), before);

  const add = (ref, player) => addAttendee(db, eventId('l', 'outreach', ref), { player, reason: 'Was there', actor: ADMIN, now: clock.at });
  for (const [ref, player] of [[`${PAT}:meeting`, 'ben'], [`${PAT}:meeting@ben`, 'ada'], [`${LEE}#old-3:meeting@ben`, 'ada'], [`${LEE}#old-3:meeting@ada`, 'ben']]) {
    await assert.rejects(add(ref, player), { status: 409 });
  }
  assert.deepEqual(await store.ledgerRows(), before);
  // The two meetings with the same person are apart: being paid for one says nothing about the other.
  await add(`${PAT}#old-2:meeting`, 'ben');
  await add(`${LEE}#old-3:meeting@ada`, 'cleo');
  assert.deepEqual((await awards(store)).slice(before.length), [['ben', `${PAT}#old-2:meeting@ben`, 5], ['cleo', `${LEE}#old-3:meeting@cleo`, 5]]);
  await assert.rejects(add(`${LEE}#old-3:meeting@ben`, 'cleo'), { status: 409 });

  // A meeting that ends after the upgrade pays both.
  clock.at = new Date('2026-11-18T14:00:00Z');
  assert.equal((await pipeline.offer([seen('ada', { ref: 'new', at: '2026-11-18T13:00:00Z' }), seen('ben', { ref: 'new', at: '2026-11-18T13:00:00Z' })])).counted, 2);
});

test('a new installation has no upgrade to wait for', async (t) => {
  const { db } = await testStore(t, AT);
  assert.deepEqual((await db.query('SELECT * FROM scoring_since')).rows, []);
});
