// History read after the fact (a first read of a mailbox or LinkedIn account, or a full read again) counts on the day it
// happened; what is scored live keeps the late rule (engine/weeks.js ledgerInstant). Through offer() and the board.
import test from 'node:test';
import assert from 'node:assert/strict';
import { testStore, outbound, meeting, scriptedJudge } from './helpers.js';
import { createOutreachPipeline } from '../../src/engine/outreach-pipeline.js';
import { readBoard } from '../../src/engine/view.js';
import { ledgerInstant } from '../../src/engine/weeks.js';

const NOW = '2026-11-18T12:00:00Z'; // Wed 04:00 Pacific, game day 2026-11-18; the backfill ended with 2026-11-13
const iso = (at) => new Date(at).toISOString();
const hourBefore = (at) => iso(Date.parse(at) - 3_600_000);
// A LinkedIn chat: Ada wrote to `profile` an hour before `at`, and `profile` answered at `at`.
const chat = (ref, profile, at, extra = {}) => ({
  channel: 'linkedin', ref, title: '', player: 'ada', owner: 'ada-profile',
  participants: [{ role: 'player', identity: 'ada-profile' }, { role: 'party', identity: profile }],
  messages: [{ sender: 'ada-profile', at: hourBefore(at), text: 'Hi' }, { sender: profile, at, text: 'Hello' }],
  ...extra,
});
const adaOn = async (store, now) => (await readBoard(store, now)).players.find((p) => p.id === 'ada');
const countedAt = async (store, now, ref) => (await adaOn(store, now)).events.find((e) => e.ref === ref)?.at;
const weekOfRow = async (store, ref) => (await store.ledgerRows()).find((r) => r.ref === ref)?.week;
const busy = () => Object.assign(new Error('usage limit'), { transient: true });

test('LinkedIn history a full read imports counts on the day it happened; the same chat read live counts today', async (t) => {
  const { store, clock } = await testStore(t, NOW);
  const offer = createOutreachPipeline({ store, judge: scriptedJudge(), now: () => clock.at });
  const before = await adaOn(store, clock.at);
  // Both chats ended Thursday 12:00 Pacific (game day 2026-11-12, closed). One came in with a full read that started
  // this morning, the other from a regular (change) read.
  await offer.offer([
    chat('chat-pat', 'pat-profile', '2026-11-12T20:00:00Z', { fullReadAt: NOW }),
    chat('chat-kim', 'kim-profile', '2026-11-12T20:00:00Z'),
  ]);
  assert.equal(await countedAt(store, clock.at, 'pat-profile:outreach'), '2026-11-12T19:00:00.000Z');
  assert.equal(await countedAt(store, clock.at, 'pat-profile:reply'), '2026-11-12T20:00:00.000Z');
  assert.equal(await weekOfRow(store, 'pat-profile:reply'), '2026-11-13', 'its own (closed) week');
  assert.equal(await countedAt(store, clock.at, 'kim-profile:reply'), iso(NOW), 'read live but late: today');
  assert.equal(await weekOfRow(store, 'kim-profile:reply'), '2026-11-20');
  const ada = await adaOn(store, clock.at);
  assert.notDeepEqual(ada.days.find((d) => d.day === '2026-11-12'), before.days.find((d) => d.day === '2026-11-12'), 'the imported history moved its own day');
  assert.ok(ada.days.find((d) => d.day === '2026-11-12').gain > 0);
});

test('a message sent after the full read started is not history: it keeps the late rule', async (t) => {
  // The full read started Tuesday 15:30 Pacific, half an hour before the day closed; Pat answered at 15:45 and the
  // chat was offered after the close.
  const { store, clock } = await testStore(t, NOW);
  const offer = createOutreachPipeline({ store, judge: scriptedJudge(), now: () => clock.at });
  await offer.offer([chat('chat-pat', 'pat-profile', '2026-11-17T23:45:00Z', { fullReadAt: '2026-11-17T23:30:00Z' })]);
  assert.equal(await countedAt(store, clock.at, 'pat-profile:outreach'), '2026-11-17T22:45:00.000Z', 'written before the read: its own day');
  assert.equal(await countedAt(store, clock.at, 'pat-profile:reply'), iso(NOW), 'written during the read: the day it was scored');
});

test('the first sighting decides: a chat first offered live stays live when a full read offers it again, and vice versa', async (t) => {
  const { store, clock } = await testStore(t, NOW);
  let limited = true;
  const judge = scriptedJudge(() => { if (limited) throw busy(); return {}; });
  const offer = createOutreachPipeline({ store, judge, now: () => clock.at });
  // The judge is busy: both wait, one first seen by a regular read, the other by a full read.
  const live = chat('chat-kim', 'kim-profile', '2026-11-12T20:00:00Z');
  const imported = chat('chat-pat', 'pat-profile', '2026-11-12T20:00:00Z', { fullReadAt: NOW });
  assert.equal((await offer.offer([live, imported])).counted, 0);
  // Later the other way round: a daily full read offers Kim's chat again, a regular read Pat's (a new message).
  clock.at = new Date('2026-11-18T14:00:00Z');
  limited = false;
  await offer.offer([{ ...live, fullReadAt: iso(clock.at) }, { ...imported, fullReadAt: undefined }]);
  assert.equal(await countedAt(store, clock.at, 'kim-profile:reply'), '2026-11-18T14:00:00.000Z');
  assert.equal(await countedAt(store, clock.at, 'pat-profile:reply'), '2026-11-12T20:00:00.000Z');
});

test('a first read of Gmail and of the calendar counts mail and meetings on their own days', async (t) => {
  const { store, clock } = await testStore(t, NOW);
  const offer = createOutreachPipeline({ store, judge: scriptedJudge(), now: () => clock.at });
  await offer.offer([
    { ...outbound('thread-1', 'ada', 'jo@contoso.example', '2026-11-16T18:00:00Z'), fullReadAt: NOW },
    { ...meeting('meet-1', 'ada', 'jo@contoso.example', '2026-11-17T17:00:00Z'), fullReadAt: NOW },
    outbound('thread-2', 'ada', 'lee@fabrikam.example', '2026-11-16T18:00:00Z'),
  ]);
  assert.equal(await countedAt(store, clock.at, 'jo@contoso.example:reply'), '2026-11-16T18:00:00.000Z');
  assert.equal(await countedAt(store, clock.at, 'jo@contoso.example#meet-1:meeting'), '2026-11-17T17:00:00.000Z');
  assert.equal(await countedAt(store, clock.at, 'lee@fabrikam.example:reply'), iso(NOW));
});

test('ledgerInstant: a history row keeps its event time; any other row recorded after its day closed counts when recorded', () => {
  const event = '2026-11-12T20:00:00Z';
  assert.equal(iso(ledgerInstant(event, NOW, true)), iso(event));
  assert.equal(iso(ledgerInstant(event, NOW)), iso(NOW));
  assert.equal(iso(ledgerInstant(event, '2026-11-12T21:00:00Z')), iso(event));
});
