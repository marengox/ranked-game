import test from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from '../helpers.js';
import { configure } from './helpers.js';
import { createSession, SESSION_COOKIE } from '../../src/core/sessions.js';
import { removePlayer } from '../../src/api/players.js';
import { loadEngine } from '../../src/engine/config.js';
import { engineFor } from '../../src/engine/service.js';
import { Store } from '../../src/engine/store.js';
import { readBoard } from '../../src/engine/view.js';

test('removing a season winner preserves finished standings and week detail, not live roster access', async (t) => {
  const app = await startApp();
  t.after(() => { engineFor({ db: app.db }).close(); return app.close(); });
  const users = await configure(app.db, { seasons: [{ name: 'Season 1', start: '2020-10-16', end: '2020-12-31' }] });
  const at = new Date('2020-12-17T18:00:00Z');
  const store = new Store(app.db, { now: () => at });
  await store.award({ player: 'cleo', eventAt: at, points: 30, kind: 'social', ref: 'winner-post' });

  const nextSeason = new Date('2021-01-08T18:00:00Z');
  const finished = (await readBoard(store, nextSeason)).seasons[0];
  assert.equal(finished.live, false);
  assert.equal(finished.winner, 'Cleo');
  assert.equal(finished.players[0].weeks.find((w) => w.week === '2020-12-18').score, 30);

  assert.equal(await removePlayer(app.db, 'cleo'), 'deactivated');
  const { players } = await loadEngine(app.db);
  assert.deepEqual(players.map((p) => p.id), ['ben', 'ada']);
  const board = await readBoard(store, nextSeason);
  assert.deepEqual(board.seasons[0], finished);
  assert.ok(!board.players.some((p) => p.id === 'cleo'));
  assert.ok(!board.seasons[1].players.some((p) => p.id === 'cleo'));

  // A board replayed as of that season still includes the former player's score.
  const replay = await readBoard(store, new Date('2020-12-19T18:00:00Z'));
  assert.equal(replay.players[0].id, 'cleo');
  assert.equal(replay.players[0].last.score, 30);

  const client = app.client();
  client.jar.set(SESSION_COOKIE, await createSession(app.db, users.ben));
  const week = await client.get('/play/api/players/cleo/week?week=2020-12-18');
  assert.equal(week.status, 200);
  assert.equal(week.data.items[0].ref, 'winner-post');
  assert.ok(week.data.items[0].lp > 0);
  client.jar.set(SESSION_COOKIE, await createSession(app.db, users.cleo));
  assert.equal((await client.get('/play/api/board')).status, 403);
});
