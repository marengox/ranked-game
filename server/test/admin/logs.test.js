// Admin > Logs (admin/logs.js): every incoming event per player, its outcome and why, and the full record behind one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createOutreachPipeline } from '../../src/engine/outreach-pipeline.js';
import { listLogs, logEntry } from '../../src/admin/logs.js';
import { testStore, outbound, conversation, scriptedJudge } from '../engine/helpers.js';

const AT = '2026-11-18T12:00:00Z';

test('the log shows each player\'s incoming events with what became of them and why', async (t) => {
  const { store, clock, db } = await testStore(t, AT);
  const rejected = { relevant: false, category: 'not_relevant', tier: 'none', points: 0, rationale: 'Not relevant to Northwind. A newsletter.',
    judgeContext: { text: 'Company brief.', memoryTools: ['gbrain_search'], lookups: [{ stage: 'gate', tool: 'gbrain_search', args: { query: 'letters.example' }, ms: 12, chars: 20, result: '- Letters (company): a newsletter' }] },
    gateAnswers: [{ type: 'choice', name: 'category', choice: 'not_relevant', probabilities: [{ value: 'not_relevant', probability: 0.9 }] }, { type: 'predicate', name: 'real', probability: 0.2 }] };
  const judge = scriptedJudge((event) => (event.party === 'news@letters.example' ? rejected : {}));
  const pipeline = createOutreachPipeline({ store, judge, now: () => clock.at });
  await pipeline.offer([
    outbound('t-ada', 'ada', 'pat@acme.example', '2026-11-18T09:00:00Z'),
    outbound('t-ben', 'ben', 'pat@acme.example', '2026-11-18T10:30:00Z'),
    outbound('t-news', 'cleo', 'news@letters.example', '2026-11-18T10:00:00Z'),
  ]);
  // A stored email thread that gives no stage: only the outside person wrote.
  await db.query("INSERT INTO gmail_mailboxes (owner) VALUES ('ada@northwind.example')");
  const quiet = conversation('t-quiet', 'ada', [{ from: 'kim@acme.example', to: ['ada@northwind.example'], at: '2026-11-18T07:00:00Z' }]);
  await db.query("INSERT INTO gmail_evidence (owner, kind, ref, occurred_at, payload) VALUES ('ada@northwind.example', 'conversations', 't-quiet', '2026-11-18T07:00:00Z', $1)",
    [JSON.stringify({ ...quiet, at: '2026-11-18T07:00:00Z' })]);

  const log = await listLogs(db, { days: 3, now: clock.at });
  const of = (id) => log.players.find((p) => p.id === id).entries;
  const brief = (e) => [e.type, e.what, e.outcome];
  const ada = of('ada').filter((e) => e.type !== 'close');
  assert.deepEqual(ada.map(brief), [['candidate', 'Reply', 'scored'], ['candidate', 'Outreach', 'scored'], ['read', 'Email thread', 'ignored']]);
  assert.ok(ada.filter((e) => e.outcome === 'scored').every((e) => e.points > 0 && e.lp > 0), 'scored entries carry their points and LP');
  assert.match(ada[2].why, /never wrote/);
  const ben = of('ben').filter((e) => e.type === 'candidate');
  assert.deepEqual(ben.map((e) => [e.stage, e.outcome, e.points]), [['reply', 'scored', 1], ['outreach', 'scored', 1]], 'his own exchange with the same person');
  assert.deepEqual((await logEntry(db, ben[0].id, { now: clock.at })).ledger.map((r) => [r.player, r.ref]), [['ben', 'pat@acme.example:reply@ben']]);
  const news = of('cleo').find((e) => e.type === 'candidate');
  assert.deepEqual([news.outcome, news.odds.real, news.odds.notRelevant, news.why], ['rejected', 0.2, 0.9, 'Not relevant to Northwind. A newsletter.']);
  assert.ok(of('ben').some((e) => e.type === 'close' && e.breakdown), 'closed days are listed with their breakdown');

  // The full record: the conversation, the verdict with its answers and evidence, the ledger row with the LP it moved.
  const scored = await logEntry(db, ada[1].id, { now: clock.at });
  assert.equal(scored.type, 'candidate');
  assert.equal(scored.conversation.messages.length, 2);
  assert.equal(scored.ledger.length, 1);
  assert.ok(scored.ledger[0].lp.gain > 0);
  assert.equal(scored.verdict.rationale, 'Real.');
  assert.ok(scored.timings.seen_at && scored.timings.awarded_at);
  const no = await logEntry(db, news.id, { now: clock.at });
  assert.deepEqual(no.verdict.gateAnswers, rejected.gateAnswers);
  assert.ok(no.verdict.evidence, 'the evidence the judge read');
  assert.deepEqual(no.verdict.judgeContext.lookups.map((l) => [l.tool, l.args.query]), [['gbrain_search', 'letters.example']]);
  assert.equal(no.verdict.evidence.judgeContext, undefined, 'shown once, not again inside the evidence');
  assert.ok(news.flags.includes('1 memory lookup'));
  const read = await logEntry(db, ada[2].id, { now: clock.at });
  assert.equal(read.conversation.ref, 't-quiet');
  await assert.rejects(logEntry(db, 'nonsense'), /No such log entry/);
  await assert.rejects(listLogs(db, { days: 90 }), /must be 1 to 31/);
});

