import '../../engine/helpers.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { conversationOf, outreachInThread, replyInThread, extractThreadEvidence } from '../../../src/connectors/google/gmail.js';
import { readAttributionMailboxes } from '../../../src/connectors/google/mailbox.js';
import { OutreachSource, meetingsFromEvents } from '../../../src/connectors/google/outreach.js';
import { partiesOf } from '../../../src/engine/parties.js';
import { createJudge } from '../../../src/engine/judge.js';

// Gmail wire format: threads.get?format=full, bodies base64url-encoded inside MIME parts.
const owner = 'ada@northwind.example';
const b64 = (text) => Buffer.from(text, 'utf8').toString('base64url');
const gmail = (id, at, headers, body, { mime = 'text/plain', snippet = '' } = {}) => ({
  id, threadId: 't1', internalDate: String(Date.parse(at)), snippet,
  payload: { mimeType: 'multipart/alternative', headers: Object.entries(headers).map(([name, value]) => ({ name, value })), parts: [
    { mimeType: 'application/pdf', filename: 'deck.pdf', body: { attachmentId: 'a1' } },
    { mimeType: mime, body: { data: b64(body) } },
  ] },
});

const intro = {
  id: 't1',
  // Out of order on purpose: Gmail order is not guaranteed, time is.
  messages: [
    gmail('m3', '2026-11-03T09:00:00Z', { From: 'Ana Lee <Ana@Fund.vc>', To: 'Ada <ada@northwind.example>', Subject: 'Re: Connecting Ana Lee <> Northwind' },
      'Tuesday works for me.\n\nOn Mon, Nov 2, 2026 at 9:00 AM Ada <ada@northwind.example>\nwrote:\n> Here is my booking link.\n> Ada'),
    gmail('m1', '2026-11-01T09:00:00Z', { From: 'Ana Lee via Accelerator <investors@accelerator.example>', To: 'Ada <ada@northwind.example>, ben@northwind.example', Cc: '"Lee, Ana" <ana@fund.vc>', Subject: 'Connecting Ana Lee <> Northwind' },
      '<html><head><style>p{color:red}</style></head><body><p>Hi Ada,</p><div>Meet Ana&nbsp;Lee &amp; her fund.</div></body></html>', { mime: 'text/html' }),
    gmail('m2', '2026-11-02T09:00:00Z', { From: 'Ada <ada@northwind.example>', To: 'Ana Lee <ana@fund.vc>', Cc: 'no-reply@calendly.com', Subject: 'Re: Connecting Ana Lee <> Northwind' },
      'Here is my booking link.\n-----Original Message-----\nFrom: investors@accelerator.example\nMeet Ana.'),
    gmail('m4', '2026-11-03T10:00:00Z', { From: 'Ana Lee <ana@fund.vc>', To: owner, Subject: 'Automatic reply', 'Auto-Submitted': 'auto-replied' }, 'I am out of the office until Monday.'),
  ],
};

test('a Gmail thread becomes an email conversation: players and parties, each message with its sender, time and own words', () => {
  const conversation = conversationOf(intro, owner);
  assert.deepEqual(conversation, {
    channel: 'email',
    ref: 't1',
    participants: [
      { role: 'party', identity: 'investors@accelerator.example', name: 'Ana Lee via Accelerator' },
      { role: 'player', identity: 'ada@northwind.example', name: 'Ada' },
      { role: 'player', identity: 'ben@northwind.example' },
      { role: 'party', identity: 'ana@fund.vc', name: 'Lee, Ana' },
      { role: 'party', identity: 'no-reply@calendly.com', automated: true },
    ],
    messages: [
      { sender: 'investors@accelerator.example', at: '2026-11-01T09:00:00.000Z', text: 'Hi Ada,\n Meet Ana Lee & her fund.' },
      { sender: 'ada@northwind.example', at: '2026-11-02T09:00:00.000Z', text: 'Here is my booking link.' },
      { sender: 'ana@fund.vc', at: '2026-11-03T09:00:00.000Z', text: 'Tuesday works for me.' },
      { sender: 'ana@fund.vc', at: '2026-11-03T10:00:00.000Z', text: 'I am out of the office until Monday.', automated: true },
    ],
  });
});

