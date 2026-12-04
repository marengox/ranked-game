// End-to-end intake-to-ledger tests for deals: counterparty intake, the Gmail and Drive passes, and the outreach
// pipeline's offer() that classifies, attributes and settles them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { testStore, TEST_PLAYERS, notice as signedNotice } from '../../engine/helpers.js';
import { loadEngine } from '../../../src/engine/config.js';
import { createOutreachPipeline } from '../../../src/engine/outreach-pipeline.js';
import { mailboxesOf } from '../../../src/connectors/google/index.js';
import { OutreachSource } from '../../../src/connectors/google/outreach.js';
import { createGoogleHandlers as createSourceHandlers } from '../../../src/connectors/google/sync.js';
import { prospectKey, counterpartyMatches, findMatchingEmailPlayers } from '../../../src/engine/counterparty-intake.js';
import { readPlayerWeek } from '../../../src/engine/view.js';

const mailboxes = TEST_PLAYERS.map((p) => ({ id: p.id, email: p.email }));

test('CounterpartyIntake resolves trust wires, middle initials, and nicknames without breaking firm names', () => {
  assert.equal(prospectKey('JANE Q EXAMPLE-SMITH REVOCABLE TRUST UAD 01/02/20 JANE Q EXAMPLE-SMITH TTEE'), 'jane example-smith');
  assert.equal(prospectKey('KENNETH W STONE'), 'kenneth stone');
  assert.equal(prospectKey('Hustle & Trust Ventures LLC'), 'hustle & trust ventures');
  assert.equal(counterpartyMatches('JANE Q EXAMPLE-SMITH REVOCABLE TRUST UAD 01/02/20 JANE Q EXAMPLE-SMITH TTEE', 'Jane Example-Smith'), true);
  assert.equal(counterpartyMatches('KENNETH W STONE', 'Kenny Stone'), true);
  assert.equal(counterpartyMatches('Zero Index Fund I LP', 'Zero Index'), true);
});

test('a signed SAFE in two mailboxes counts once and credits both recipients; another SAFE days later counts again', async (t) => {
  const { store, clock } = await testStore(t, '2026-11-18T12:00:00Z');
  const notice = (player, ref, at, document = 'message:safe-1@ycombinator.com') => signedNotice(ref, player, at, 'SAFE for Northwind Labs has been fully signed by Jane Example-Smith', { sender: 'safes@ycombinator.com', document });
  let ada = [notice('ada', 'gmail:safe-ada', '2026-11-13T23:38:07Z')];
  const ben = [notice('ben', 'gmail:safe-ben', '2026-11-13T23:38:07Z')];
  const judge = {
    classifySignal: async () => ({ stage: 'deal', counterparty: 'JANE Q EXAMPLE-SMITH REVOCABLE TRUST UAD 01/02/20 JANE Q EXAMPLE-SMITH TTEE', reason: 'Signed SAFE.', promptVersion: 'v', model: 'm' }),
    evaluator: {
      evaluate: async (ev) => ({
        kind: ev.kind, ref: ev.ref, relevant: true, points: 50, tier: 'exceptional',
        gateAnswers: [], rationale: 'Real investor deal.', gateVersion: 'v', gateModel: 'm',
      }),
    },
  };

  const pipeline = createOutreachPipeline({ store, judge, now: () => clock.at });
  const first = await pipeline.offer([...ada, ...ben]);
  assert.deepEqual(first, { counted: 1, rejected: 1, waiting: 0 }, 'the second copy of the notice adds nothing');
  // Both Ada and Ben received the notice, so both receive the full 50 points. Cleo gets nothing.
  const scoresNov = Object.fromEntries((await store.weeklyScores()).filter((s) => s.week === '2026-11-20').map((s) => [s.player, s.score]));
  assert.deepEqual(scoresNov, { ada: 50, ben: 50 });
  // The player week view shows the shared deal to each of them.
  assert.equal((await readPlayerWeek(store, 'ben', '2026-11-20')).items[0].points, 50);
  assert.equal((await readPlayerWeek(store, 'ada', '2026-11-20')).items[0].points, 50);

  // Another signed document with the same investor three days later is a fresh deal: there is no cooldown.
  ada = [...ada, notice('ada', 'gmail:safe-ada-2', '2026-11-17T10:00:00Z', 'message:safe-2@ycombinator.com')];
  const second = await pipeline.offer([...ada, ...ben]);
  assert.equal(second.counted, 1);
  const scoresNow = Object.fromEntries((await store.weeklyScores()).filter((s) => s.week === '2026-11-20').map((s) => [s.player, s.score]));
  assert.deepEqual(scoresNow, { ada: 100, ben: 100 });

  // Excluding and restoring reverses and restores every award.
  await store.addExcluded('jane example-smith', 'Test reversal', 'admin@northwind.example');
  assert.equal((await store.weeklyScores()).reduce((sum, s) => sum + s.score, 0), 0);
  await store.removeExcluded('jane example-smith');
  assert.equal((await store.weeklyScores()).reduce((sum, s) => sum + s.score, 0), 200);
});

