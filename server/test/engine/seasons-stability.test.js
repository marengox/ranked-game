import assert from 'node:assert/strict';
import test from 'node:test';
import pg from 'pg';
import { PGlite } from '@electric-sql/pglite';
import { fromPGlite } from '../../src/core/db.js';
import { migrate } from '../../src/core/migrate.js';
import { loadEngine } from '../../src/engine/config.js';
import { season, seasonOf, weekOf } from '../../src/engine/weeks.js';
import { readBoard } from '../../src/engine/view.js';
import { seasonsState } from '../../src/api/seasons.js';
import { configure, testStore } from './helpers.js';

test('automatic standings keep the same quarters and scores across reloads', async (t) => {
  const { db, store, clock } = await testStore(t, '2023-06-23T18:00:00Z');
  await db.query('DELETE FROM seasons');
  await loadEngine(db, { today: '2023-06-23' });
  await store.award({ player: 'cleo', eventAt: clock.at, points: 30, kind: 'social', ref: 'quarter-score' });
  const before = await readBoard(store, new Date('2023-06-30T18:00:00Z'));
  assert.equal(before.season.number, 1);
  assert.equal(before.seasons[1].start, '2023-07-01');
  for (const today of ['2023-07-01', '2023-08-01']) {
    await loadEngine(db, { today });
    const board = await readBoard(store, new Date(`${today}T18:00:00Z`));
    assert.equal(board.season.number, 2);
    assert.equal(board.season.start, before.seasons[1].start);
    assert.equal(board.seasons[0].winner, 'Cleo');
    assert.equal(board.seasons[0].players[0].weeks.find((w) => w.week === '2023-06-23').score, 30);
  }
});

test('upgrade includes the earliest ledger week, not just the upgrade quarter', async (t) => {
  const { db, store, clock } = await testStore(t, '2026-11-05T18:00:00Z');
  await store.award({ player: 'cleo', eventAt: clock.at, points: 30, kind: 'social', ref: 'legacy-score' });
  await db.query('DELETE FROM seasons');
  await loadEngine(db, { today: '2027-02-01' });
  const board = await readBoard(store, new Date('2027-02-01T18:00:00Z'));
  assert.equal(board.seasons[0].start, '2026-10-01');
  assert.equal(board.seasons[0].winner, 'Cleo');
});

test('legacy excusals pin their season number; contradictory numbers need operator review', async (t) => {
  const { db } = await testStore(t, '2027-07-01');
  await db.query('DELETE FROM seasons');
  await db.query(`INSERT INTO excused_weeks (player, season, week, added_by) VALUES
    ('cleo', 2, '2027-04-09', 'admin'), ('ben', 1, '2027-04-16', 'admin')`);
  await assert.rejects(loadEngine(db, { today: '2027-07-01' }), /excused week season numbers conflict/);
  await db.query("DELETE FROM excused_weeks WHERE player = 'ben'");
  await loadEngine(db, { today: '2027-07-01' });
  assert.equal(season(1).start, '2027-01-01');
  assert.equal(seasonOf('2027-04-09').number, 2);
});

test('configured seasons use date-only values with the production driver parsers', async (t) => {
  const savedTZ = process.env.TZ;
  t.after(() => { if (savedTZ === undefined) delete process.env.TZ; else process.env.TZ = savedTZ; });
  const { DATE, TEXT } = pg.types.builtins;
  const db = fromPGlite(new PGlite({ parsers: { [DATE]: pg.types.getTypeParser(DATE), [TEXT]: pg.types.getTypeParser(TEXT) } }));
  t.after(() => db.close());
  await migrate(db);
  await configure(db, { seasons: [{ name: 'Winter', start: '2027-01-01', end: '2027-03-31' }] });
  for (const zone of ['Asia/Tokyo', 'UTC']) {
    process.env.TZ = zone;
    // Confirm uncast DATE really goes through pg's local-midnight parser in this harness.
    const { rows: [raw] } = await db.query('SELECT starts_on FROM seasons');
    assert.equal(raw.starts_on.toISOString().slice(0, 10), zone === 'UTC' ? '2027-01-01' : '2026-12-31');
    const admin = (await seasonsState(db)).seasons[0];
    assert.deepEqual([admin.start, admin.end], ['2027-01-01', '2027-03-31']);
    assert.deepEqual([season(1).start, season(1).end], [admin.start, admin.end]);
    assert.equal(seasonOf(weekOf('2027-01-01T23:30:00Z')).name, 'Winter');
    assert.equal(season(2).start, '2027-04-01');
  }
});