test('quoted history is stripped from each message, a forward is kept, and a message is never left empty', () => {
  const thread = { id: 't2', messages: [
    gmail('a', '2026-11-01T09:00:00Z', { From: 'pat@acme.com', To: owner }, '> only a quote'),
    gmail('b', '2026-11-01T10:00:00Z', { From: owner, To: 'pat@acme.com' }, '---------- Forwarded message ---------\nFrom: Ana <ana@northwind.io>\nSubject: RFQ\n\nPlease quote.'),
    gmail('c', '2026-11-01T11:00:00Z', { From: 'pat@acme.com', To: owner }, 'Yes.\r\n> earlier\r\n'),
    { id: 'd', internalDate: String(Date.parse('2026-11-01T12:00:00Z')), snippet: 'Snippet only', payload: { headers: [{ name: 'From', value: 'pat@acme.com' }] } },
  ] };
  assert.deepEqual(conversationOf(thread, owner).messages.map((m) => m.text), ['> only a quote', '---------- Forwarded message ---------\nFrom: Ana <ana@northwind.io>\nSubject: RFQ\n\nPlease quote.', 'Yes.', 'Snippet only']);
});

test('automated senders are marked: by address, by mailing-list and bulk headers, and on the owner\'s own bulk mail', () => {
  const thread = { id: 't3', messages: [
    gmail('a', '2026-11-01T09:00:00Z', { From: owner, To: 'list@acme.com', 'List-Id': '<news.northwind.example>' }, 'Our newsletter'),
    gmail('b', '2026-11-01T10:00:00Z', { From: 'Calendar <calendar-notification@google.com>', To: owner }, 'Invitation'),
    gmail('c', '2026-11-01T11:00:00Z', { From: 'DocuSign <dse@docusign.net>', To: owner }, 'Completed'),
    gmail('d', '2026-11-01T12:00:00Z', { From: 'pat@acme.com', To: owner, Precedence: 'bulk' }, 'Promo'),
  ] };
  const { participants, messages } = conversationOf(thread, owner);
  assert.deepEqual(participants.filter((p) => p.automated).map((p) => p.identity), ['calendar-notification@google.com', 'dse@docusign.net']);
  assert.deepEqual(messages.map((m) => Boolean(m.automated)), [true, true, true, true]);
});

test('outreach and replies carry the conversation, read from the Gmail thread as before', () => {
  const outbound = { id: 'o1', messages: [
    gmail('a', '2026-11-10T10:00:00Z', { From: owner, To: 'Buyer <buyer@fabrikam.example>', Subject: 'Northwind engineering' }, 'Hi, can we help?'),
    gmail('b', '2026-11-11T10:00:00Z', { From: 'buyer@fabrikam.example', To: owner, Subject: 'Re: Northwind engineering' }, 'Yes please.\n\nOn Mon, Nov 10, 2026, Ada wrote:\n> Hi'),
  ] };
  const sent = outreachInThread(outbound, owner);
  assert.equal(sent.prospect, 'fabrikam.example'); assert.equal(sent.ref, 'o1:outreach'); assert.equal(sent.title, 'Northwind engineering');
  assert.equal(sent.conversation.channel, 'email'); assert.equal('messages' in sent, false, 'no Gmail-shaped messages next to the conversation');
  const reply = replyInThread(outbound, owner);
  assert.deepEqual([reply.prospect, reply.ref, reply.at], ['fabrikam.example', 'o1', '2026-11-11T10:00:00.000Z']);
  assert.deepEqual(reply.conversation.messages.map((m) => m.text), ['Hi, can we help?', 'Yes please.']);

  const autoOnly = { id: 'o2', messages: [outbound.messages[0], gmail('c', '2026-11-11T10:00:00Z', { From: 'buyer@fabrikam.example', To: owner, 'Auto-Submitted': 'auto-replied' }, 'Away')] };
  assert.equal(replyInThread(autoOnly, owner), null, 'an auto-reply is not a reply');
  const evidence = extractThreadEvidence({ id: 's1', messages: [gmail('s', '2026-11-12T10:00:00Z', { From: 'DocuSign <dse@docusign.net>', To: owner, Subject: 'Completed: Order Form with Globex Ltd' }, 'All parties have signed.')] }, owner);
  assert.deepEqual(evidence.signed.map((s) => [s.ref, s.sender, s.body]), [['gmail:s', 'dse@docusign.net', 'All parties have signed.']]);
});

