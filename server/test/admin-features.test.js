// Admin features over HTTP: players, seasons and goals, rules and the rule book, events with overrides, re-scores and
// disputes, API tokens and the read API, and the System page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { issueSetupToken } from '../src/core/setup.js';
import { Store } from '../src/engine/store.js';
import { loadEngine } from '../src/engine/config.js';
import { rescoreEvent, eventId } from '../src/admin/events.js';
import { slug } from '../src/api/players.js';
import { renderRuleBook, clockTime } from '../src/admin/rulebook.js';
import { startApp } from './helpers.js';
import { defaultAppearance } from '../src/game/shared/appearance.js';

const DAY = 86_400_000;
const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);
const NOW = Date.now();

async function setup(t) {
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
  return { app, admin, join };
}
const userId = async (app, email) => (await app.db.query('SELECT id FROM users WHERE email = $1', [email])).rows[0].id;
const audits = async (app, action) => (await app.db.query('SELECT target, details FROM audit_log WHERE action = $1 ORDER BY id', [action])).rows;

test('players: add, link, edit, reorder, and remove (deactivate once they scored)', async (t) => {
  const { app, admin, join } = await setup(t);
  const ben = await join('ben@northwind.example', 'Ben');
  assert.equal(slug('Ada Lovelace'), 'ada-lovelace');
  assert.equal(slug('  Élodie 2 '), 'elodie-2');
  assert.equal((await ben.get('/api/admin/players')).status, 403);

  let r = await admin.post('/api/admin/players', { name: 'Ada', lane: 'outreach', userId: await userId(app, 'ada@northwind.example') });
  assert.equal(r.status, 200);
  assert.equal(r.data.id, 'ada');
  r = await admin.post('/api/admin/players', { name: 'Ben', userId: await userId(app, 'ben@northwind.example'), activeFrom: '2026-01-05' });
  assert.equal(r.data.id, 'ben');
  r = await admin.post('/api/admin/players', { name: 'Ben' });
  assert.equal(r.data.id, 'ben-2', 'a taken id gets a suffix');
  // Validation.
  assert.equal((await admin.post('/api/admin/players', { name: '' })).data.error.fields.name, 'must be 1 to 60 characters');
  assert.match((await admin.post('/api/admin/players', { name: 'Cleo', userId: await userId(app, 'ben@northwind.example') })).data.error.fields.userId, /already plays as ben/);
  assert.match((await admin.post('/api/admin/players', { name: 'Cleo', id: '9x' })).data.error.fields.id, /start with a letter/);
  assert.match((await admin.post('/api/admin/players', { name: 'Cleo', activeFrom: '2026-02-30' })).data.error.fields.activeFrom, /date/);
  assert.match((await admin.patch('/api/admin/players/ben', { activeUntil: '2025-01-01' })).data.error.fields.activeUntil, /before the start/);
  assert.equal((await admin.patch('/api/admin/players/nobody', { name: 'X' })).status, 404);

  r = await admin.patch('/api/admin/players/ben-2', { name: 'Cleo', lane: 'Design' });
  assert.equal(r.status, 200);
  const cleo = r.data.players.find((p) => p.id === 'ben-2');
  assert.deepEqual([cleo.name, cleo.lane], ['Cleo', 'design']);
  assert.deepEqual(r.data.players.map((p) => p.id), ['ada', 'ben', 'ben-2']);
  assert.equal(r.data.members.find((m) => m.email === 'ben@northwind.example').player, 'ben');
  r = await app.client().get('/api/admin/players');
  assert.equal(r.status, 401);
  r = await admin.put('/api/admin/players/order', { ids: ['ben-2', 'ada', 'ben'] });
  assert.deepEqual(r.data.players.map((p) => p.id), ['ben-2', 'ada', 'ben']);
  assert.equal((await admin.put('/api/admin/players/order', { ids: ['ada'] })).status, 400);

  // The engine plays exactly the active players, in this order.
  let loaded = await loadEngine(app.db);
  assert.deepEqual(loaded.players.map((p) => p.id), ['ben-2', 'ada', 'ben']);

  // Ben scores, so removing him only deactivates him; Cleo never scored and is deleted.
  await new Store(app.db).award({ player: 'ben', eventAt: new Date(), points: 3, kind: 'social', ref: 'x:1' });
  r = await admin.del('/api/admin/players/ben');
  assert.equal(r.data.result, 'deactivated');
  assert.equal(r.data.players.find((p) => p.id === 'ben').active, false);
  r = await admin.del('/api/admin/players/ben-2');
  assert.equal(r.data.result, 'deleted');
  loaded = await loadEngine(app.db);
  assert.deepEqual(loaded.players.map((p) => p.id), ['ada']);
  assert.deepEqual((await audits(app, 'player.create')).map((a) => a.target), ['ada', 'ben', 'ben-2']);
  assert.equal((await audits(app, 'player.deactivate'))[0].target, 'ben');

  // An inactive player can be deleted entirely, history and all; an active one cannot.
  assert.equal((await admin.del('/api/admin/players/ada?purge=1')).status, 409);
  await app.db.query("INSERT INTO pto_days (player, day, source) VALUES ('ben', '2026-01-05', 'player')").catch(() => {});
  // with game data: an event in the append-only log and an append-only grant
  await app.db.query(`INSERT INTO game_events (version, key, actor, player, type, week, payload, at) VALUES (900001, 'grant:ben:test', 'system', 'ben', 'grant', '2026-01-09', '{}', now())`);
  await app.db.query(`INSERT INTO game_grants (player, item, week, reason, event_version, granted_at) VALUES ('ben', 'test-item', '2026-01-09', 'test', 900001, now())`);
  r = await admin.del('/api/admin/players/ben?purge=1');
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.result, 'purged');
  assert.deepEqual(r.data.players.map((p) => p.id), ['ada']);
  assert.equal(Number((await app.db.query("SELECT count(*) AS n FROM ledger WHERE player = 'ben'")).rows[0].n), 0);
  assert.equal(Number((await app.db.query("SELECT count(*) AS n FROM pto_days WHERE player = 'ben'")).rows[0].n), 0);
  assert.equal((await audits(app, 'player.purge'))[0].target, 'ben');
  assert.equal(Number((await app.db.query("SELECT count(*) AS n FROM game_grants WHERE player = 'ben'")).rows[0].n), 0);
  assert.equal(Number((await app.db.query("SELECT count(*) AS n FROM game_events WHERE player = 'ben'")).rows[0].n), 0);
  // outside a purge the log stays append-only
  await app.db.query(`INSERT INTO game_events (version, key, actor, player, type, week, payload, at) VALUES (900002, 'grant:ada:test', 'system', 'ada', 'grant', '2026-01-09', '{}', now())`);
  await assert.rejects(app.db.query('DELETE FROM game_events WHERE version = 900002'), /append-only/);
});

