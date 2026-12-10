import test from 'node:test';
import assert from 'node:assert/strict';
import { testStore } from './helpers.js';
import { listEvents } from '../../src/admin/events.js';

test('event projections share identities across the ledger, evidence and corrections', async (t) => {
  const week = '2026-11-20';
  const { store, db } = await testStore(t, week);
  await db.exec(`
    INSERT INTO prs (repo, number, player, author_login, title, url, merged_at)
      VALUES ('acme/ui', -2, 'cleo', 'c', 'Toolbar', 'https://test/ui', now());
    INSERT INTO outreach (entry_key, prospect, stage, status, occurred_at, source, ref)
      VALUES ('a@b#123', 'b', 'reply', 'counted', now(), 'email', '456');
    INSERT INTO ledger (player, week, points, kind, ref, event_at)
      SELECT player, '2026-11-20', points, kind, ref, now() FROM (VALUES
        ('cleo', 2, 'pr', 'acme/ui#-2'), ('cleo', 1, 'override', 'acme/ui#-2@admin@id'),
        ('ada', 3, 'outreach', 'a@b#123:reply'), ('ada', -3, 'outreach-reversal', 'a@b#123:reply@correction'),
        ('ben', 1, 'social', 'the-post')) x(player, points, kind, ref);
    INSERT INTO verdicts (kind, ref, tier, gate_version, gate_model, gate_answers, relevant, points, rationale, evidence)
      SELECT kind, ref, tier, 'v1','m','{}',true,1,'test','{}' FROM (VALUES
        ('direct','acme/ui#-2','high'), ('outreach','email:456','low'), ('social','the-post','mid'),
        ('social','acme/ui#-2','none'), ('outreach','email:missing','none')) x(kind,ref,tier);
  `);
  const all = await store.weekItems(week);
  assert.equal(all.length, 5);
  assert.deepEqual(all.map(r => [r.kind, r.tier]), [
    ['outreach','low'], ['pr','high'], ['override','high'], ['social','mid'], ['outreach-reversal','low'],
  ]);
  for (const options of [{ player: 'ada' }, 'ada']) {
    assert.deepEqual(await store.weekItems(week, options), all.filter(r => r.player === 'ada'));
  }
  const count = { week, stage: 'reply', n: 0, points: 0 };
  assert.deepEqual(await store.allStageCounts(), [{ player: 'ada', ...count }]);
  assert.deepEqual(await store.stageCounts('ada'), [count]);
  assert.deepEqual(await store.stageCounts('cleo'), []);
  const first = await listEvents(db, { limit: 2 });
  assert.equal(first.nextOffset, 2);
  assert.deepEqual(first.events.map(r => [r.kind, r.judgeTier]), [['social', 'mid'], ['outreach', 'low']]);
  const last = await listEvents(db, { limit: 2, offset: first.nextOffset });
  assert.equal(last.nextOffset, null);
  assert.deepEqual(last.events.map(r => [r.kind, r.judgeTier, r.points]), [['pr', 'high', 3]]);
  const misses = await listEvents(db, { view: 'unscored' });
  assert.deepEqual(misses.events.map(r => r.ref).sort(), ['acme/ui#-2', 'email:missing']);
});

test('bulk counts retain the player, week and stage, including take-backs in a later week', async (t) => {
  const { store, db } = await testStore(t, '2026-11-20');
  await db.exec(`
    INSERT INTO outreach (entry_key, prospect, stage, status, occurred_at, source)
      VALUES ('a', 'acme', 'meeting', 'counted', now(), 'claim'),
             ('b', 'betaco', 'meeting', 'counted', now(), 'claim');
    INSERT INTO ledger (player, week, points, kind, ref, event_at) VALUES
      ('ada', '2026-11-13', 4, 'outreach', 'a:meeting', now()),
      ('ada', '2026-11-20', -4, 'outreach-reversal', 'a:meeting@ts', now()),
      ('ben', '2026-11-13', 2, 'outreach', 'b:meeting', now());
  `);
  const bulk = await store.allStageCounts();
  assert.equal(bulk.length, 3);
  for (const player of ['ada', 'ben']) {
    const counts = await store.stageCounts(player);
    assert.deepEqual(bulk.filter(r => r.player === player).map(({ player: _, ...r }) => r).sort(byWeek), counts.sort(byWeek));
  }
  assert.ok(bulk.some(r => r.player === 'ada' && r.week === '2026-11-20' && r.n === -1 && r.points === -4));
});
const byWeek = (a, b) => a.week.localeCompare(b.week);

test('prospectHistory links a calendar email party to prior scored LinkedIn outreach/reply by person name with verdict context', async (t) => {
  const { store, db } = await testStore(t, '2026-11-20');
  await db.exec(`
    INSERT INTO outreach (entry_key, prospect, label, stage, status, occurred_at, source, ref, title)
      VALUES ('acoaa-kevin', 'acoaa-kevin', 'Kevin Britton P.E.', 'reply', 'counted', '2026-11-18T10:00:00Z', 'linkedin', 'chat-k', ''),
             ('acoaa-other', 'acoaa-other', 'Kevin', 'outreach', 'counted', '2026-11-18T09:00:00Z', 'linkedin', 'chat-o', '');
    INSERT INTO ledger (player, week, points, kind, ref, event_at)
      VALUES ('ada', '2026-11-20', 4, 'outreach', 'acoaa-kevin:reply', '2026-11-18T10:00:00Z'),
             ('ada', '2026-11-20', 1, 'outreach', 'acoaa-other:outreach', '2026-11-18T09:00:00Z');
    INSERT INTO verdicts (kind, ref, tier, gate_version, gate_model, gate_answers, relevant, category, points, rationale, evidence)
      VALUES ('outreach', 'linkedin:chat-k', 'none', 'v1', 'm', '[]', true, 'customer', 0, 'Emil invited Kevin, a professional engineer, to discuss data center design.', '{}');
  `);
  const history = await store.prospectHistory({
    parties: ['kfbritton@gmail.com'],
    names: { 'kfbritton@gmail.com': ['Kevin Britton'] },
    before: '2026-11-19T12:00:00Z',
    ref: 'calendar:evt-1',
  });
  assert.equal(history['kfbritton@gmail.com']?.length, 1, 'matches full name with credentials, skips single-word "Kevin"');
  assert.deepEqual(
    { stage: history['kfbritton@gmail.com'][0].stage, source: history['kfbritton@gmail.com'][0].source, category: history['kfbritton@gmail.com'][0].category, rationale: history['kfbritton@gmail.com'][0].rationale },
    { stage: 'reply', source: 'linkedin', category: 'customer', rationale: 'Emil invited Kevin, a professional engineer, to discuss data center design.' },
  );
});