test('evidence stored before conversations is read back as a conversation', async () => {
  const legacy = { prospect: 'fabrikam.example', perThread: true, at: '2026-11-11T10:00:00.000Z', ref: 'o1', title: 'Hi', messages: [
    { from: 'Ada <ada@northwind.example>', to: 'Buyer <buyer@fabrikam.example>', cc: '', date: '2026-11-10T10:00:00.000Z', subject: 'Hi', text: 'Can we help?' },
    { from: 'buyer@fabrikam.example', to: owner, cc: '', date: '2026-11-11T10:00:00.000Z', subject: 'Re: Hi', text: 'Yes.\n\nOn Mon, Nov 10, 2026, Ada wrote:\n> Can we help?' },
  ] };
  const state = { consumed: '1', v: 2, outreach: {}, replies: { o1: legacy }, signed: {} };
  const store = { getState: async () => JSON.stringify(state), setState: async () => {} };
  const [box] = await readAttributionMailboxes(store, [{ id: 'ada', email: owner }]);
  const [row] = box.replies;
  assert.equal('messages' in row, false);
  assert.deepEqual(row.conversation, { channel: 'email', ref: 'o1', participants: [
    { role: 'player', identity: owner, name: 'Ada' }, { role: 'party', identity: 'buyer@fabrikam.example', name: 'Buyer' }],
  messages: [{ sender: owner, at: '2026-11-10T10:00:00.000Z', text: 'Can we help?' }, { sender: 'buyer@fabrikam.example', at: '2026-11-11T10:00:00.000Z', text: 'Yes.' }] });
});

test('a claim is checked against the conversations found in the mailbox, read with their channel', async () => {
  const thread = { id: 'c1', messages: [
    gmail('a', '2026-11-10T10:00:00Z', { From: owner, To: 'buyer@fabrikam.example', Subject: 'Pilot' }, 'Shall we sign?'),
    gmail('b', '2026-11-11T10:00:00Z', { From: 'Buyer <buyer@fabrikam.example>', To: owner }, 'Signed and attached.\n\nOn Mon, Ada wrote:\n> Shall we sign?'),
  ] };
  const google = {
    get: async (_who, _scope, raw) => (new URL(raw).pathname.endsWith('/messages') ? { messages: [{ id: 'a', threadId: 'c1' }] } : thread),
    listEvents: async () => ({ items: [] }),
  };
  const evidence = await new OutreachSource({ google, players: [{ id: 'ada', email: owner }] }).evidence('fabrikam.example', '2026-11-12T00:00:00Z');
  assert.deepEqual(evidence.conversations.map((c) => [c.channel, c.ref, c.messages.at(-1).text]), [['email', 'c1', 'Signed and attached.']]);
  const asked = [];
  const runner = { run: async (args) => { asked.push(args.prompt); return { output: { verdict: 'met', reason: 'Signed.' }, model: 'm' }; } };
  const judge = createJudge({ runner, prompts: async (name) => ({ text: `[${name}]`, version: 'v' }) });
  await judge.checkOutreach({ prospect: 'fabrikam.example', stage: 'deal', ...evidence });
  assert.match(asked[0], /Conversations:\n\{"channel":"email","participants":\[\{"who":"ada@northwind.example","role":"player"\}/);
  assert.doesNotMatch(asked[0], /On Mon, Ada wrote/);
});

test('machines on a calendar invite are marked, so they are never taken for a party', () => {
  const [meeting] = meetingsFromEvents([{ id: 'e1', summary: 'Intro', end: { dateTime: '2026-11-10T10:00:00Z' }, organizer: { email: 'pat@acme.com' }, attendees: [
    { email: owner, self: true, responseStatus: 'accepted' }, { email: 'pat@acme.com', displayName: 'Pat', responseStatus: 'accepted' },
    { email: 'calendar-invite@lu.ma.luma-mail.com', responseStatus: 'accepted' }] }], owner, '2026-11-12T00:00:00Z');
  assert.deepEqual(partiesOf({ ...meeting, kind: 'outreach', source: 'calendar', stage: 'meeting' }), [{ party: 'acme.com', people: ['Pat <pat@acme.com>'], role: 'organizer, accepted' }]);
});
