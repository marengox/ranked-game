// The read API (/api/v1) over HTTP, as marengoclaw's consumers read it: the weekly standings post (ranked-weekly) and
// the MCP ranked_standings tool read /api/v1/standings; the Gateway's ranked-read helper asks /api/v1/prs. The standings
// keep the original app's agent summary (GET /ranked/api/agent/standings) field for field; awayDays and placing are added.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { issueSetupToken } from '../src/core/setup.js';
import { Store } from '../src/engine/store.js';
import { loadEngine } from '../src/engine/config.js';
import { addDays, addWeeks, weekOf } from '../src/engine/weeks.js';
import { startApp } from './helpers.js';

const DAY = 86_400_000;
const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);
const NOW = Date.now();
const ADA = 'ada@northwind.example', BEN = 'ben@northwind.example', CLEO = 'cleo@northwind.example';

async function setup(t, seasonStart, settings = null) {
  const app = await startApp({ env: { RANKED_DEV_LOGIN: '1' } });
  t.after(() => app.close());
  const admin = app.client();
  assert.equal((await admin.post('/api/auth/dev', { email: ADA, name: 'Ada', setup: await issueSetupToken(app.db) })).status, 200);
  if (settings) assert.equal((await admin.patch('/api/admin/settings', { values: settings })).status, 200);
  const userId = async (email) => (await app.db.query('SELECT id FROM users WHERE email = $1', [email])).rows[0].id;
  for (const [email, name] of [[BEN, 'Ben'], [CLEO, 'Cleo']]) {
    assert.equal((await admin.post('/api/admin/invites', { email, role: 'member' })).status, 200);
    assert.equal((await app.client().post('/api/auth/dev', { email, name })).status, 200);
  }
  const season = await admin.post('/api/admin/seasons', { name: 'Season 1', start: seasonStart, end: isoDay(NOW + 60 * DAY) });
  assert.equal(season.status, 200, JSON.stringify(season.data));
  await admin.post('/api/admin/players', { name: 'Ada', lane: 'outreach', userId: await userId(ADA) });
  await admin.post('/api/admin/players', { name: 'Ben', userId: await userId(BEN) });
  await admin.post('/api/admin/players', { name: 'Cleo', userId: await userId(CLEO) });
  const created = await admin.post('/api/admin/tokens', { name: 'marengoclaw agents', scopes: ['standings', 'prs', 'events'] });
  const token = created.data.created.token;
  const read = async (path, headers = { Authorization: `Bearer ${token}` }) => {
    const res = await fetch(new URL(path, app.base), { headers: { Accept: 'application/json', ...headers } });
    return { status: res.status, type: res.headers.get('content-type'), data: await res.json() };
  };
  return { app, admin, read, token, month: season.data.calendar.month };
}