test('a new customer folder no mailbox explains qualifies for the deal owner; one a mailbox saw goes to that player', async (t) => {
  const { store, db, users } = await testStore(t, '2026-11-18T12:00:00Z');
  await db.query("INSERT INTO players (id, name, lane) VALUES ('unlinked', 'Unlinked', 'engineering')");
  const { players } = await loadEngine(db);
  const email = 'deals@northwind.example';
  const configuredMailboxes = await mailboxesOf({
    settings: {}, players: () => players,
    connections: async () => [{ playerId: 'cleo', userId: users.cleo, email }],
  });
  await store.setState(`gmail_mailbox:${email}`, JSON.stringify({
    v: 2, consumed: '10', outreach: {}, signed: {},
    replies: { t1: { prospect: 'finestone.example', at: '2026-11-10T10:00:00Z', title: 'Pilot with Finestone', messages: [{ from: 'Joseph Finestone <joe@finestone.example>', to: email, subject: 'Pilot', text: 'Ready to sign' }] } },
  }));
  const drive = { get: async () => ({ files: [
    { id: 'f1', name: 'Finestone', createdTime: '2026-11-12T10:00:00Z' },
    { id: 'f2', name: 'West Mountain Partners', createdTime: '2026-11-13T10:00:00Z' },
    { id: 'f3', name: '_Archive', createdTime: '2026-11-13T10:00:00Z' },
  ] }) };
  const judge = { classifySignal: async ({ subject }) => ({ stage: 'deal', counterparty: subject.includes('Finestone') ? 'Finestone' : 'West Mountain Partners', reason: 'New customer.', promptVersion: 'v', model: 'm' }) };
  const handlers = createSourceHandlers({ store, drive, configuredMailboxes, customers: { folderId: 'folder', dealOwner: 'ben' }, judge, now: () => new Date('2026-11-18T12:00:00Z') });
  assert.deepEqual(await handlers.drive(), {});
  assert.deepEqual(Object.fromEntries((await store.weeklyScores()).map((s) => [s.player, s.score])), { cleo: 15, ben: 15 }, 'a qualified customer each; names starting with _ are ignored');
  assert.deepEqual(await handlers.drive(), {});
  assert.equal((await store.ledgerRows()).length, 2, 'offering the folders again adds nothing');
});

test('the Gmail pass runs one refresh per scoped mailbox and offers its conversations and signed notices together', async (t) => {
  const { store } = await testStore(t, '2026-11-18T12:00:00Z');
  const fetches = [];
  const google = {
    get: async (owner, _scope, raw) => {
      fetches.push(`${owner}:${new URL(raw).pathname.split('/').at(-1)}`);
      const u = new URL(raw);
      if (u.pathname.endsWith('/profile')) return { historyId: '50' };
      if (u.pathname.endsWith('/messages')) return { messages: [{ threadId: 't1-' + owner }, { threadId: 't2-' + owner }] };
      if (u.pathname.includes('/threads/t1-')) {
        return {
          id: 't1-' + owner,
          messages: [
            { id: 'm1-' + owner, internalDate: String(Date.parse('2026-11-15T10:00:00Z')), snippet: 'Hi', payload: { headers: [{ name: 'From', value: 'buyer@acme.io' }, { name: 'To', value: owner }, { name: 'Subject', value: 'Pilot' }] } },
            { id: 'm2-' + owner, internalDate: String(Date.parse('2026-11-15T11:00:00Z')), snippet: 'Sure', payload: { headers: [{ name: 'From', value: owner }, { name: 'To', value: 'buyer@acme.io' }, { name: 'Subject', value: 'Re: Pilot' }] } },
          ],
        };
      }
      if (u.pathname.includes('/threads/t2-')) {
        const investor = owner.startsWith('ben') ? 'Alice Investor' : 'Bob Investor';
        return {
          id: 't2-' + owner,
          messages: [
            { id: 'm3-' + owner, internalDate: String(Date.parse('2026-11-16T10:00:00Z')), snippet: 'Signed', payload: { headers: [{ name: 'From', value: 'safes@ycombinator.com' }, { name: 'To', value: owner }, { name: 'Subject', value: 'SAFE for Northwind Labs has been fully signed by ' + investor }] } },
          ],
        };
      }
      throw new Error('Unexpected ' + raw);
    },
    listEvents: async () => ({ items: [] }),
  };

  const handlers = createSourceHandlers({
    store,
    createSource: () => new OutreachSource({ google, players: mailboxes }),
    judge: {
      classifySignal: async ({ subject }) => ({ stage: 'deal', counterparty: subject.includes('Alice') ? 'Alice Investor' : 'Bob Investor', reason: 'Signed SAFE.', promptVersion: 'v', model: 'm' }),
      evaluator: {
        evaluate: async (ev) => ({ kind: ev.kind, ref: ev.ref, relevant: true, points: 50, tier: 'exceptional', gateAnswers: [], rationale: 'Real.', gateVersion: 'v', gateModel: 'm' }),
      },
    },
    now: () => new Date('2026-11-18T12:00:00Z'),
  });

  await Promise.all([
    handlers.gmail({ player: 'ben' }),
    handlers.gmail({ player: 'ada' }),
  ]);

  assert.equal(fetches.some((f) => f.startsWith('cleo@')), false);
  assert.equal(fetches.filter((f) => f === 'ben@northwind.example:messages').length, 1);
  assert.equal(fetches.filter((f) => f === 'ada@northwind.example:messages').length, 1);

  const byPlayer = Object.fromEntries((await store.weeklyScores()).map((s) => [s.player, s.score]));
  // Each has their own signed SAFE; the reply to the same buyer counts once, for the first to reach it.
  assert.deepEqual(byPlayer, { ben: 50, ada: 51 });
});