test('seasons and goals follow the calendar; a goal marked hit pays the raid once', async (t) => {
  const { app, admin } = await setup(t);
  await admin.post('/api/admin/players', { name: 'Ada', userId: await userId(app, 'ada@northwind.example') });
  const start = isoDay(NOW - 30 * DAY), end = isoDay(NOW + 60 * DAY);
  let r = await admin.post('/api/admin/seasons', { name: 'Autumn', start, end, theme: 'haunted' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const autumn = r.data.seasons[0];
  assert.deepEqual([autumn.number, autumn.state, autumn.theme], [1, 'current', 'haunted']);
  assert.ok(autumn.weeks >= 12);
  assert.equal(r.data.calendar.currentSeason.name, 'Autumn');

  // Overlaps, missing weekly closes, unknown themes and bad dates are refused.
  assert.match((await admin.post('/api/admin/seasons', { name: 'Clash', start: end, end: isoDay(NOW + 120 * DAY) })).data.error.fields.start, /overlaps Autumn/);
  const after = isoDay(NOW + 61 * DAY);
  // A two-day season after Autumn holds a close only if one of its days is the close day (Friday by default).
  const days = [0, 1, 2, 3, 4, 5, 6].map((i) => isoDay(NOW + (61 + i) * DAY));
  const notFriday = days.filter((d) => new Date(`${d}T00:00:00Z`).getUTCDay() !== 5);
  const shortStart = notFriday.find((d, i) => notFriday[i + 1] && Date.parse(notFriday[i + 1]) - Date.parse(d) === DAY);
  const shortEnd = isoDay(Date.parse(shortStart) + DAY);
  assert.match((await admin.post('/api/admin/seasons', { name: 'Short', start: shortStart, end: shortEnd })).data.error.fields.end, /weekly close/);
  assert.match((await admin.post('/api/admin/seasons', { name: 'Odd', start: after, end: isoDay(NOW + 150 * DAY), theme: 'beach' })).data.error.fields.theme, /haunted/);
  assert.match((await admin.post('/api/admin/seasons', { name: 'Odd', start: '2027-13-01', end: '2028-01-01' })).data.error.fields.start, /date/);
  r = await admin.post('/api/admin/seasons', { name: 'Winter', start: after, end: isoDay(NOW + 150 * DAY), theme: 'glacier' });
  assert.equal(r.status, 200);
  const winter = r.data.seasons[1];
  assert.equal(winter.state, 'upcoming');

  // A started season keeps its start and cannot be deleted; an upcoming one can change or go.
  assert.match((await admin.patch(`/api/admin/seasons/${autumn.id}`, { start: isoDay(NOW - 20 * DAY) })).data.error.fields.start, /keeps its start/);
  assert.match((await admin.del(`/api/admin/seasons/${autumn.id}`)).data.error.fields.season, /cannot be deleted/);
  assert.equal((await admin.patch(`/api/admin/seasons/${autumn.id}`, { name: 'Autumn league' })).status, 200);
  assert.equal((await admin.patch(`/api/admin/seasons/${winter.id}`, { theme: null })).data.seasons[1].theme, null);
  r = await admin.del(`/api/admin/seasons/${winter.id}`);
  assert.deepEqual(r.data.seasons.map((s) => s.name), ['Autumn league']);

  // Goals: a month inside a season; a metric needs a target.
  const month = r.data.calendar.month;
  assert.match((await admin.post('/api/admin/goals', { month: '2019-01', title: 'Old' })).data.error.fields.month, /not in any season/);
  assert.match((await admin.post('/api/admin/goals', { month, title: 'Revenue', metric: 'revenue' })).data.error.fields.target, /needs a target/);
  assert.match((await admin.post('/api/admin/goals', { month, title: 'X', target: 3 })).data.error.fields.metric, /metric/);
  r = await admin.post('/api/admin/goals', { month, title: 'Revenue 50k', metric: 'revenue', target: 50000 });
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.goals.map((g) => [g.title, g.direction, g.target]), [['Revenue 50k', 'at_least', 50000]]);
  assert.equal((await admin.post('/api/admin/goals', { month, title: 'Revenue 50k' })).status, 400);
  r = await admin.post('/api/admin/goals', { month, title: 'Ship the beta' });
  const path = (title) => `/api/admin/goals/${month}/${encodeURIComponent(title)}`;
  r = await admin.patch(path('Revenue 50k'), { value: 12000 });
  assert.equal(r.data.goals.find((g) => g.title === 'Revenue 50k').value, 12000);
  r = await admin.patch(path('Ship the beta'), { title: 'Ship the beta / v1' });
  assert.ok(r.data.goals.some((g) => g.title === 'Ship the beta / v1'));

  // Marked hit: it pays in the open week, once, and the board shows it beaten.
  r = await admin.post(`${path('Ship the beta / v1')}/hit`, { hit: true });
  assert.equal(r.status, 200);
  const hit = r.data.goals.find((g) => g.title === 'Ship the beta / v1');
  assert.equal(hit.status, 'hit');
  assert.equal(hit.hitWeek, r.data.calendar.openWeek);
  assert.equal((await admin.post(`${path('Ship the beta / v1')}/hit`, { hit: true })).status, 409);
  assert.deepEqual(await new Store(app.db).hitWeeks(), [r.data.calendar.openWeek]);
  const board = await admin.get('/play/api/board');
  assert.equal(board.status, 200);
  const raid = board.data.bosses.find((b) => b.month === `${month}-01`);
  assert.equal(raid.goals.find((g) => g.goal === 'Ship the beta / v1').state, 'beaten');
  // Unmarked while its week is open; removing a goal that paid keeps it (not present).
  r = await admin.post(`${path('Ship the beta / v1')}/hit`, { hit: false });
  assert.equal(r.data.goals.find((g) => g.title === 'Ship the beta / v1').hitWeek, null);
  await admin.post(`${path('Ship the beta / v1')}/hit`, { hit: true });
  r = await admin.del(path('Ship the beta / v1'));
  assert.equal(r.data.goals.find((g) => g.title === 'Ship the beta / v1').present, false);
  r = await admin.del(path('Revenue 50k'));
  assert.ok(!r.data.goals.some((g) => g.title === 'Revenue 50k'));
  assert.ok((await audits(app, 'goal.hit')).length === 2);
  assert.ok((await audits(app, 'season.create')).length === 2);
});

test('rules: edit tiers and ladder, validation, reset, and the rule book in the game', async (t) => {
  const { app, admin, join } = await setup(t);
  const ben = await join('ben@northwind.example', 'Ben');
  let r = await admin.get('/api/admin/rules');
  assert.equal(r.status, 200);
  assert.equal(r.data.scoring.raid, 100);
  assert.equal(r.data.tiers.length, 6);
  assert.equal((await ben.get('/api/admin/rules')).status, 403);

  // The default book is the game's book with the default numbers.
  let book = await ben.get('/play/api/rules');
  assert.equal(book.status, 200);
  assert.match(book.headers.get('content-type'), /^text\/markdown/);
  assert.match(book.data, /^# Welcome to Ranked \{#start "Start"\}/);
  assert.match(book.data, /pays \*\*\+100 LP\*\*/);
  assert.match(book.data, /\| Major \| 8 \| A large shipped change \(L\): a big piece of work\. \|/);
  assert.equal((await app.client().get('/play/api/rules')).status, 401);

  const tiers = r.data.tiers.map((x) => (x.id === 'major' ? { ...x, label: 'Legendary', points: 40, description: 'A new product line.' } : x));
  // The points table for pipeline stages is part of the scoring rules: the admin sees the defaults and edits them.
  assert.deepEqual(r.data.scoring.outreach, { outreach: 1, reply: 4, meeting: 8, qualified: 10, deal: 50 });
  const scoring = { ...r.data.scoring, raid: 150, demotionBuffer: 50, outreach: { ...r.data.scoring.outreach, reply: 5 } };
  // Invalid values are refused with the validator's reason.
  assert.match((await admin.put('/api/admin/rules', { tiers: tiers.filter((x) => x.id !== 'none') })).data.error.fields['rules.tiers'], /'none'/);
  assert.match((await admin.put('/api/admin/rules', { scoring: { ...scoring, raid: -1 } })).data.error.fields['rules.scoring'], /raid/);
  assert.match((await admin.put('/api/admin/rules', { other: 1 })).data.error.fields.other, /not part/);
  // The preview renders a draft without saving it.
  r = await admin.post('/api/admin/rules/preview', { tiers });
  assert.match(r.data.markdown, /\| Legendary \| 40 \| A new product line\. \|/);
  assert.match((await ben.get('/play/api/rules')).data, /\| Major \| 8 \|/);

  r = await admin.put('/api/admin/rules', { tiers, scoring });
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.changed.sort(), ['rules.scoring', 'rules.tiers']);
  assert.deepEqual(r.data.versions, { scoring: 1, tiers: 1 });
  assert.equal(r.data.history.length, 2);
  await admin.patch('/api/admin/settings', { values: { 'company.weekClose': { day: 'thursday', time: '16:30' } } });
  book = await ben.get('/play/api/rules');
  assert.match(book.data, /pays \*\*\+150 LP\*\*/);
  assert.match(book.data, /more than 50 LP below its floor/);
  assert.match(book.data, /\*\*Every Thursday at 4:30 pm\*\*/);
  assert.match(book.data, /\| Legendary \| 40 \|/);
  // The engine scores with the new tiers.
  await loadEngine(app.db);
  const { IMPACT_TIERS, RULES } = await import('../src/engine/rules.js');
  assert.equal(IMPACT_TIERS.find((x) => x.id === 'major').points, 40);
  assert.equal(RULES.raid, 150);
  assert.equal(RULES.outreach.reply, 5);

  // Reset tiers only, then everything.
  r = await admin.del('/api/admin/rules?part=tiers');
  assert.deepEqual(r.data.changed, ['rules.tiers']);
  assert.equal(r.data.tiers.find((x) => x.id === 'major').points, 8);
  assert.equal(r.data.scoring.raid, 150);
  r = await admin.del('/api/admin/rules');
  assert.equal(r.data.scoring.raid, 100);
  assert.equal((await admin.del('/api/admin/rules?part=nope')).status, 400);
  assert.ok((await audits(app, 'settings.update')).some((a) => a.details.keys.includes('rules.tiers')));
  assert.ok((await audits(app, 'settings.update')).some((a) => a.details.keys.includes('rules.scoring')), 'a points table edit is audited');

  // Rules saved under retired models (duels/MMR/placement) drop those keys on load, so they can be saved again.
  await app.db.query(`UPDATE settings SET value = value || '{"mmrWeight": 1, "scale": 180, "par": 60, "duelK": 0.5, "placement": 14}'::jsonb WHERE key = 'rules.scoring'`);
  r = await admin.get('/api/admin/rules');
  for (const gone of ['mmrWeight', 'scale', 'par', 'duelK', 'placement']) assert.ok(!(gone in r.data.scoring), gone);
  assert.equal((await admin.put('/api/admin/rules', { scoring: { ...r.data.scoring, raid: 130 } })).status, 200);
  assert.match((await admin.put('/api/admin/rules', { scoring: { ...r.data.scoring, demotionBuffer: -1 } })).data.error.fields['rules.scoring'], /demotionBuffer/);
  assert.match((await admin.put('/api/admin/rules', { scoring: { ...r.data.scoring, bands: [400, 300] } })).data.error.fields['rules.scoring'], /bands/);
});

test('rule book renderer: every placeholder filled, renamed ranks, seasons and clock times', () => {
  assert.deepEqual(['00:00', '09:30', '12:00', '16:00', '23:05'].map(clockTime), ['12 am', '9:30 am', '12 pm', '4 pm', '11:05 pm']);
  const md = renderRuleBook({
    product: 'Northwind Ranked', weekClose: { day: 'monday', time: '09:00' },
    scoring: { ranks: ['Rookie', 'Pro', 'Ace'], bands: [50, 100], social: { dailyCap: 1, post: 2, substantial: 6 } },
    seasons: [{ name: 'Season 1', start: '2027-01-01', end: '2027-03-31', theme: 'glacier' }],
  });
  assert.doesNotMatch(md, /\{\{/);
  assert.match(md, /^# Welcome to Northwind Ranked/);
  assert.match(md, /Three ranks, set by your LP/);
  assert.match(md, /\| !\[rank:iron\] Pro \| 50 \|/);
  assert.match(md, /\| !\[rank:bronze\] Ace \| 100, and first place \|/);
  assert.match(md, /At most \*\*one post per game day\*\*/);
  assert.match(md, /\| Season 1 \| 1 Jan 2027 to 31 Mar 2027 \| Frozen peak \|/);
  assert.match(md, /\*\*Every Monday at 9 am\*\*/);
  assert.match(md, /Game day: 9 am to 9 am/);
  assert.match(md, /^\| Meeting \| \d+ \|/m);
  // The chapters the game links to are all there.
  for (const id of ['start', 'points', 'lp', 'ranks', 'raids', 'loot', 'seasons', 'home', 'auto']) assert.match(md, new RegExp(`\\{#${id} `));
});

// A social post judged relevant (verdict + ledger), and one the gate rejected (verdict only).
async function seedEvents(app) {
  const store = new Store(app.db);
  await loadEngine(app.db);
  const now = new Date();
  const evidence = (ref, player) => ({ kind: 'social', ref, source: 'x', player, title: `Post ${ref}`, url: `https://x.example/${ref}`, at: now.toISOString() });
  const verdict = (ref, tier, points, relevant = true) => ({ kind: 'social', ref, gateModel: 'fake/gate', gateVersion: 'g1', relevant, category: null, gateAnswers: { real: 0.9 }, scoreModel: 'fake/score', scoreVersion: 's1', tier, points, rationale: `Judged ${tier}` });
  await store.saveVerdict(verdict('x:100', 'small', 3), evidence('x:100', 'ben'));
  await store.award({ player: 'ben', eventAt: now, points: 3, kind: 'social', ref: 'x:100', note: JSON.stringify({ title: 'Launch thread', url: 'https://x.example/100' }) });
  await store.saveVerdict(verdict('x:200', 'none', 0, false), evidence('x:200', 'ben'));
  await store.award({ player: 'ada', eventAt: now, points: 3, kind: 'social', ref: 'x:300', note: JSON.stringify({ title: 'Ada post' }) });
  return store;
}

test('late meeting: a player can dispute the LP penalty and an admin can waive it without a tier', async (t) => {
  const { app, admin, join } = await setup(t);
  const ben = await join('ben@northwind.example', 'Ben');
  await admin.post('/api/admin/players', { name: 'Ben', userId: await userId(app, 'ben@northwind.example') });
  await loadEngine(app.db);
  const store = new Store(app.db);
  await store.award({ player: 'ben', eventAt: new Date(), kind: 'attendance', ref: 'standup', points: -25,
    note: JSON.stringify({ title: 'Standup', outcome: 'late', reason: 'Joined late' }) });
  const event = async () => (await ben.get('/api/me/events')).data.events[0];
  const path = `/api/me/events/${(await event()).id}/dispute`;
  const dispute = () => ben.post(path, { note: 'Joined from the conference room' });
  assert.equal((await dispute()).status, 200);
  const resolve = async (body) => {
    const [d] = (await admin.get('/api/admin/disputes')).data.disputes;
    return admin.post(`/api/admin/disputes/${d.id}/resolve`, body);
  };
  assert.equal((await resolve({ action: 'reject', reply: 'Please provide evidence' })).status, 200);
  assert.equal((await event()).points, -25);
  assert.equal((await dispute()).status, 200);
  const result = await resolve({ action: 'accept' });
  assert.equal(result.status, 200, JSON.stringify(result.data));
  assert.equal((await event()).dispute.status, 'accepted');
  assert.equal((await event()).points, 0);
  assert.equal((await event()).rationale, 'Joined late');
  assert.deepEqual((await store.ledgerRows()).map((r) => [r.kind, r.points]), [['attendance', -25], ['attendance-refund', 0]]);
  assert.equal((await dispute()).status, 409);
});


test('events: list and filter, override a tier (audited, through the ledger), re-score, disputes', async (t) => {
  const { app, admin, join } = await setup(t);
  const ben = await join('ben@northwind.example', 'Ben');
  const cleo = await join('cleo@northwind.example', 'Cleo');
  await admin.post('/api/admin/seasons', { name: 'Season 1', start: isoDay(NOW - 30 * DAY), end: isoDay(NOW + 60 * DAY) });
  await admin.post('/api/admin/players', { name: 'Ada', userId: await userId(app, 'ada@northwind.example') });
  await admin.post('/api/admin/players', { name: 'Ben', userId: await userId(app, 'ben@northwind.example') });
  const store = await seedEvents(app);

  let r = await admin.get('/api/admin/events');
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.events.map((e) => [e.player, e.ref, e.points, e.tier]).sort(), [['ada', 'x:300', 3, null], ['ben', 'x:100', 3, 'small']]);
  const post = r.data.events.find((e) => e.ref === 'x:100');
  assert.deepEqual([post.title, post.rationale, post.judgedBy, post.rescorable], ['Launch thread', 'Judged small', 'fake/score', true]);
  assert.deepEqual(r.data.kinds, ['social']);
  assert.equal((await admin.get('/api/admin/events?player=ada')).data.events.length, 1);
  assert.equal((await admin.get(`/api/admin/events?week=${post.week}`)).data.events.length, 2);
  assert.equal((await admin.get('/api/admin/events?week=2020-01-03')).data.events.length, 0);
  assert.equal((await admin.get('/api/admin/events?kind=pr')).data.events.length, 0);
  assert.equal((await admin.get('/api/admin/events?week=junk')).status, 400);
  r = await admin.get('/api/admin/events?view=unscored');
  assert.deepEqual(r.data.events.map((e) => [e.ref, e.relevant, e.tier, e.player]), [['x:200', false, 'none', 'ben']]);
  assert.equal((await ben.get('/api/admin/events')).status, 403);

  // Detail: the verdict with the gate's answers and the evidence.
  r = await admin.get(`/api/admin/events/${post.id}`);
  assert.deepEqual([r.data.verdict.gateAnswers, r.data.verdict.evidence.title, r.data.ledger.length], [{ real: 0.9 }, 'Post x:100', 1]);
  assert.equal((await admin.get('/api/admin/events/bm9wZQ')).status, 404);

  // Override: small (3 seeded) -> significant (4) adds +1 to the ledger as a correction, and the verdict takes the tier.
  assert.equal((await admin.post(`/api/admin/events/${post.id}/override`, { tier: 'significant' })).status, 400, 'a reason is required');
  assert.equal((await admin.post(`/api/admin/events/${post.id}/override`, { tier: 'huge', reason: 'x' })).status, 400);
  r = await admin.post(`/api/admin/events/${post.id}/override`, { tier: 'significant', reason: 'It launched the product' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual([r.data.delta, r.data.event.points, r.data.event.tier, r.data.event.overridden], [1, 4, 'significant', true]);
  assert.deepEqual(r.data.ledger.map((l) => [l.kind, l.points]), [['social', 3], ['override', 1]]);
  assert.match(r.data.ledger[1].ref, /^social:x:100@admin@/);
  assert.equal((await store.getVerdict('social', 'x:100')).tier, 'significant');
  assert.equal((await admin.post(`/api/admin/events/${post.id}/override`, { tier: 'significant', reason: 'again' })).status, 409);
  assert.equal((await audits(app, 'event.override'))[0].details.reason, 'It launched the product');
  assert.equal((await app.db.query('SELECT to_value FROM judge_feedback')).rows[0].to_value, 'significant');
  // The board counts it: Ben's points this week are 4.
  const board = (await ben.get('/play/api/board')).data;
  assert.ok(board.players.find((p) => p.id === 'ben').rating > board.players.find((p) => p.id === 'ada').rating);

  // Re-score without an AI key is refused; with a judge it applies the judge's new tier.
  r = await admin.post(`/api/admin/events/${post.id}/rescore`, {});
  assert.deepEqual([r.status, r.data.error.code], [409, 'not_configured']);
  const fresh = { kind: 'social', ref: 'x:100', gateModel: 'fake/gate', gateVersion: 'g2', relevant: true, gateAnswers: { real: 0.8 }, scoreModel: 'fake/score', scoreVersion: 's2', tier: 'minimal', points: 2, rationale: 'A launch post.' };
  const seen = [];
  const result = await rescoreEvent(app.db, post.id, { evaluate: async (e) => { seen.push(e); return fresh; }, actor: { id: 1, email: 'ada@northwind.example' } });
  assert.deepEqual([result.from, result.to, result.delta], ['significant', 'minimal', -2]);
  assert.equal(seen[0].title, 'Post x:100', 'the judge reads the stored evidence');
  const v = await store.getVerdict('social', 'x:100');
  assert.deepEqual([v.tier, v.points, v.rationale, v.gateVersion], ['minimal', 2, 'A launch post.', 'g2']);
  r = await admin.get(`/api/admin/events/${post.id}`);
  assert.equal(r.data.event.points, 2);
  assert.deepEqual(r.data.overrides.map((o) => [o.source, o.to_tier]), [['override', 'significant'], ['rescore', 'minimal']]);

  // Disputes: Ben sees his events (not Ada's) and disputes one; Cleo (not a player) has none.
  r = await ben.get('/api/me/events');
  assert.deepEqual([r.data.player.id, r.data.events.map((e) => e.title)], ['ben', ['Launch thread']]);
  assert.equal(r.data.events[0].rationale, 'A launch post.');
  assert.ok(!('verdict' in r.data.events[0]));
  assert.deepEqual((await cleo.get('/api/me/events')).data, { player: null, events: [], nextOffset: null });
  const adaEvent = eventId('l', 'social', 'x:300');
  assert.equal((await ben.post(`/api/me/events/${adaEvent}/dispute`, { note: 'mine' })).status, 403);
  assert.equal((await ben.post(`/api/me/events/${post.id}/dispute`, { note: ' ' })).status, 400);
  assert.equal((await ben.post(`/api/me/events/${post.id}/dispute`, { note: 'This was our biggest launch, it signed two customers.' })).status, 200);
  assert.equal((await ben.post(`/api/me/events/${post.id}/dispute`, { note: 'again' })).status, 409);
  r = await admin.get('/api/admin/disputes');
  assert.equal(r.data.disputes.length, 1);
  const dispute = r.data.disputes[0];
  assert.deepEqual([dispute.player, dispute.fromTier, dispute.eventId], ['ben', 'minimal', post.id]);
  // Accept with a new tier: the event gets it as an audited dispute override.
  assert.equal((await admin.post(`/api/admin/disputes/${dispute.id}/resolve`, { action: 'accept', tier: 'nope' })).status, 400);
  r = await admin.post(`/api/admin/disputes/${dispute.id}/resolve`, { action: 'accept', tier: 'major', reply: 'Agreed, it qualified two leads.' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual(r.data.disputes, []);
  r = await ben.get('/api/me/events');
  assert.deepEqual([r.data.events[0].tier, r.data.events[0].points, r.data.events[0].dispute.status, r.data.events[0].dispute.reply], ['major', 8, 'accepted', 'Agreed, it qualified two leads.']);
  assert.equal((await admin.post(`/api/admin/disputes/${dispute.id}/resolve`, { action: 'reject', reply: 'x' })).status, 409);
  // Reject needs a reply, which the player then sees.
  await ben.post(`/api/me/events/${post.id}/dispute`, { note: 'Should be exceptional.' });
  const second = (await admin.get('/api/admin/disputes')).data.disputes[0];
  assert.equal((await admin.post(`/api/admin/disputes/${second.id}/resolve`, { action: 'reject' })).status, 400);
  assert.equal((await admin.post(`/api/admin/disputes/${second.id}/resolve`, { action: 'reject', reply: 'Major is right: no deal was signed.' })).status, 200);
  r = await ben.get('/api/me/events');
  assert.deepEqual([r.data.events[0].tier, r.data.events[0].dispute.status, r.data.events[0].dispute.reply], ['major', 'rejected', 'Major is right: no deal was signed.']);
  assert.equal((await admin.get('/api/admin/disputes?status=all')).data.disputes.length, 2);
  assert.deepEqual((await audits(app, 'dispute.accept')).length, 1);
  assert.deepEqual((await audits(app, 'event.dispute')).length, 1);

  // A rejected post can be scored by override: the correction carries the full points.
  const rejected = eventId('v', 'social', 'x:200');
  r = await admin.post(`/api/admin/events/${rejected}/override`, { tier: 'small', reason: 'Relevant after all' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual([r.data.event.points, r.data.event.tier, r.data.ledger.map((l) => l.points)], [2, 'small', [2]]);
});

test('a meeting: an admin adds a teammate who was there, once', async (t) => {
  const { app, admin, join } = await setup(t);
  const ben = await join('ben@northwind.example', 'Ben');
  await admin.post('/api/admin/seasons', { name: 'Season 1', start: isoDay(NOW - 30 * DAY), end: isoDay(NOW + 60 * DAY) });
  for (const [name, email] of [['Ada', 'ada@northwind.example'], ['Ben', 'ben@northwind.example']]) await admin.post('/api/admin/players', { name, userId: await userId(app, email) });
  await loadEngine(app.db);
  await new Store(app.db).recordAutomatic({ prospect: 'acme.example', stage: 'meeting', at: new Date(NOW - 3_600_000).toISOString(), source: 'calendar', ref: 'call', key: 'pat@acme.example#call', party: 'pat@acme.example', player: 'ada', title: 'Call' });
  const [event] = (await admin.get('/api/admin/events')).data.events;
  const path = `/api/admin/events/${event.id}/attendees`;
  assert.equal((await ben.post(path, { player: 'ben', reason: 'I was there' })).status, 403);
  assert.ok((await admin.post(path, { player: 'ben' })).data.error.fields.reason);
  const r = await admin.post(path, { player: 'ben', reason: 'One computer' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual([r.data.points, r.data.meeting.attendees.map((a) => a.playerName), r.data.meeting.teammates], [event.points, ['Ada', 'Ben'], []]);
  assert.equal((await admin.post(path, { player: 'ben', reason: 'One computer' })).status, 409);
  assert.equal((await audits(app, 'event.attendee')).length, 1);
  assert.deepEqual((await ben.get('/api/me/events')).data.events.map((e) => [e.stage, e.points]), [['meeting', event.points]]);
});

test('API tokens: create with scopes, read /api/v1, scope checks, revoke; never shown again', async (t) => {
  const { app, admin, join } = await setup(t);
  const ben = await join('ben@northwind.example', 'Ben');
  await admin.post('/api/admin/seasons', { name: 'Season 1', start: isoDay(NOW - 30 * DAY), end: isoDay(NOW + 60 * DAY) });
  await admin.post('/api/admin/players', { name: 'Ada', userId: await userId(app, 'ada@northwind.example') });
  await admin.post('/api/admin/players', { name: 'Ben', userId: await userId(app, 'ben@northwind.example') });
  await seedEvents(app);
  const store = new Store(app.db);
  await store.upsertPr({ repo: 'northwind/app', number: 7, player: 'ben', author: 'ben-nw', title: 'Add billing', url: 'https://github.com/northwind/app/pull/7', mergedAt: new Date(), isRevert: false, reverts: null });
  await store.applyRuling('northwind/app', 7, { size: 'M', summary: 'Billing', reason: 'A real feature', promptVersion: 'p1', model: 'fake', points: 3 });

  assert.equal((await ben.get('/api/admin/tokens')).status, 403);
  assert.match((await admin.post('/api/admin/tokens', { name: 'Bot', scopes: ['write'] })).data.error.fields.scopes, /standings/);
  assert.equal((await admin.post('/api/admin/tokens', { name: '', scopes: ['prs'] })).status, 400);
  let r = await admin.post('/api/admin/tokens', { name: 'Team bot', scopes: ['standings', 'prs'] });
  assert.equal(r.status, 200);
  const token = r.data.created.token;
  assert.match(token, /^rk_[\w-]{43}$/);
  assert.deepEqual(r.data.tokens.map((x) => [x.name, x.prefix, x.scopes, x.lastUsedAt]), [['Team bot', token.slice(0, 10), ['standings', 'prs'], null]]);
  assert.ok(!JSON.stringify((await admin.get('/api/admin/tokens')).data).includes(token), 'the token is shown once');
  assert.ok(!JSON.stringify(await app.db.query('SELECT * FROM api_tokens')).includes(token), 'only its hash is stored');

  const read = (path, value = token, headers = {}) => fetch(new URL(path, app.base), { headers: value ? { Authorization: `Bearer ${value}`, ...headers } : headers }).then(async (res) => ({ status: res.status, data: await res.json() }));
  r = await read('/api/v1/standings');
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.season, 'Season 1');
  assert.deepEqual(r.data.standings.map((s) => s.name).sort(), ['Ada', 'Ben']);
  assert.equal(r.data.url, `${app.base}/play/`);
  r = await read('/api/v1/prs?pr=northwind/app%237');
  assert.deepEqual(r.data.prs.map((p) => [p.ref, p.player, p.status, p.rationale]), [['northwind/app#7', 'Ben', 'judged', 'A real feature']]);
  r = await read('/api/v1/prs?player=ben');
  assert.equal(r.data.prs.length, 1);
  assert.equal((await read('/api/v1/prs?player=nobody')).status, 400);
  assert.equal((await read('/api/v1/prs')).status, 400);
  assert.equal((await read('/api/v1/board')).status, 403, 'no board scope');
  assert.equal((await read('/api/v1/standings', null)).status, 401);
  assert.equal((await read('/api/v1/standings', 'rk_wrong')).status, 401);
  assert.equal((await read('/api/v1/standings', `rk_${'a'.repeat(43)}`)).data.error.code, 'token_invalid');
  // A session cookie does not open /api/v1.
  assert.equal((await ben.get('/api/v1/standings')).status, 401);
  r = await admin.get('/api/admin/tokens');
  assert.ok(r.data.tokens[0].lastUsedAt, 'last used is recorded');

  r = await admin.post('/api/admin/tokens', { name: 'Data', scopes: ['board', 'events'] });
  const data = r.data.created.token;
  r = await read('/api/v1/board', data);
  assert.deepEqual(r.data.players.map((p) => p.id).sort(), ['ada', 'ben']);
  r = await read('/api/v1/events?player=ben', data);
  assert.deepEqual(r.data.events.map((e) => [e.kind, e.ref]).sort(), [['pr', 'northwind/app#7'], ['social', 'x:100']]);
  assert.ok(!('verdict' in r.data.events[0]));

  // Revoked tokens stop working at once.
  const id = (await admin.get('/api/admin/tokens')).data.tokens.find((x) => x.name === 'Team bot').id;
  r = await admin.del(`/api/admin/tokens/${id}`);
  assert.ok(r.data.tokens.find((x) => x.id === id).revokedAt);
  assert.equal((await read('/api/v1/standings')).status, 401);
  assert.equal((await admin.del(`/api/admin/tokens/${id}`)).status, 404);
  assert.deepEqual((await audits(app, 'token.create')).map((a) => a.target), ['Team bot', 'Data']);
  assert.ok(!JSON.stringify(await app.db.query('SELECT details FROM audit_log')).includes(token));
});

test('system: version, health, migrations and background work', async (t) => {
  const { admin, join } = await setup(t);
  const ben = await join('ben@northwind.example', 'Ben');
  assert.equal((await ben.get('/api/admin/system')).status, 403);
  const r = await admin.get('/api/admin/system');
  assert.equal(r.status, 200);
  assert.match(r.data.version, /^\d+\.\d+\.\d+/);
  assert.equal(r.data.health.database.ok, true);
  assert.deepEqual(r.data.health.judges, { gate: false, score: false, judge: false });
  assert.deepEqual(r.data.migrations.pending, []);
  assert.ok(r.data.migrations.applied.includes('090_admin'));
  assert.equal(r.data.processing.publishedVersion, -1);
  assert.equal(r.data.queues.openDisputes, 0);
  assert.ok(Array.isArray(r.data.jobs));
});

test('players: an admin sets a player\'s handles; members can type their own; game data keeps a player', async (t) => {
  const { app, admin, join } = await setup(t);
  const ben = await join('ben@northwind.example', 'Ben');
  await admin.post('/api/admin/players', { name: 'Ben', userId: await userId(app, 'ben@northwind.example') });
  await admin.post('/api/admin/players', { name: 'Cleo' });
  let r = await admin.get('/api/admin/players');
  const fields = r.data.identityFields.map((f) => f.field);
  assert.ok(fields.includes('github') && fields.includes('x'), `identity fields: ${fields}`);
  assert.ok(!('validate' in r.data.identityFields[0]), 'validators stay on the server');

  assert.equal((await admin.patch('/api/admin/connectors/x', { enabled: true })).status, 200);
  // A member types their own handle (the @ is dropped), and can take it off again.
  const self = await ben.post('/api/me/connections/x', { value: '@ben_self' });
  assert.equal(self.status, 200, JSON.stringify(self.data));
  assert.equal(self.data.connections.find((c) => c.id === 'x').connection.externalId, 'ben_self');
  assert.equal((await app.db.query("SELECT identities->>'x' AS x FROM players WHERE id = 'ben'")).rows[0].x, 'ben_self');
  assert.equal((await ben.post('/api/me/connections/x', { value: 'not a handle!' })).status, 400);
  assert.equal((await ben.del('/api/me/connections/x')).status, 200);

  // The admin sets it: the player's identities and, for a linked member, their connection.
  assert.equal((await ben.put('/api/admin/players/ben/identities/x', { value: 'ben_b' })).status, 403, 'admins only');
  r = await admin.put('/api/admin/players/ben/identities/x', { value: '@ben_b' });
  assert.equal(r.status, 200);
  assert.equal(r.data.players.find((p) => p.id === 'ben').identities.x, 'ben_b', 'a leading @ is dropped');
  const conn = (await app.db.query("SELECT external_id, status FROM connections WHERE connector = 'x' AND user_id = $1", [await userId(app, 'ben@northwind.example')])).rows[0];
  assert.deepEqual(conn, { external_id: 'ben_b', status: 'connected' });
  // A player without a member gets the identity only.
  r = await admin.put('/api/admin/players/cleo/identities/github', { value: 'cleo-dev' });
  assert.equal(r.data.players.find((p) => p.id === 'cleo').identities.github, 'cleo-dev');

  // Checked like a member's own link.
  assert.equal((await admin.put('/api/admin/players/cleo/identities/x', { value: 'not a handle!' })).status, 400);
  assert.equal((await admin.put('/api/admin/players/cleo/identities/x', { value: 'BEN_B' })).status, 409, 'another player holds it');
  assert.equal((await admin.put('/api/admin/players/cleo/identities/nope', { value: 'x' })).status, 404);
  assert.equal((await admin.put('/api/admin/players/nobody/identities/x', { value: 'zz' })).status, 404);

  // Clearing removes both.
  r = await admin.put('/api/admin/players/ben/identities/x', { value: '' });
  assert.equal(r.data.players.find((p) => p.id === 'ben').identities.x, undefined);
  assert.equal((await app.db.query("SELECT count(*)::int AS n FROM connections WHERE connector = 'x'")).rows[0].n, 0);
  assert.ok((await audits(app, 'player.identity')).some((a) => a.target === 'ben' && a.details.to === 'ben_b'));

  // A player with game data (an appearance) but no score is made inactive, not deleted.
  const look = await ben.post('/play/api/game/actions', { type: 'appearance', payload: { appearance: { ...defaultAppearance('ben'), hair: 'curly' } } });
  assert.equal(look.status, 200, JSON.stringify(look.data));
  r = await admin.del('/api/admin/players/ben');
  assert.equal(r.data.result, 'deactivated');
  r = await admin.del('/api/admin/players/cleo');
  assert.equal(r.data.result, 'deleted', 'no history at all: deleted');
});
