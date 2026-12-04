// A player's PTO days through the API (GET/PUT/DELETE /api/me/pto): their own only, the open game day or later, and the
// board shows the day as PTO.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { issueSetupToken } from '../src/core/setup.js';
import { startApp } from './helpers.js';

const DAY = 86_400_000;
const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);
const plus = (day, n) => isoDay(Date.parse(day + 'T00:00:00Z') + n * DAY);

test('a player marks and unmarks PTO for today and later days; the board shows it', async (t) => {
  const app = await startApp({ env: { RANKED_DEV_LOGIN: '1' } });
  t.after(() => app.close());
  const admin = app.client();
  assert.equal((await admin.post('/api/auth/dev', { email: 'ada@northwind.example', name: 'Ada', setup: await issueSetupToken(app.db) })).status, 200);
  const join = async (email, name) => {
    assert.equal((await admin.post('/api/admin/invites', { email, role: 'member' })).status, 200);
    const c = app.client();
    assert.equal((await c.post('/api/auth/dev', { email, name })).status, 200);
    return c;
  };
  const ben = await join('ben@northwind.example', 'Ben');
  const cleo = await join('cleo@northwind.example', 'Cleo');
  const userId = async (email) => (await app.db.query('SELECT id FROM users WHERE email = $1', [email])).rows[0].id;
  await admin.post('/api/admin/seasons', { name: 'Season 1', start: isoDay(Date.now() - 30 * DAY), end: isoDay(Date.now() + 60 * DAY) });
  await admin.post('/api/admin/players', { name: 'Ada', userId: await userId('ada@northwind.example') });
  await admin.post('/api/admin/players', { name: 'Ben', userId: await userId('ben@northwind.example') });

  assert.equal((await app.client().get('/api/me/pto')).status, 401);
  let r = await ben.get('/api/me/pto');
  assert.equal(r.status, 200);
  const today = r.data.today;
  assert.match(today, /^\d{4}-\d{2}-\d{2}$/);
  assert.deepEqual([r.data.player, r.data.days], [{ id: 'ben', name: 'Ben' }, []]);

  r = await ben.put(`/api/me/pto/${today}`, {});
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.days, [{ day: today, source: 'player' }]);
  r = await ben.put(`/api/me/pto/${plus(today, 3)}`, {});
  assert.deepEqual(r.data.days.map((d) => d.day), [today, plus(today, 3)]);
  assert.equal((await ben.put(`/api/me/pto/${plus(today, -1)}`, {})).status, 400, 'a closed day never changes');
  assert.equal((await ben.put('/api/me/pto/tomorrow', {})).status, 400);
  assert.equal((await ben.put(`/api/me/pto/${plus(today, 400)}`, {})).status, 400, 'at most a year ahead');
  // Only Ben's days: Ada sees none of them.
  assert.deepEqual((await admin.get('/api/me/pto')).data.days, []);
  // Cleo is not a player.
  assert.deepEqual((await cleo.get('/api/me/pto')).data, { player: null, today, days: [] });
  assert.equal((await cleo.put(`/api/me/pto/${today}`, {})).status, 403);

  // The game's board shows today as a PTO day for Ben.
  const board = (await ben.get('/play/api/board')).data;
  assert.equal(board.players.find((p) => p.id === 'ben').today.away, true);
  assert.equal('away' in board.players.find((p) => p.id === 'ada').today, false);

  r = await ben.del(`/api/me/pto/${today}`);
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.days, [{ day: plus(today, 3), source: 'player' }]);
  assert.equal((await ben.del(`/api/me/pto/${plus(today, -1)}`)).status, 400);
});
