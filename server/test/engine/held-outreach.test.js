// An upgrade moves no past points (migration 109, conversationStages): an outreach or reply that an account's last pass
// had already read, with no candidate stored for it, is held back until an admin decides.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createOutreachPipeline, stagesOf } from '../../src/engine/outreach-pipeline.js';
import { heldOutreach, listLogs, logEntry } from '../../src/admin/logs.js';
import { testStore, conversation, outbound, meeting, folder, scriptedJudge } from './helpers.js';

const ME = 'ada@northwind.example', PAT = 'pat@acme.example', KIM = 'kim@acme.example', LEE = 'lee@globex.example';
const h = (hour) => `2026-11-18T${String(hour).padStart(2, '0')}:00:00Z`;
const SYNCED = '2026-11-18T10:00:00.000Z';
const sql = readFileSync(new URL('../../migrations/109_outreach_holds.sql', import.meta.url), 'utf8');
const awards = async (store) => (await store.ledgerRows()).filter((r) => r.kind === 'outreach').map((r) => r.ref).sort();

// An installation as the version before left it: its last passes, then the migration.
async function upgraded(t, { state = {}, before = async () => {}, at = h(11) } = {}) {
  const w = await testStore(t, at);
  await w.db.exec('DROP TABLE outreach_holds');
  await w.db.query('INSERT INTO gmail_mailboxes (owner) VALUES ($1)', [ME]);
  for (const [key, value] of Object.entries({ 'outreach_synced_at:ada': SYNCED, ...state })) await w.store.setState(key, value);
  await before(w);
  await w.db.exec(sql);
  const asked = [];
  const judge = scriptedJudge((event) => { asked.push(event.ref); return {}; });
  const pipeline = createOutreachPipeline({ store: w.store, judge, now: () => w.clock.at });
  const keep = (item) => w.db.query(`INSERT INTO gmail_evidence (owner, kind, ref, occurred_at, payload) VALUES ($1, 'conversations', $2, $3, $4)
    ON CONFLICT (owner, kind, ref) DO UPDATE SET occurred_at = EXCLUDED.occurred_at, payload = EXCLUDED.payload`, [item.owner, item.ref, item.messages.at(-1).at, JSON.stringify({ ...item, at: item.messages.at(-1).at })]);
  return { ...w, asked, pipeline, keep };
}
const NOTHING = { counted: 0, rejected: 0, waiting: 0 };
const OLD = conversation('old', 'ada', [{ from: ME, to: [PAT, KIM], at: h(6), text: 'Private words' }, { from: PAT, to: [ME, KIM], at: h(7) }, { from: KIM, to: [ME, PAT], at: h(8) }]);
const CHAT = { channel: 'linkedin', ref: 'c', player: 'ada', owner: 'ada-member', participants: [{ role: 'player', identity: 'ada-member' }, { role: 'party', identity: 'zoe-member', name: 'Zoe Hart' }],
  messages: [{ sender: 'ada-member', at: h(6), text: 'Hello' }, { sender: 'zoe-member', at: h(7), text: 'Hi' }] };
const LINKEDIN = { unipile_team: '{"ada":"ada-member"}', 'unipile_offered_at:ada': SYNCED };

test('1. a stage already read past with no candidate is held, for the first person and the others, on email and LinkedIn', async (t) => {
  const { store, pipeline, asked } = await upgraded(t, { state: LINKEDIN });
  assert.deepEqual(await pipeline.offer([OLD, CHAT]), NOTHING);
  assert.deepEqual([asked, await awards(store)], [[], []]);
  assert.equal((await store.query('SELECT count(*)::int AS n FROM outreach_candidates')).rows[0].n, 0);
});

test('1. on a settled thread the stored rows stay exactly as they are, and only the people without one are held', async (t) => {
  const { store, db, pipeline, asked } = await upgraded(t, { before: async ({ store, clock }) => {
    const old = createOutreachPipeline({ store, judge: scriptedJudge((e) => (e.stage === 'reply' ? { relevant: false } : {})), now: () => clock.at });
    await store.addCandidates(stagesOf(OLD).filter((e) => ['old', 'old:outreach'].includes(e.ref)).map((e) => ({ ...e, key: e.party })));
    await old.offer([]);
  } });
  const snapshot = async () => JSON.stringify([(await db.query('SELECT * FROM outreach_candidates ORDER BY ref')).rows, (await db.query('SELECT * FROM verdicts ORDER BY ref')).rows, await store.ledgerRows()]);
  const before = await snapshot();
  assert.deepEqual(await awards(store), [`${PAT}:outreach`]);
  assert.deepEqual(await pipeline.offer([OLD]), NOTHING);
  assert.equal(await snapshot(), before);
  assert.deepEqual(asked, []);
});

