import './helpers.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { partiesOf, mailboxesOf, ownText, threadView, outreachView, scoredSummary } from '../../src/engine/parties.js';

test('address headers are read as people, quoted names with commas included', () => {
  assert.deepEqual(mailboxesOf('Ana Lee <Ana@Northwind.io>, "Lee, Bo" <bo@y.com>, c@z.com'), [
    { name: 'Ana Lee', address: 'ana@northwind.io' }, { name: 'Lee, Bo', address: 'bo@y.com' }, { name: '', address: 'c@z.com' }]);
  assert.deepEqual(mailboxesOf(''), []); assert.deepEqual(mailboxesOf(null), []);
});

test('a thread lists every outside party with what it did, the ones who wrote first', () => {
  const parties = partiesOf({ kind: 'outreach', source: 'gmail', stage: 'reply', prospect: 'accelerator.example#t1', messages: [
    { from: 'Ana Lee via Accelerator <investors@accelerator.example>', to: 'Ada <ada@northwind.example>, ben@northwind.example', cc: 'Ana Lee <ana@fund.vc>', subject: 'Connecting Ana Lee <> Northwind', text: 'Ana is interested.' },
    { from: 'Ada <ada@northwind.example>', to: 'Ana Lee <ana@fund.vc>', cc: 'ben@northwind.example, no-reply@calendly.com', subject: 'Re: Connecting', text: 'Book here.' },
    { from: 'Ana Lee <ana@fund.vc>', to: 'ada@northwind.example', cc: '', subject: 'Re: Connecting', text: 'Booked.' },
    { from: 'Ana Lee <ana@fund.vc>', to: 'ada@northwind.example', cc: 'Zed <zed@gmail.com>', subject: 'Re: Connecting', text: 'Adding Zed.' },
  ] });
  assert.deepEqual(parties, [
    { party: 'fund.vc', people: ['Ana Lee <ana@fund.vc>'], role: 'wrote 2 of 4 messages' },
    { party: 'accelerator.example', people: ['Ana Lee via Accelerator <investors@accelerator.example>'], role: 'started the thread, wrote 1 of 4 messages' },
    { party: 'zed@gmail.com', people: ['Zed <zed@gmail.com>'], role: 'only addressed, never wrote' },
  ], 'teammates and automated senders are not parties; free mail is a person, not a company');
});

test('a meeting lists its outside attendees; a signed notice its named party; code, posts and folders none', () => {
  assert.deepEqual(partiesOf({ kind: 'outreach', source: 'calendar', stage: 'meeting', prospect: 'northwind.io', organizer: { email: 'ana@northwind.io' }, attendees: [
    { email: 'ada@northwind.example', self: true, responseStatus: 'accepted' }, { email: 'Ana@northwind.io', displayName: 'Ana Lee', responseStatus: 'accepted' },
    { email: 'room@resource.calendar.google.com', resource: true }, { email: 'bo@other.co', responseStatus: 'tentative' }] }), [
    { party: 'northwind.io', people: ['Ana Lee <ana@northwind.io>'], role: 'organizer, accepted' },
    { party: 'other.co', people: ['bo@other.co'], role: 'invited, tentative' }]);
  assert.deepEqual(partiesOf({ kind: 'outreach', source: 'signed', stage: 'deal', prospect: 'jane doe', counterparty: 'Jane Doe' }), [{ party: 'jane doe', name: 'Jane Doe', people: [], role: 'named in the signed notice' }]);
  assert.deepEqual(partiesOf({ kind: 'outreach', source: 'gmail', stage: 'reply', prospect: 'acme.example#t9' }), [{ party: 'acme.example', people: [], role: 'the recorded counterparty' }]);
  for (const event of [{ kind: 'pr' }, { kind: 'social' }, { kind: 'outreach', source: 'drive', prospect: 'repas' }, null]) assert.deepEqual(partiesOf(event), []);
});

test('the models read each message\'s own words: no markup, no quoted history, long threads keep both ends', () => {
  assert.equal(ownText('Sounds good, Tuesday works.\n\nOn Mon, Nov 2, 2026 at 9:00 AM Ana Lee <ana@northwind.io>\nwrote:\n> Can we talk?\n> Thanks'), 'Sounds good, Tuesday works.');
  assert.equal(ownText('<html><head><style>p{color:red}</style></head><body><p>Hi Ada,</p><div>Deck&nbsp;attached &amp; signed.</div></body></html>'), 'Hi Ada,\n Deck attached & signed.');
  assert.equal(ownText('Yes.\n-----Original Message-----\nFrom: a@b.co'), 'Yes.');
  assert.match(ownText('---------- Forwarded message ---------\nFrom: Ana <ana@northwind.io>\nSubject: RFQ\n\nPlease quote.'), /Please quote/, 'a forward is the message, not history');
  assert.equal(ownText('> only a quote'), '> only a quote', 'never empty: falls back to the start of the message');
  const messages = Array.from({ length: 40 }, (_, i) => ({ from: `p${i}@x.co`, to: 'ada@northwind.example', cc: '', subject: `m${i}`, text: 'x'.repeat(i === 39 ? 9_000 : 10) }));
  const view = threadView(messages);
  assert.equal(view.omitted, 25); assert.deepEqual(view.messages.map((m) => m.n), [1, 2, 3, ...Array.from({ length: 12 }, (_, i) => 29 + i)]);
  assert.ok(view.messages.at(-1).text.length < 3_100); assert.equal('cc' in view.messages[0], false);
  const shown = outreachView({ kind: 'outreach', stage: 'reply', title: 'T', messages });
  assert.equal(shown.messageCount, 40); assert.match(shown.messagesOmitted, /25 messages/); assert.equal(shown.messages.length, 15);
  const meeting = { kind: 'outreach', stage: 'meeting', title: 'Call' }; assert.equal(outreachView(meeting), meeting);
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