test('a conversation already offered before the log window is not listed as ignored when a follow-up lands inside the window', async (t) => {
  const { store, clock, db } = await testStore(t, AT);
  const pipeline = createOutreachPipeline({ store, now: () => clock.at });
  // Outreach and reply happened 5 days ago (outside a 3-day window), then a follow-up arrived today.
  const conv = conversation('t-old-scored', 'ada', [
    { from: 'ada@northwind.example', to: ['pat@acme.example'], at: '2026-11-13T09:00:00Z' },
    { from: 'pat@acme.example', to: ['ada@northwind.example'], at: '2026-11-13T10:00:00Z' },
    { from: 'ada@northwind.example', to: ['pat@acme.example'], at: '2026-11-18T08:00:00Z' },
  ]);
  await pipeline.offer([{ ...conv, player: 'ada', owner: 'ada@northwind.example', at: '2026-11-18T08:00:00Z' }]);
  await db.query("INSERT INTO gmail_mailboxes (owner) VALUES ('ada@northwind.example')");
  await db.query("INSERT INTO gmail_evidence (owner, kind, ref, occurred_at, payload) VALUES ('ada@northwind.example', 'conversations', 't-old-scored', '2026-11-18T08:00:00Z', $1)",
    [JSON.stringify({ ...conv, owner: 'ada@northwind.example', at: '2026-11-18T08:00:00Z' })]);

  const log = await listLogs(db, { days: 3, now: clock.at });
  const adaIgnored = log.players.find((p) => p.id === 'ada').entries.filter((e) => e.type === 'read' && e.outcome === 'ignored');
  assert.deepEqual(adaIgnored, [], 'already-offered conversation must not show as "not offered yet"');
});

test('an outreach or reply that did not score says why: already counted, a teammate had it, never sent, or an older rule', async (t) => {
  const { store, clock, db } = await testStore(t, AT);
  const ME = 'ada@northwind.example', h = (hour) => `2026-11-18T${String(hour).padStart(2, '0')}:00:00Z`;
  const NO = { relevant: false, category: 'not_relevant', tier: 'none', points: 0, rationale: 'Only small talk.' };
  const judge = scriptedJudge((event) => (event.ref.startsWith('email:no-') ? NO : {}));
  const pipeline = createOutreachPipeline({ store, judge, now: () => clock.at });
  // Up to 11:00 an outreach counted once for the team; what the judge said until 13:00 was by an older rule.
  await db.query("INSERT INTO scoring_since (rule, since) VALUES ('teammate_credit', $1), ('judge_rule', $2)", [h(11), h(13)]);
  const mail = (ref, player, party, at) => conversation(ref, player, [{ from: `${player}@northwind.example`, to: [party], at }]);
  await pipeline.offer([
    mail('first', 'ada', 'pat@acme.example', h(7)), mail('no-again', 'ada', 'pat@acme.example', h(8)), mail('late', 'ben', 'pat@acme.example', h(9)),
    mail('no-draft', 'ada', 'kim@acme.example', h(9)), mail('no-later', 'ada', 'lee@acme.example', h(9)), mail('no-gone', 'ada', 'zoe@acme.example', h(9)),
  ]);
  // What the mailbox holds now, read without drafts.
  await db.query('INSERT INTO gmail_mailboxes (owner) VALUES ($1)', [ME]);
  await store.setState(`gmail_reader:${ME}`, '2');
  const keep = (c) => db.query("INSERT INTO gmail_evidence (owner, kind, ref, occurred_at, payload) VALUES ($1, 'conversations', $2, $3, $4)", [ME, c.ref, c.messages.at(-1).at, JSON.stringify({ ...c, reader: 2, at: c.messages.at(-1).at })]);
  await keep(conversation('no-draft', 'ada', [{ from: 'kim@acme.example', to: [ME], at: h(6) }, { from: ME, to: ['kim@acme.example'], at: h(7) }]));
  await keep(mail('no-later', 'ada', 'lee@acme.example', h(10)));

  const { players } = await listLogs(db, { days: 3, now: clock.at });
  const of = (id, party) => players.find((p) => p.id === id).entries.filter((e) => e.type === 'candidate' && e.party === party).map((e) => [e.outcomeLabel, e.points, e.flags]);
  const OLD = 'judged before the current rule';
  assert.deepEqual(of('ada', 'pat@acme.example'), [['Already counted', 0, []], ['Scored', 1, []]], 'whatever the judge said about the second copy');
  assert.deepEqual(of('ben', 'pat@acme.example'), [['Counted for a teammate', 0, []]]);
  assert.deepEqual(of('ada', 'kim@acme.example'), [['Never sent', 0, []]]);
  assert.deepEqual(of('ada', 'lee@acme.example'), [['Rejected by the judge', 0, [OLD]]], 'the draft went out an hour later');
  assert.deepEqual(of('ada', 'zoe@acme.example'), [['Rejected by the judge', 0, [OLD, 'no longer in the mailbox: a draft or a deleted mail']]], 'nothing stored can tell which');
  assert.match(players.find((p) => p.id === 'ada').entries.find((e) => e.outcome === 'duplicate').why, /already counted for ada, from another conversation/);
});