test('2. what arrives after the old version\'s last pass scores, even before the upgrade itself', async (t) => {
  const { store, pipeline } = await upgraded(t);
  // Between the last pass (10:00) and the upgrade (11:00): a new thread, and a newcomer answering on the old one.
  const later = { ...OLD, participants: [...OLD.participants, { role: 'party', identity: LEE }], messages: [...OLD.messages, { sender: LEE, to: [ME], at: '2026-11-18T10:20:00Z', text: 'Hello' }] };
  await pipeline.offer([later, conversation('new', 'ada', [{ from: ME, to: ['a@initech.example', 'b@initech.example'], at: '2026-11-18T10:30:00Z' }])]);
  assert.deepEqual(await awards(store), ['a@initech.example:outreach', 'b@initech.example:outreach', `${LEE}:reply`]);
});

test('3. an account first connected after the upgrade gets its history, also a second account of the same player', async (t) => {
  const { store, pipeline } = await upgraded(t);
  await pipeline.offer([outbound('b1', 'ben', PAT, h(7)), CHAT, { ...outbound('x1', 'ada', KIM, h(7)), owner: 'ada@second.example', participants: [{ role: 'player', identity: 'ada@second.example' }, { role: 'party', identity: KIM }],
    messages: [{ sender: 'ada@second.example', to: [KIM], at: h(6), text: 'Hello' }] }]);
  assert.deepEqual(await awards(store), [`${KIM}:outreach`, `${PAT}:outreach`, `${PAT}:reply`, 'zoe-member:outreach', 'zoe-member:reply']);
});

test('4. meetings and qualified stages from before the upgrade are not held', async (t) => {
  const { store, pipeline } = await upgraded(t);
  await pipeline.offer([meeting('m1', 'ada', PAT, h(7)), folder('f1', 'Globex', h(7))]);
  assert.deepEqual((await awards(store)).map((ref) => ref.split(':').at(-1)).sort(), ['meeting', 'qualified']);
});

test('5. a full read, a reconnect, a second start and cleared sync keys release nothing', async (t) => {
  const { store, db, clock, pipeline, asked } = await upgraded(t, { state: LINKEDIN });
  const holds = async () => JSON.stringify((await db.query('SELECT * FROM outreach_holds ORDER BY channel, owner')).rows);
  const before = await holds();
  await db.query("DELETE FROM sync_state WHERE key LIKE '%synced_at%' OR key LIKE 'unipile%'");
  await db.query('DELETE FROM connections');
  await (await import('../../src/core/migrate.js')).migrate(db);
  clock.at = new Date('2026-11-25T12:00:00Z');
  const full = { fullReadAt: '2026-11-25T11:00:00.000Z' };
  assert.deepEqual(await pipeline.offer([{ ...OLD, ...full }, { ...CHAT, ...full }]), NOTHING);
  assert.deepEqual(asked, []);
  assert.equal(await holds(), before);
});

test('6. a held stage does not stop later activity with the same person, on another thread or on the same one', async (t) => {
  const { store, clock, pipeline, keep, db } = await upgraded(t, { at: h(20) });
  await pipeline.offer([OLD]);
  await pipeline.offer([conversation('other', 'ada', [{ from: ME, to: [PAT], at: h(12) }])]);
  assert.deepEqual(await awards(store), [`${PAT}:outreach`]);
  // The player writes to Kim again on the old thread and Kim answers: a new outreach and a new reply.
  const again = { ...OLD, messages: [...OLD.messages, { sender: ME, to: [KIM], at: h(13), text: 'One more thing' }, { sender: KIM, to: [ME], at: h(14), text: 'Sure' }] };
  await pipeline.offer([again]);
  assert.deepEqual(await awards(store), [`${KIM}:outreach`, `${KIM}:reply`, `${PAT}:outreach`]);
  assert.deepEqual((await store.ledgerRows()).filter((r) => r.ref.startsWith(KIM)).map((r) => new Date(r.event_at).toISOString()).sort(), ['2026-11-18T13:00:00.000Z', '2026-11-18T14:00:00.000Z']);
  await keep(again);
  assert.deepEqual((await heldOutreach(db)).map((e) => [e.stage, e.party, e.alreadyCounted]), [['outreach', PAT, true], ['reply', PAT, false]], 'Kim is no longer held');
  assert.deepEqual(await pipeline.offer([again]), NOTHING);
  assert.equal(clock.at.toISOString(), '2026-11-18T20:00:00.000Z');
});

