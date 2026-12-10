import './helpers.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { partiesOf, scoredSummary } from '../../src/engine/parties.js';
import { conversationView, evidenceView } from '../../src/engine/conversation.js';

const at = (h) => `2026-11-0${h}T09:00:00.000Z`;
// An investor network relays a connection: the network writes first, the investor it names answers.
const intro = {
  channel: 'email', ref: 't1',
  participants: [
    { role: 'party', identity: 'investors@accelerator.example', name: 'Ana Lee via Accelerator' },
    { role: 'player', identity: 'ada@northwind.example', name: 'Ada' },
    { role: 'player', identity: 'ben@northwind.example' },
    { role: 'party', identity: 'ana@fund.vc', name: 'Ana Lee' },
    { role: 'party', identity: 'no-reply@calendly.com', automated: true },
    { role: 'party', identity: 'zed@gmail.com', name: 'Zed' },
  ],
  messages: [
    { sender: 'investors@accelerator.example', at: at(1), text: 'Ana is interested.' },
    { sender: 'ada@northwind.example', at: at(2), text: 'Book here.' },
    { sender: 'ana@fund.vc', at: at(3), text: 'Booked.' },
    { sender: 'ana@fund.vc', at: at(4), text: 'Adding Zed.' },
  ],
};

test('a conversation lists every outside party with what it did, the ones who wrote first', () => {
  assert.deepEqual(partiesOf({ kind: 'outreach', source: 'email', stage: 'reply', prospect: 'accelerator.example', conversation: intro }), [
    { party: 'fund.vc', people: ['Ana Lee <ana@fund.vc>'], role: 'wrote 2 of 4 messages' },
    { party: 'accelerator.example', people: ['Ana Lee via Accelerator <investors@accelerator.example>'], role: 'started the conversation, wrote 1 of 4 messages' },
    { party: 'zed@gmail.com', people: ['Zed <zed@gmail.com>'], role: 'only addressed, never wrote' },
  ], 'players and automated senders are not parties; free mail is a person, not a company');
});

test('on LinkedIn a party is the profile itself', () => {
  const dm = { channel: 'linkedin', ref: 'chat-1', participants: [
    { role: 'player', identity: 'linkedin.com/in/ada-northwind', name: 'Ada' }, { role: 'party', identity: 'linkedin.com/in/ana-lee', name: 'Ana Lee' }],
  messages: [{ sender: 'linkedin.com/in/ada-northwind', at: at(1), text: 'Hi Ana' }, { sender: 'linkedin.com/in/ana-lee', at: at(2), text: 'Hi!' }] };
  assert.deepEqual(partiesOf({ kind: 'outreach', stage: 'reply', prospect: 'linkedin.com/in/ana-lee', conversation: dm }), [
    { party: 'linkedin.com/in/ana-lee', people: ['Ana Lee <linkedin.com/in/ana-lee>'], role: 'wrote 1 of 2 messages' }]);
});

test('a meeting lists its outside attendees; a signed notice its named party; code, posts and folders none', () => {
  assert.deepEqual(partiesOf({ kind: 'outreach', source: 'calendar', stage: 'meeting', prospect: 'northwind.io', organizer: { email: 'ana@northwind.io' }, attendees: [
    { email: 'ada@northwind.example', self: true, responseStatus: 'accepted' }, { email: 'Ana@northwind.io', displayName: 'Ana Lee', responseStatus: 'accepted' },
    { email: 'room@resource.calendar.google.com', resource: true }, { email: 'bo@other.co', responseStatus: 'tentative' }] }), [
    { party: 'northwind.io', people: ['Ana Lee <ana@northwind.io>'], role: 'organizer, accepted' },
    { party: 'other.co', people: ['bo@other.co'], role: 'invited, tentative' }]);
  assert.deepEqual(partiesOf({ kind: 'outreach', source: 'signed', stage: 'deal', prospect: 'jane doe', counterparty: 'Jane Doe' }), [{ party: 'jane doe', name: 'Jane Doe', people: [], role: 'named in the signed notice' }]);
  assert.deepEqual(partiesOf({ kind: 'outreach', source: 'email', stage: 'reply', prospect: 'acme.example#t9' }), [{ party: 'acme.example', people: [], role: 'the recorded counterparty' }]);
  for (const event of [{ kind: 'pr' }, { kind: 'social' }, { kind: 'outreach', source: 'drive', prospect: 'repas' }, null]) assert.deepEqual(partiesOf(event), []);
});