test('GET /api/v1/standings carries every field the weekly post and the MCP tool read, for the last closed week', async (t) => {
  const { app, admin, read, token, month } = await setup(t, isoDay(NOW - 30 * DAY));
  await loadEngine(app.db);
  const lastClosed = addWeeks(weekOf(new Date()), -1);
  // Work done in the middle of the last closed week, recorded then.
  const store = new Store(app.db, { now: () => new Date(`${addDays(lastClosed, -3)}T12:00:00Z`) });
  await store.upsertPr({ repo: 'northwind/app', number: 7, player: 'ben', author: 'ben-nw', title: 'Add billing', url: 'https://github.com/northwind/app/pull/7', mergedAt: store.now(), isRevert: false, reverts: null });
  await store.applyRuling('northwind/app', 7, { size: 'L', summary: 'Billing', reason: 'A real feature', promptVersion: 'p1', model: 'fake', points: 20 });
  await store.submitClaim({ prospect: 'acme.com', stage: 'deal', by: ADA });
  await store.ruleClaim('acme.com', 'deal', { verdict: 'met', reason: 'Signed', promptVersion: 'v', model: 'm' });
  // Legacy day flags must not suppress scored work or change the v1 compatibility fields.
  for (let i = 0; i < 7; i++) await app.db.query("INSERT INTO pto_days (player, day, source) VALUES ('ben', $1, 'player')", [addDays(lastClosed, -i)]);
  // This month's raid: one goal of two beaten.
  await admin.post('/api/admin/goals', { month, title: 'Ship the beta' });
  await admin.post('/api/admin/goals', { month, title: 'Ten demos' });
  assert.equal((await admin.post(`/api/admin/goals/${month}/${encodeURIComponent('Ship the beta')}/hit`, { hit: true })).status, 200);

  const r = await read('/api/v1/standings');
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.match(r.type, /^application\/json/);
  const s = r.data;
  assert.deepEqual(Object.keys(s).sort(), ['bestWeek', 'highlights', 'raid', 'season', 'standings', 'totalWeeks', 'url', 'week', 'weekNumber', 'weeksLeft']);
  // Week and season.
  assert.equal(s.season, 'Season 1');
  assert.equal(s.week, lastClosed);
  assert.ok(s.weekNumber >= 4 && s.weekNumber < s.totalWeeks, `week ${s.weekNumber} of ${s.totalWeeks}`);
  assert.equal(s.weeksLeft, s.totalWeeks - s.weekNumber);
  // Standings: one row per player, in place order.
  assert.deepEqual(s.standings.map((p) => p.place), [1, 2, 3]);
  for (const row of s.standings) {
    assert.deepEqual(Object.keys(row).sort(), ['awayDays', 'excused', 'lp', 'name', 'place', 'placing', 'rank', 'weekChange', 'weekPoints']);
    assert.equal(typeof row.rank, 'string');
    assert.ok(Number.isInteger(row.lp) && Number.isInteger(row.weekChange) && Number.isInteger(row.weekPoints));
    assert.equal(typeof row.placing, 'boolean');
  }
  const by = Object.fromEntries(s.standings.map((p) => [p.name, p]));
  assert.deepEqual([by.Ben.weekPoints, by.Ben.weekChange], [20, 20]);
  assert.ok(by.Ada.weekPoints > 0);
  assert.deepEqual([by.Cleo.weekPoints, by.Cleo.weekChange, by.Cleo.excused, by.Cleo.awayDays], [0, 0, false, 0]);
  assert.deepEqual([by.Ben.excused, by.Ben.awayDays], [false, 0]);
  // Highlights and the raid.
  const best = [...s.standings].sort((a, b) => b.weekPoints - a.weekPoints)[0];
  assert.deepEqual(s.bestWeek, { name: best.name, points: best.weekPoints });
  assert.deepEqual(s.highlights.biggestPr, { player: 'Ben', title: 'Add billing', size: 'L', url: 'https://github.com/northwind/app/pull/7', summary: 'Billing' });
  assert.deepEqual(s.highlights.deals, ['acme.com']);
  assert.deepEqual([s.raid.beaten, s.raid.total, typeof s.raid.reward], [1, 2, 'number']);
  assert.deepEqual(s.raid.goals.map((g) => [g.goal, g.state]).sort(), [['Ship the beta', 'beaten'], ['Ten demos', 'live']].sort());
  assert.equal(s.url, `${app.base}/play/`);

  // The Gateway's PR questions, and the closed week's scored events.
  let q = await read('/api/v1/prs?pr=https://github.com/northwind/app/pull/7');
  assert.deepEqual(q.data.prs.map((p) => [p.ref, p.player, p.status, p.size, p.rationale]), [['northwind/app#7', 'Ben', 'judged', 'L', 'A real feature']]);
  q = await read('/api/v1/prs?search=billing');
  assert.equal(q.data.prs.length, 1);
  q = await read(`/api/v1/prs?player=ben&week=${addDays(lastClosed, -2)}`);
  assert.deepEqual([q.data.week, q.data.prs.length], [lastClosed, 1]);
  q = await read('/api/v1/prs?post=1764000000.000100');
  assert.deepEqual(q.data, { prs: [], post: { found: false, otherItems: 0 } });
  q = await read(`/api/v1/events?week=${lastClosed}`);
  assert.deepEqual(q.data.events.map((e) => [e.player, e.kind, e.ref]).sort(), [['ada', 'outreach', 'acme.com:deal'], ['ben', 'pr', 'northwind/app#7']].sort());

  // Errors: a malformed question is a 400 with its message; the old header is not a credential.
  q = await read('/api/v1/prs?pr=x&search=y');
  assert.equal(q.status, 400);
  assert.deepEqual([q.data.error.code, q.data.error.fields.query], ['invalid', 'Give exactly one of post, pr, search or player']);
  q = await read('/api/v1/standings', { 'X-Ranked-Read-Token': token });
  assert.deepEqual([q.status, q.data.error.code], [401, 'token_required']);
});

test('GET /api/v1/standings before the season\'s first close: no week, so the weekly post stays silent', async (t) => {
  // The week closes two days from now, so that a season starting today has no closed week on whatever day this runs.
  const day = new Date(NOW + 2 * DAY).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' }).toLowerCase();
  const { read } = await setup(t, isoDay(NOW), { 'company.weekClose': { day, time: '17:00' } });
  const r = await read('/api/v1/standings');
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual([r.data.week, r.data.weekNumber, r.data.bestWeek, r.data.highlights], [null, 0, null, { biggestPr: null, deals: [] }]);
  assert.equal(r.data.weeksLeft, r.data.totalWeeks);
  assert.equal(r.data.standings.length, 3);
  for (const row of r.data.standings) assert.deepEqual([row.lp, row.weekChange, row.weekPoints, row.excused, row.awayDays, row.placing], [0, null, null, false, 0, false]);
});
