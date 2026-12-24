// People who write through a relay's shared address (connectors/google/relays.js): each is their own party, the same one
// in every mail, and someone credited under the shared address before is still recognised.
import test from 'node:test';
import assert from 'node:assert/strict';
import { behindRelays, firstBehind, sharedAddressOf } from '../../../src/connectors/google/relays.js';

const owner = 'ada@northwind.example', SHARED = 'bookface@ycombinator.com';
const reply = (chat) => `bf-m-${chat}-77-0a1b2c3d@inbound.ycombinator.com`;
// A notification as the mailbox keeps it: who wrote, the time, a link to the message, the words, and the relay's footer.
const line = (who, chat, text, n = 1) => `${who}·9:2${n} AM ( https://chat.example/messages/${chat}?campaign=chat-daily#message-${n} )${text}`;
const notification = (heading, chat, ...lines) => `------\nNew messages ${heading}\n------\n\n${lines.join('\n\n')}\n\nView messages ( https://chat.example/messages/${chat}?from=messages_notification.daily )To mute this chat, click here.`;
const ANA = 'Ana Lee · Contoso (W26)', FABRIKAM = 'Fabrikam logoFabrikam (S25)', GLOBEX = 'Globex logoGlobex (S25)';
const thread = (ref, ...messages) => ({
  channel: 'email', ref, title: 'New messages',
  participants: [...new Set(messages.flatMap((m) => [m.sender, ...m.to]))].map((identity) => ({ role: identity === owner ? 'player' : 'party', identity, ...(identity === SHARED ? { name: 'The Relay' } : {}) })),
  messages,
});
const relayed = (text, at = '2026-11-18T09:00:00.000Z') => ({ sender: SHARED, to: [owner], at, text });
const answer = (chat, at = '2026-11-18T10:00:00.000Z') => ({ sender: owner, to: [reply(chat)], at, text: 'Happy to.' });
const parties = (c) => c.participants.filter((p) => p.role === 'party').map((p) => p.identity);

test('a relayed mail is from the person in it, in their own words, and an answer to the chat is to them', () => {
  const read = behindRelays(thread('t1', relayed(notification('with Ana Lee', 501, line(ANA, 501, 'Can we compare notes?'))), answer(501)));
  assert.deepEqual(read.participants, [{ role: 'player', identity: owner }, { role: 'party', identity: 'bookface+ana-lee@ycombinator.com', name: 'Ana Lee' }]);
  assert.deepEqual(read.messages.map((m) => [m.sender, m.to, m.text]), [
    ['bookface+ana-lee@ycombinator.com', [owner], 'Can we compare notes?'], [owner, ['bookface+ana-lee@ycombinator.com'], 'Happy to.']]);
  assert.deepEqual(behindRelays(read), read, 'reading it again changes nothing');
});

test('the same person is one party in every mail and chat; two people are two', () => {
  const ana = parties(behindRelays(thread('t1', relayed(notification('with Ana Lee', 501, line(ANA, 501, 'Hi'))), answer(501))));
  const again = parties(behindRelays(thread('t2', relayed(notification('with Ana Lee', 502, line('Ana Lee · Contoso Labs (W26)', 502, 'Hi again'), line(ANA, 502, 'One more', 2))), answer(502))));
  const bo = parties(behindRelays(thread('t3', relayed(notification('with Bo Díaz', 503, line('Bo Díaz · Globex (S25)', 503, 'Hello'))), answer(503))));
  assert.deepEqual([ana, again, bo], [['bookface+ana-lee@ycombinator.com'], ['bookface+ana-lee@ycombinator.com'], ['bookface+bo-diaz@ycombinator.com']]);
});

test('a chat that names only companies: each is its own party, and an answer goes to whoever had written by then', () => {
  const read = behindRelays(thread('t1',
    relayed(notification('in Cy & Northwind', 601, line(FABRIKAM, 601, 'First')), '2026-11-18T09:00:00.000Z'),
    answer(601, '2026-11-18T10:00:00.000Z'),
    relayed(notification('in Cy & Northwind', 601, line(FABRIKAM, 601, 'Second'), line(GLOBEX, 601, 'Third', 2)), '2026-11-18T11:00:00.000Z'),
    answer(601, '2026-11-18T12:00:00.000Z')));
  const fabrikam = 'bookface+fabrikam-601@ycombinator.com', globex = 'bookface+globex-601@ycombinator.com';
  assert.deepEqual(read.participants.slice(1), [{ role: 'party', identity: fabrikam, name: 'Fabrikam, in Cy & Northwind' }, { role: 'party', identity: globex, name: 'Globex, in Cy & Northwind' }]);
  assert.deepEqual(read.messages.map((m) => [m.sender, m.to, m.text]), [
    [fabrikam, [owner], 'First'], [owner, [fabrikam], 'Happy to.'],
    [fabrikam, [owner], 'Second'], [globex, [owner], 'Third'], [owner, [fabrikam, globex], 'Happy to.']]);
  // Someone else at the company, in a chat of their own.
  assert.deepEqual(parties(behindRelays(thread('t2', relayed(notification('in Di & Northwind', 602, line(FABRIKAM, 602, 'Hi')))))), ['bookface+fabrikam-602@ycombinator.com']);
});

test('without an author line the heading names the person; without a name the shared address stays; an answer alone is to the chat', () => {
  const read = (text) => behindRelays(thread('t1', relayed(text), answer(501)));
  assert.deepEqual(parties(read('New messages with Ana Lee\nHi there')), ['bookface+ana-lee@ycombinator.com']);
  assert.deepEqual(parties(read('Your weekly digest')), [SHARED, 'bookface+501@ycombinator.com']);
  assert.deepEqual(parties(behindRelays(thread('t2', answer(501)))), ['bookface+501@ycombinator.com']);
});

test('mail that is not from a relay is returned as it is', () => {
  const plain = { channel: 'email', ref: 't', participants: [{ role: 'party', identity: 'ana@ycombinator.com' }], messages: [{ sender: 'ana@ycombinator.com', to: [owner], text: notification('with Bo', 1, line(ANA, 1, 'Hi')) }] };
  assert.equal(behindRelays(plain), plain);
});

test('someone credited under the shared address is recognised from the conversation as it was stored', () => {
  const stored = thread('t1', relayed(notification('with Ana Lee', 501, line(ANA, 501, 'Hi'))), answer(501));
  assert.equal(firstBehind(stored, SHARED), 'bookface+ana-lee@ycombinator.com');
  assert.equal(firstBehind(behindRelays(stored), SHARED), 'bookface+ana-lee@ycombinator.com');
  assert.equal(firstBehind(thread('t2', { sender: 'pat@acme.example', to: [owner], text: 'Hi' }), SHARED), null);
  assert.equal(firstBehind(null, SHARED), null);
  assert.equal(sharedAddressOf('bookface+ana-lee@ycombinator.com'), SHARED);
  for (const other of [SHARED, 'pat+news@acme.example', 'ana@ycombinator.com', undefined]) assert.equal(sharedAddressOf(other), null);
});