test('held stages are in the log with the reason and can be listed; one awarded by hand is not held or offered again', async (t) => {
  const { store, db, clock, pipeline, asked, keep } = await upgraded(t);
  await keep(OLD);
  const held = await heldOutreach(db);
  assert.deepEqual(held.map((e) => [e.player, e.stage, e.party, e.ref, e.at]), [
    ['ada', 'outreach', PAT, 'old:outreach', '2026-11-18T06:00:00.000Z'], ['ada', 'outreach', KIM, `old:outreach:${KIM}`, '2026-11-18T06:00:00.000Z'],
    ['ada', 'reply', PAT, 'old', '2026-11-18T07:00:00.000Z'], ['ada', 'reply', KIM, `old:reply:${KIM}`, '2026-11-18T08:00:00.000Z']]);
  assert.doesNotMatch(JSON.stringify(held), /Private words/, 'no message text');
  const entries = async () => (await listLogs(db, { days: 3, now: clock.at })).players.find((p) => p.id === 'ada').entries;
  const shown = (await entries()).filter((e) => e.type === 'held');
  assert.equal(shown.length, 4);
  assert.ok(shown.every((e) => e.outcome === 'held' && /Held back until an admin decides/.test(e.why)));
  assert.ok(!(await entries()).some((e) => e.type === 'read'), 'not also listed as a thread without a stage');
  const detail = await logEntry(db, shown[0].id, { now: clock.at });
  assert.deepEqual([detail.type, detail.conversation.messages.length], ['held', 3]);

  assert.equal(await store.recordAutomatic({ ...held[3], fullReadAt: clock.at.toISOString() }), true);
  assert.equal(await store.recordAutomatic({ ...held[3] }), false, 'once');
  assert.equal((await heldOutreach(db)).length, 3);
  assert.deepEqual(await pipeline.offer([OLD, { ...OLD, messages: [...OLD.messages, { sender: ME, to: [KIM], at: h(10), text: 'x' }, { sender: KIM, to: [ME], at: '2026-11-18T10:30:00Z', text: 'y' }] }]), { counted: 1, rejected: 0, waiting: 0 });
  assert.deepEqual(asked, [`email:old:outreach:${KIM}`], 'the awarded reply is not judged again');
  assert.equal((await awards(store)).filter((ref) => ref === `${KIM}:reply`).length, 1);
});

test('releasing an account offers what it held, on its own day', async (t) => {
  const { store, db, clock, pipeline } = await upgraded(t);
  await db.query("UPDATE outreach_holds SET released = true WHERE owner = $1", [ME]);
  clock.at = new Date('2026-11-25T12:00:00Z');
  assert.deepEqual(await pipeline.offer([OLD]), { counted: 4, rejected: 0, waiting: 0 });
  assert.ok((await store.ledgerRows()).every((r) => r.history === true));
  assert.deepEqual(await pipeline.offer([OLD]), NOTHING);
});

test('the migration finds each account\'s own last pass, whatever its address, and holds nothing on a new installation', async (t) => {
  const { db } = await upgraded(t, {
    state: { 'outreach_synced_at:ben': '2026-11-17T10:00:00.000Z', unipile_team: '{"ada":"ada-member","ben":"ben-member"}', 'unipile_offered_at:ada': '2026-11-16T10:00:00.000Z',
      'unipile_chats:gone': JSON.stringify({ conversations: { x: { ref: 'x', owner: 'former-member' } } }) },
    before: async ({ db, users }) => {
      // Ben reads a mailbox that is not his sign-in address; Cleo has connected but never completed a pass; one mailbox is nobody's now.
      await db.query("INSERT INTO connections (user_id, connector, external_id, email) VALUES ($1, 'google', 'g-ben', 'Ben@Work.example')", [users.ben]);
      await db.query("INSERT INTO gmail_mailboxes (owner) VALUES ('ben@work.example'), ('cleo@northwind.example'), ('former@northwind.example')");
    } });
  const rows = (await db.query('SELECT channel, owner, before, released FROM outreach_holds ORDER BY channel, owner')).rows.map((r) => [r.channel, r.owner, new Date(r.before).toISOString().slice(0, 10), r.released]);
  assert.deepEqual(rows, [['email', ME, '2026-11-18', false], ['email', 'ben@work.example', '2026-11-17', false], ['email', 'former@northwind.example', '2026-11-18', false],
    ['linkedin', 'ada-member', '2026-11-16', false], ['linkedin', 'former-member', '2026-11-16', false]]);
  const fresh = await testStore(t, h(11));
  assert.deepEqual(await fresh.store.outreachHolds(), []);
});
