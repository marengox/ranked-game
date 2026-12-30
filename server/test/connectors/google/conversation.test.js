import '../../engine/helpers.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { conversationOf, extractThreadEvidence, isAutomatedAddress, isMachineAddress } from '../../../src/connectors/google/gmail.js';
import { readAttributionMailboxes } from '../../../src/connectors/google/mailbox.js';
import { OutreachSource, meetingsFromEvents } from '../../../src/connectors/google/outreach.js';
import { partiesOf } from '../../../src/engine/parties.js';
import { conversationView } from '../../../src/engine/conversation.js';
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

test('a Gmail thread becomes an email conversation: players and parties, each message with its sender, recipients, time and own words', () => {
  const conversation = conversationOf(intro, owner);
  assert.deepEqual(conversation, {
    channel: 'email',
    ref: 't1',
    title: 'Connecting Ana Lee <> Northwind',
    participants: [
      { role: 'party', identity: 'investors@accelerator.example', name: 'Ana Lee via Accelerator' },
      { role: 'player', identity: 'ada@northwind.example', name: 'Ada' },
      { role: 'player', identity: 'ben@northwind.example' },
      { role: 'party', identity: 'ana@fund.vc', name: 'Lee, Ana' },
      { role: 'party', identity: 'no-reply@calendly.com', automated: true },
    ],
    messages: [
      { sender: 'investors@accelerator.example', to: ['ada@northwind.example', 'ben@northwind.example', 'ana@fund.vc'], at: '2026-11-01T09:00:00.000Z', text: 'Hi Ada,\n Meet Ana Lee & her fund.' },
      { sender: 'ada@northwind.example', to: ['ana@fund.vc', 'no-reply@calendly.com'], at: '2026-11-02T09:00:00.000Z', text: 'Here is my booking link.' },
      { sender: 'ana@fund.vc', to: ['ada@northwind.example'], at: '2026-11-03T09:00:00.000Z', text: 'Tuesday works for me.' },
      { sender: 'ana@fund.vc', to: ['ada@northwind.example'], at: '2026-11-03T10:00:00.000Z', text: 'I am out of the office until Monday.', automated: true },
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

test('drafts and mail that has not gone out are nobody\'s words: not in the messages, the participants or the signed notices', () => {
  const draft = (message) => ({ ...message, labelIds: ['DRAFT'] });
  const thread = { id: 't4', messages: [
    gmail('a', '2026-11-01T09:00:00Z', { From: 'pat@acme.com', To: owner, Subject: 'Hello' }, 'Hi'),
    draft(gmail('b', '2026-11-01T10:00:00Z', { From: owner, To: 'pat@acme.com, kim@globex.example' }, 'Not yet')),
    { ...gmail('s', '2026-11-05T09:00:00Z', { From: `Ada <${owner}>`, To: 'kim@globex.example' }, 'Goes out on Thursday'), labelIds: ['SCHEDULED'] },
    draft(gmail('c', '2026-11-01T11:00:00Z', { From: 'dse@docusign.net', To: owner, Subject: 'Completed: Order form' }, 'Signed')),
  ] };
  const conversation = conversationOf(thread, owner);
  assert.deepEqual([conversation.participants.map((p) => p.identity), conversation.messages.map((m) => m.text)], [['pat@acme.com', owner], ['Hi']]);
  assert.deepEqual(extractThreadEvidence(thread, owner), { conversations: [], signed: [] });
});

test('a person at a shared desk or on a list is a person; no-reply addresses, auto-replies and newsletters are not', () => {
  for (const address of ['support@acme.com', 'billing@acme.com', 'invoices@acme.com', 'receipts@acme.com', 'alerts@acme.com']) {
    assert.deepEqual([isMachineAddress(address), isAutomatedAddress(address)], [false, true], `${address}: only a calendar invite takes it for a machine`);
  }
  for (const address of ['no-reply@acme.com', 'noreply+x1@acme.com', 'hello+noreply@acme.com', 'orders-noreply@acme.com', 'do_not_reply@acme.com', 'mailer-daemon@acme.com', 'notifications@acme.com', 'dse@docusign.net', 'alerts@mercury.com']) {
    assert.equal(isMachineAddress(address), true, address);
  }
  const from = (address, headers = {}) => {
    const thread = { id: 't5', messages: [gmail('a', '2026-11-01T09:00:00Z', { From: address, To: owner, ...headers }, 'Hi'), gmail('b', '2026-11-01T10:00:00Z', { From: owner, To: address }, 'Hello')] };
    const [conversation] = extractThreadEvidence(thread, owner).conversations;
    return conversation ? Boolean(conversation.messages[0].automated) : null;
  };
  const list = { 'List-Id': '<founders.group.example>', Precedence: 'list' };
  assert.equal(from('support@acme.com'), false);
  assert.equal(from('no-reply@acme.com'), null, 'nobody is there');
  assert.equal(from('support@acme.com', { 'Auto-Submitted': 'auto-replied' }), true);
  assert.equal(from('support@acme.com', { 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' }), true);
  assert.equal(from('pat@acme.com', { 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' }), false, 'a person whose mail tool adds it');
  assert.equal(from('pat@acme.com', list), false);
  assert.equal(from('news@acme.com', { ...list, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' }), true);
});

test('a group that writes From its own address still shows who wrote', () => {
  const thread = { id: 't6', messages: [gmail('a', '2026-11-01T09:00:00Z', { From: "'Pat Roe' via Hello <hello@northwind.example>", 'X-Original-From': 'Pat Roe <pat@acme.com>', 'List-Id': '<hello.northwind.example>', To: 'hello@northwind.example' }, 'Hi')] };
  const { participants, messages } = conversationOf(thread, owner);
  assert.deepEqual([messages[0].sender, participants[0]], ['pat@acme.com', { role: 'party', identity: 'pat@acme.com', name: 'Pat Roe' }]);
});

test('what the player sends from an alias is theirs; what a teammate sends stays the teammate\'s', () => {
  const sent = (message) => ({ ...message, labelIds: ['SENT'] });
  const thread = { id: 't7', messages: [
    sent(gmail('a', '2026-11-01T09:00:00Z', { From: 'Ada <hello@northwind.example>', To: 'pat@acme.com', Cc: 'ben@northwind.example' }, 'From our shared address')),
    gmail('b', '2026-11-01T10:00:00Z', { From: 'pat@acme.com', To: 'hello@northwind.example, ada@home.example' }, 'Hi'),
    sent(gmail('c', '2026-11-01T11:00:00Z', { From: 'Ada <ada@home.example>', To: 'pat@acme.com' }, 'From my own address')),
    gmail('d', '2026-11-01T12:00:00Z', { From: 'ben@northwind.example', To: 'pat@acme.com' }, 'Ben here'),
  ] };
  const { participants, messages } = extractThreadEvidence(thread, owner).conversations[0];
  assert.deepEqual(messages.map((m) => m.sender), [owner, 'pat@acme.com', owner, 'ben@northwind.example']);
  assert.deepEqual(participants.filter((p) => p.role === 'party').map((p) => p.identity), ['pat@acme.com']);
  assert.deepEqual(messages[1].to, ['hello@northwind.example', owner]);
});

test('the models see who each message was addressed to, up to ten people', () => {
  const many = Array.from({ length: 12 }, (_, i) => `p${i}@acme.com`);
  const view = conversationView({ channel: 'email', participants: [{ role: 'party', identity: 'pat@acme.com', name: 'Pat' }], messages: [
    { sender: owner, to: ['pat@acme.com'], text: 'Fwd' }, { sender: owner, to: many, text: 'All' }, { sender: owner, text: 'Chat' }] });
  assert.deepEqual(view.messages.map((m) => m.to), [['Pat <pat@acme.com>'], many.slice(0, 10), undefined]);
});

test('the mailbox keeps a thread as a conversation only when the owner wrote in it to a real outside person', () => {
  const outbound = { id: 'o1', messages: [
    gmail('a', '2026-11-10T10:00:00Z', { From: owner, To: 'Buyer <buyer@fabrikam.example>', Subject: 'Northwind engineering' }, 'Hi, can we help?'),
    gmail('b', '2026-11-11T10:00:00Z', { From: 'buyer@fabrikam.example', To: owner, Subject: 'Re: Northwind engineering' }, 'Yes please.\n\nOn Mon, Nov 10, 2026, Ada wrote:\n> Hi'),
  ] };
  const [kept] = extractThreadEvidence(outbound, owner).conversations;
  assert.deepEqual([kept.channel, kept.ref, kept.title, kept.owner, kept.at], ['email', 'o1', 'Northwind engineering', owner, '2026-11-11T10:00:00.000Z']);
  assert.deepEqual(kept.messages.map((m) => [m.sender, m.to, m.text]), [[owner, ['buyer@fabrikam.example'], 'Hi, can we help?'], ['buyer@fabrikam.example', [owner], 'Yes please.']]);
  const unanswered = { id: 'n1', messages: [gmail('n', '2026-11-11T10:00:00Z', { From: 'pat@acme.com', To: owner, Subject: 'Hello' }, 'Hi Ada')] };
  assert.deepEqual(extractThreadEvidence(unanswered, owner).conversations, [], 'the owner never wrote');
  const newsletter = { id: 'n2', messages: [gmail('l', '2026-11-11T10:00:00Z', { From: owner, To: 'list@acme.com', 'List-Id': '<news>' }, 'News')] };
  assert.deepEqual(extractThreadEvidence(newsletter, owner).conversations, [], 'only bulk mail from the owner');
  const booking = { id: 'n3', messages: [gmail('bk', '2026-11-11T10:00:00Z', {
    From: `Ada <${owner}>`, To: `${owner}, buyer@fabrikam.example`, Subject: 'Appointment booked: 30 min with Ada (Buyer) @ Fri Nov 13, 2026 9:30am - 10am (GMT) (Ada)',
  }, '30 min with Ada (Buyer)\nBooked by\nBuyer\nbuyer@fabrikam.example\n\n~~//~~\n\nPowered by Google Calendar appointment scheduling.')] };
  assert.deepEqual(extractThreadEvidence(booking, owner).conversations, [], 'Google Calendar appointment confirmation is automated, not outreach');
  const evidence = extractThreadEvidence({ id: 's1', messages: [gmail('s', '2026-11-12T10:00:00Z', { From: 'DocuSign <dse@docusign.net>', To: owner, Subject: 'Completed: Order Form with Globex Ltd' }, 'All parties have signed.')] }, owner);
  assert.deepEqual(evidence.conversations, []);
  assert.deepEqual(evidence.signed.map((s) => [s.ref, s.document, s.sender, s.body]), [['gmail:s', 'gmail:s', 'dse@docusign.net', 'All parties have signed.']]);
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
  assert.deepEqual(row.conversation, { channel: 'email', ref: 'o1', title: 'Hi', participants: [
    { role: 'player', identity: owner, name: 'Ada' }, { role: 'party', identity: 'buyer@fabrikam.example', name: 'Buyer' }],
  messages: [{ sender: owner, to: ['buyer@fabrikam.example'], at: '2026-11-10T10:00:00.000Z', text: 'Can we help?' }, { sender: 'buyer@fabrikam.example', to: [owner], at: '2026-11-11T10:00:00.000Z', text: 'Yes.' }] });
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

test('only the Calendar domain and its subdomains are Google Calendar resources', () => {
  const guest = 'pat@mycalendar.google.com';
  const attendees = [owner, 'room@calendar.google.com', 'list@group.calendar.google.com', guest]
    .map((email) => ({ email, responseStatus: 'accepted' }));
  const [meeting] = meetingsFromEvents([{ id: 'e1', end: { dateTime: '2026-11-10T10:00:00Z' }, attendees }], owner, '2026-11-12T00:00:00Z');
  assert.deepEqual(meeting.participants.filter((p) => p.role === 'party'), [{ role: 'party', identity: guest }]);
});

test('machines on a calendar invite are marked, so they are never taken for a party', () => {
  const [meeting] = meetingsFromEvents([{ id: 'e1', summary: 'Intro', end: { dateTime: '2026-11-10T10:00:00Z' }, organizer: { email: 'pat@acme.com' }, attendees: [
    { email: owner, self: true, responseStatus: 'accepted' }, { email: 'pat@acme.com', displayName: 'Pat', responseStatus: 'accepted' },
    { email: 'calendar-invite@lu.ma.luma-mail.com', responseStatus: 'accepted' }] }], owner, '2026-11-12T00:00:00Z');
  assert.deepEqual(partiesOf({ ...meeting, kind: 'outreach', source: 'calendar', stage: 'meeting' }), [{ party: 'acme.com', people: ['Pat <pat@acme.com>'], role: 'organizer, accepted' }]);
});

test('a signed notice names its document: the id the platform prints, else the Message-ID every copy shares, else the message', () => {
  const signed = (id, headers, body = '') => ({ id, internalDate: String(Date.parse('2026-11-16T10:00:00Z')), snippet: '',
    payload: { mimeType: 'text/plain', body: { data: b64(body) }, headers: [{ name: 'From', value: 'dse@docusign.net' }, { name: 'Subject', value: 'Completed: Order form' }, ...headers] } });
  const documentOf = (message) => extractThreadEvidence({ id: 't', messages: [message] }, owner).signed[0].document;
  assert.equal(documentOf(signed('m1', [{ name: 'Message-ID', value: '<a@docusign.net>' }], 'All parties have signed. Envelope ID: 1A2B3C4D-AAAA-BBBB-CCCC-0123456789AB')), 'document:1a2b3c4d-aaaa-bbbb-cccc-0123456789ab');
  assert.equal(documentOf(signed('m2', [{ name: 'Message-ID', value: '<Copy-1@docusign.net>' }])), 'message:copy-1@docusign.net');
  assert.equal(documentOf(signed('m3', [])), 'gmail:m3');
});