test('the models read a conversation with its channel, who is who, and both ends of a long one', () => {
  const view = conversationView(intro);
  assert.equal(view.channel, 'email');
  assert.deepEqual(view.participants[0], { who: 'Ana Lee via Accelerator <investors@accelerator.example>', role: 'party' });
  assert.deepEqual(view.participants[4], { who: 'no-reply@calendly.com', role: 'party', automated: true });
  assert.deepEqual(view.messages[1], { n: 2, from: 'Ada <ada@northwind.example>', at: at(2), text: 'Book here.' });

  const long = { channel: 'email', ref: 't2', participants: intro.participants, messages: Array.from({ length: 40 }, (_, i) => ({ sender: 'ana@fund.vc', at: at(1), text: 'x'.repeat(i === 39 ? 9_000 : 10) })) };
  const shown = conversationView(long);
  assert.equal(shown.messageCount, 40); assert.match(shown.messagesOmitted, /25 messages/);
  assert.deepEqual(shown.messages.map((m) => m.n), [1, 2, 3, ...Array.from({ length: 12 }, (_, i) => 29 + i)]);
  assert.ok(shown.messages.at(-1).text.length < 3_100);

  const event = { kind: 'outreach', stage: 'reply', title: 'T', conversation: long };
  assert.deepEqual(evidenceView(event), { kind: 'outreach', stage: 'reply', title: 'T', conversation: shown });
  assert.deepEqual(evidenceView({ kind: 'outreach', source: 'claim', conversations: [intro] }).conversations, [view], 'a claim reads every conversation found for it');
  const meeting = { kind: 'outreach', stage: 'meeting', title: 'Call' }; assert.equal(evidenceView(meeting), meeting);
});

test('a party\'s history is summed by stage, the weightiest stages first', () => {
  assert.equal(scoredSummary([]), null); assert.equal(scoredSummary(undefined), null);
  const rows = [
    { stage: 'reply', at: '2026-11-01T10:00:00Z', title: 'Re: pilot', player: 'ada' }, { stage: 'reply', at: new Date('2026-11-03T10:00:00Z'), title: 'Re: drawings', player: 'ben' },
    { stage: 'outreach', at: '2026-10-01T10:00:00Z', title: 'Hello', player: 'ada' }, { stage: 'deal', at: '2026-10-20T10:00:00Z', title: 'Order form signed', player: null },
    { stage: 'meeting', at: '2026-10-10T10:00:00Z', title: null, player: 'ada' }];
  assert.deepEqual(scoredSummary(rows), { counts: { reply: 2, outreach: 1, deal: 1, meeting: 1 }, recent: [
    { stage: 'deal', on: '2026-10-20', title: 'Order form signed' }, { stage: 'meeting', on: '2026-10-10', by: 'ada' },
    { stage: 'reply', on: '2026-11-03', title: 'Re: drawings', by: 'ben' }, { stage: 'reply', on: '2026-11-01', title: 'Re: pilot', by: 'ada' }] });
});

test('a calendar booking without displayName extracts the attendee name from description or title, and scoredSummary keeps source, category and rationale', () => {
  const fromDesc = partiesOf({
    kind: 'outreach', source: 'calendar', stage: 'meeting', prospect: 'sharmila@gmail.com',
    title: '20-30 min chat with Emil (Marengo) (Sharmila  Bokka)',
    description: '<b>Booked by</b>\nSharmila  Bokka\nsharmila@gmail.com\n<br>Quick chat about data center design.',
    organizer: { email: 'ada@northwind.example' },
    attendees: [{ email: 'ada@northwind.example', self: true, responseStatus: 'accepted' }, { email: 'sharmila@gmail.com', responseStatus: 'accepted' }],
  });
  assert.deepEqual(fromDesc, [{ party: 'sharmila@gmail.com', people: ['Sharmila Bokka <sharmila@gmail.com>'], role: 'invited, accepted' }]);

  const fromTitle = partiesOf({
    kind: 'outreach', source: 'calendar', stage: 'meeting', prospect: 'ajay99@gmail.com',
    title: '30 min with Zeno (Ajay Kumar)',
    description: '',
    organizer: { email: 'ada@northwind.example' },
    attendees: [{ email: 'ada@northwind.example', self: true, responseStatus: 'accepted' }, { email: 'ajay99@gmail.com', responseStatus: 'accepted' }],
  });
  assert.deepEqual(fromTitle, [{ party: 'ajay99@gmail.com', people: ['Ajay Kumar <ajay99@gmail.com>'], role: 'invited, accepted' }]);

  const summary = scoredSummary([{ stage: 'reply', at: '2026-11-02T10:00:00Z', title: '', player: 'ada', source: 'linkedin', category: 'customer', rationale: 'Customer discovery about electrical design.' }]);
  assert.deepEqual(summary, {
    counts: { reply: 1 },
    recent: [{ stage: 'reply', on: '2026-11-02', by: 'ada', source: 'linkedin', category: 'customer', rationale: 'Customer discovery about electrical design.' }],
  });
});