test('findMatchingEmailPlayers returns players in canonical order across Gmail caches and signals', () => {
  const matched = findMatchingEmailPlayers({
    prospect: 'jane example-smith',
    counterparty: 'JANE Q EXAMPLE-SMITH REVOCABLE TRUST UAD 01/02/20 JANE Q EXAMPLE-SMITH TTEE',
    mailboxes: [
      { player: 'ada', replies: { r1: { prospect: 'jexample@gmail.com', title: 'Jane Example-Smith <> Northwind Labs', at: '2026-11-13T10:00:00Z' } } },
    ],
    signals: [
      { player: 'ben', source: 'signed', counterparty: 'Jane Example-Smith', occurred_at: '2026-11-13T23:38:07Z' },
    ],
  });
  assert.deepEqual(matched, ['ben', 'ada'], 'in the players\' order');
});

test('sequential Gmail webhooks for the same signed notice credit both co-recipients without double-counting', async (t) => {
  const { store } = await testStore(t, '2026-11-18T12:00:00Z');
  const google = {
    get: async (owner, _scope, raw) => {
      const u = new URL(raw);
      if (u.pathname.endsWith('/profile')) return { historyId: '50' };
      if (u.pathname.endsWith('/messages')) return { messages: [{ threadId: 't-' + owner }] };
      if (u.pathname.includes('/threads/t-')) {
        return {
          id: 't-' + owner,
          messages: [
            {
              id: 'm-' + owner,
              internalDate: String(Date.parse(owner.startsWith('ben') ? '2026-11-13T23:38:07Z' : '2026-11-13T23:38:09Z')),
              snippet: 'Signed',
              payload: {
                headers: [
                  { name: 'From', value: 'safes@ycombinator.com' },
                  { name: 'To', value: owner },
                  { name: 'Subject', value: 'SAFE for Northwind Labs has been fully signed by Jane Example-Smith' },
                  // One email sent to both co-recipients: the same Message-ID in each mailbox.
                  { name: 'Message-ID', value: '<safe-jane@ycombinator.com>' },
                ],
              },
            },
          ],
        };
      }
      throw new Error('Unexpected ' + raw);
    },
    listEvents: async () => ({ items: [] }),
  };

  const handlers = createSourceHandlers({
    store,
    createSource: () => new OutreachSource({ google, players: mailboxes }),
    judge: {
      classifySignal: async () => ({ stage: 'deal', counterparty: 'Jane Example-Smith', reason: 'Signed SAFE.', promptVersion: 'v', model: 'm' }),
    },
    now: () => new Date('2026-11-18T12:00:00Z'),
  });

  // Ben's webhook arrives and completes BEFORE Ada's mailbox is refreshed.
  await handlers.gmail({ player: 'ben' });
  assert.deepEqual(Object.fromEntries((await store.weeklyScores()).map((s) => [s.player, s.score])), { ben: 50 });

  // Ada's webhook arrives seconds later for the same SAFE notice: Ada gets 50 too, Ben stays at 50.
  await handlers.gmail({ player: 'ada' });
  assert.deepEqual(Object.fromEntries((await store.weeklyScores()).map((s) => [s.player, s.score])), { ben: 50, ada: 50 });
  const deals = (await store.query("SELECT entry_key FROM outreach WHERE prospect = 'jane example-smith' AND stage = 'deal'")).rows;
  assert.equal(deals.length, 1);
});
