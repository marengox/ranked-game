import './helpers.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { fromPGlite } from '../../src/core/db.js';
import { migrate } from '../../src/core/migrate.js';
import { isAutomatedAddress, isCalendarBookingNotice } from '../../src/connectors/google/gmail.js';
import { meetingsFromEvents } from '../../src/connectors/google/outreach.js';
import { priorConversations } from '../../src/engine/event-index.js';
import { buildGateRequest, createEvaluator } from '../../src/engine/relevance.js';
import { configure } from './helpers.js';

test('notetaker bots are treated as automated and never become external meeting counterparties', () => {
  assert.equal(isAutomatedAddress('marengonotetaker@marengo.engineering'), true);
  assert.equal(isAutomatedAddress('notetaker@marengo.engineering'), true);
  assert.equal(isAutomatedAddress('fathom-notetaker@fathom.video'), true);
  assert.equal(isAutomatedAddress('sam.kanner@aikidotechnologies.com'), false);

  const events = meetingsFromEvents([
    {
      id: 'internal-brief',
      summary: 'Aikido Brief',
      end: { dateTime: '2026-12-18T20:30:00Z' },
      attendees: [
        { email: 'ada@northwind.example', responseStatus: 'accepted' },
        { email: 'marengonotetaker@marengo.engineering', responseStatus: 'needsAction' },
      ],
    },
  ], 'ada@northwind.example', '2026-12-18T21:00:00Z');
  assert.equal(events.length, 1);
  assert.equal(events[0].participants.find((p) => p.identity === 'marengonotetaker@marengo.engineering')?.automated, true);
});

test('isCalendarBookingNotice catches Google Calendar appointment notices even without the footer', () => {
  assert.equal(isCalendarBookingNotice(
    'Appointment booked: 30 min with Gad (Behnam Rosti) @ Fri Dec 11, 2026 9:30am - 10am (GMT) (Gad Marconi)',
    '30 min with Gad (Behnam Rosti)\nJoin with Google Meet\nhttps://meet.google.com/zmq-mfsc-bcb?hs=224',
  ), true);
  assert.equal(isCalendarBookingNotice('Re: Site for Marengo', 'Happy to jump on https://meet.google.com/abc-defg-hij'), false);
});

test('priorConversations finds pre-meeting Gmail and LinkedIn DM context by email and full name', async (t) => {
  const db = fromPGlite(new PGlite());
  await migrate(db);
  await configure(db);
  t.after(() => db.close());

  await db.query(`INSERT INTO gmail_mailboxes (owner) VALUES ('ada@northwind.example')`);
  await db.query(
    `INSERT INTO gmail_evidence (owner, kind, ref, occurred_at, payload) VALUES ($1, 'conversations', $2, $3, $4)`,
    ['ada@northwind.example', 'mail-1', '2026-12-17T10:00:00Z', JSON.stringify({
      channel: 'email', ref: 'mail-1', title: 'Data center concept design',
      participants: [
        { role: 'player', identity: 'ada@northwind.example', name: 'Ada' },
        { role: 'party', identity: 'sharmila@gmail.com', name: 'Sharmila Bokka' },
      ],
      messages: [
        { sender: 'sharmila@gmail.com', at: '2026-12-17T10:00:00Z', text: 'Looking forward to discussing our 50 MW site.' },
      ],
    })],
  );
  await db.query(
    `INSERT INTO sync_state (key, value) VALUES ($1, $2)`,
    ['unipile_chats:acct-1', JSON.stringify({
      conversations: {
        'li-chat-1': {
          channel: 'linkedin', ref: 'li-chat-1',
          participants: [
            { role: 'player', identity: 'ada-li', name: 'Ada' },
            { role: 'party', identity: 'kamyar-li', name: 'Kamyar Azizzadenesheli' },
          ],
          messages: [
            { sender: 'ada-li', at: '2026-12-16T09:00:00Z', text: 'Would love to chat about accelerated DC design.' },
            { sender: 'kamyar-li', at: '2026-12-16T11:00:00Z', text: 'Sounds great, just booked a slot on your calendar.' },
          ],
        },
      },
    })],
  );

  const found = await priorConversations(db, {
    parties: ['sharmila@gmail.com', 'kaazizzad@gmail.com'],
    names: {
      'sharmila@gmail.com': ['Sharmila Bokka'],
      'kaazizzad@gmail.com': ['Kamyar Azizzadenesheli'],
    },
    before: '2026-12-18T20:00:00Z',
    ref: 'calendar:cal-1',
  });
  assert.equal(found['sharmila@gmail.com']?.[0]?.channel, 'email');
  assert.match(found['sharmila@gmail.com']?.[0]?.messages[0]?.text ?? '', /50 MW site/);
  assert.equal(found['kaazizzad@gmail.com']?.[0]?.channel, 'linkedin');
  assert.match(found['kaazizzad@gmail.com']?.[0]?.messages[1]?.text ?? '', /booked a slot/);

  // Verify evaluator forwards conversations into the gate prompt Context
  let seenPrompt = '';
  const evaluator = createEvaluator({
    company: 'Marengo',
    prompts: async () => ({ text: 'GATE', version: 'v1' }),
    conversations: async (q) => priorConversations(db, q),
    runner: {
      async run({ prompt }) {
        seenPrompt = prompt;
        return { output: { category: 'customer', category_probability: 0.95, real_probability: 0.95, reason: 'Booked discovery call' }, provider: 'fake', model: 'm' };
      },
    },
  });
  const verdict = await evaluator.evaluate({
    kind: 'outreach', source: 'calendar', stage: 'meeting', ref: 'calendar:cal-1', at: '2026-12-18T20:00:00Z',
    prospect: 'kaazizzad@gmail.com', title: '25 mins with Emil (Kamyar Azizzadenesheli)',
    description: '<b>Booked by</b>\nKamyar Azizzadenesheli\nkaazizzad@gmail.com',
    attendees: [{ email: 'ada@northwind.example', self: true }, { email: 'kaazizzad@gmail.com', responseStatus: 'accepted' }],
  });
  assert.equal(verdict.relevant, true);
  assert.match(seenPrompt, /booked a slot on your calendar/);
});

test('relevance gate defaults unknown booked 1-on-1 calls to relevant, keeps engineering delivery partners, and excludes operational SaaS/API vendors and peer founders', () => {
  const meetReq = buildGateRequest({ kind: 'outreach', stage: 'meeting', title: '25 mins with Emil (Alex)' }, { company: 'Marengo' });
  assert.match(meetReq.questions[1].instructions, /relevant by default/i);
  assert.match(meetReq.questions[0].choices.find((c) => c.value === 'partner').description, /specialist engineer|PE firm|delivery partner/i);
  assert.match(meetReq.questions[0].choices.find((c) => c.value === 'not_relevant').description, /SaaS.*vendor|peer founder|onboarding/i);
});
