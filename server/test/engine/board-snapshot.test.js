import test from 'node:test';
import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
import { freshEngineDb } from './helpers.js';
import { createEngine } from '../../src/engine/service.js';
import { playRoutes } from '../../src/api/play.js';
import { readBoard } from '../../src/engine/view.js';
import { createOutbox, publicationBoard } from '../../src/connectors/slack/outbox.js';
import { Store } from '../../src/engine/store.js';
import { useCalendar, dayOf, weekOf, closeInstant } from '../../src/engine/weeks.js';

const at = new Date('2026-11-18T13:00:00Z');
test('concurrent board readers share one projection; committed writes invalidate it', async (t) => {
  const { db } = await freshEngineDb();
  t.after(() => db.close());
  const engine = createEngine({ db, now: () => at });
  await engine.refresh();
  const expected = await readBoard(new Store(db), at);
  const reads = t.mock.method(engine.store, 'ledgerRows');
  const [a, b] = await Promise.all([engine.boardSnapshot(), engine.boardSnapshot()]);
  assert.equal(a, b);
  assert.deepEqual(a.board, expected);
  assert.equal(reads.mock.callCount(), 1);

  const route = playRoutes.find((r) => r.path === '/play/api/board');
  for (const [encoding, compressed] of [['br, gzip', true], ['gzip;q=0', false]]) {
    let headers, body;
    const res = { writeHead(status, h) { assert.equal(status, 200); headers = h; }, end(bytes) { body = bytes; } };
    await route.handler({ engine, req: { headers: { 'accept-encoding': encoding } }, res, user: {}, me: { id: 'cleo' }, url: new URL('https://example.org/play/api/board') });
    assert.equal(headers.Vary, 'Accept-Encoding');
    assert.equal(headers['Content-Encoding'], compressed ? 'gzip' : undefined);
    assert.equal(body, compressed ? a.gzip : a.json);
    assert.deepEqual(JSON.parse(compressed ? gunzipSync(body) : body), JSON.parse(JSON.stringify(expected)));
  }
  assert.equal(reads.mock.callCount(), 1);
  await db.query("UPDATE players SET name='New name' WHERE id='cleo'");
  await engine.refresh();
  const next = await engine.boardSnapshot();
  assert.equal(next.board.players.find((p) => p.id === 'cleo').name, 'New name');
  assert.notEqual(next, a);
  assert.equal(reads.mock.callCount(), 2);
});

test('first Slack seed retries a racing board change outside the processing head lock', async (t) => {
  const { db } = await freshEngineDb();
  t.after(() => db.close());
  const engine = createEngine({ db, now: () => at });
  await engine.refresh();
  const store = engine.store;
  let snapshots = 0;
  const outbox = createOutbox({ store, now: () => at, board: async () => {
    const board = await publicationBoard(store, at);
    if (++snapshots === 1) {
      // This write takes the same processing head lock that seeding needs.
      await store.upsertPr({ repo: 'org/app', number: 1, player: 'cleo', author: 'c', title: 'Racing score', url: 'u', isRevert: false, reverts: null, mergedAt: at });
      await store.applyRuling('org/app', 1, { size: 'L', summary: 's', reason: 'r', promptVersion: 'v', model: 'm' });
    }
    return board;
  } });
  await outbox.seed();
  assert.equal(snapshots, 2);
  const { rows } = await db.query("SELECT seeded FROM slack_posts WHERE key='event:cleo:org/app#1'");
  assert.deepEqual(rows, [{ seeded: true }]);
});

test('cached closes resolve gaps and folds, including half-hour DST transitions', (t) => {
  const formats = t.mock.method(Intl.DateTimeFormat.prototype, 'formatToParts');
  for (const [zone, time, date, expected] of [
    ['America/New_York', '02:30', '2026-03-08', '2026-03-08T07:30:00Z'], // gap: 03:30 EDT
    ['America/New_York', '01:30', '2026-11-01', '2026-11-01T05:30:00Z'], // fold: first 01:30
    ['Australia/Lord_Howe', '02:15', '2026-10-04', '2026-10-03T15:45:00Z'],
  ]) {
    useCalendar({ timezone: zone, weekClose: { day: 'sunday', time } });
    const close = Date.parse(expected);
    assert.equal(+closeInstant(date), close);
    assert.equal(dayOf(close), date);
    assert.equal(weekOf(close), date);
    assert.notEqual(dayOf(close + 1), date);
    assert.notEqual(weekOf(close + 1), date);
    const warmed = formats.mock.callCount();
    for (let i = 0; i < 100; i++) { dayOf(close); weekOf(close + 1); closeInstant(date); }
    assert.equal(formats.mock.callCount(), warmed);
  }
});
