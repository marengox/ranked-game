import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { derive } from '../src/data/derive.js';
import { loadData, DataError, signInUrl } from '../src/data/index.js';
import { sceneState, celebrations } from '../src/data/scene-state.js';
import { defaultLoadout } from '../src/game/catalog.js';

const fixture = JSON.parse(readFileSync(new URL('../src/data/fixture.json', import.meta.url), 'utf8'));
const board = () => structuredClone(fixture.board);

test('derive: leader, order, gaps, xp, daily chart with eight ranks', () => {
  const s = derive(board());
  assert.equal(s.theme, 'haunted');
  assert.deepEqual(s.ordered.map((p) => p.id), board().players.slice().sort((a, b) => a.place - b.place).map((p) => p.id));
  assert.equal(s.leader.id, s.ordered[0].id);
  assert.ok(s.leader.vs.every((v) => v.gap >= 0));
  assert.deepEqual(s.ordered.map((p) => p.rankPlace), [1, 2, 3, 4]);
  for (const p of s.players) {
    assert.ok(p.xp >= 0 && p.xp <= 1, p.id);
    assert.equal(p.spark.length, p.days.length, p.id); // one point per closed day
    assert.ok(p.lastDay && Number.isFinite(p.lastDay.change), p.id);
  }
  assert.equal(s.chart.total, board().season.days.length);
  assert.equal(s.chart.bands.length, 7);
  assert.deepEqual(s.chart.bands.map((b) => b.name), ['Iron', 'Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Challenger']);
  assert.equal(s.chart.bands[0].value, 45);
  assert.ok(s.chart.xlabels.length >= 10 && s.chart.xlabels[0].text === 'W1');
  assert.equal(s.chart.series.length, 4);
  assert.ok(s.chart.lo < Math.min(...s.chart.series.flatMap((x) => x.values)));
  assert.equal(s.sorted[0].dmg, Math.max(...s.items.map((i) => i.dmg)));
  assert.equal(s.items.find((i) => i.shipConfirmed).dmg, 2 * s.items.find((i) => i.shipConfirmed).points);
});

test("derive: the raid boss is the month's themed boss, with HP from progress on the month's goals", () => {
  const s = derive(board());
  assert.equal(s.boss.boss.id, 'echo'); // December
  assert.equal(s.boss.status, 'live');
  assert.equal(s.boss.total, 3);
  assert.equal(s.boss.done, 1);
  assert.deepEqual(s.boss.goals.map((g) => g.goal), ['$50K revenue', '10 linkedin/x posts', 'Ship 4 deliverables']);
  const revenue = s.boss.goals[0];
  assert.ok(Math.abs(revenue.progress - 31840 / 50000) < 1e-9);
  assert.equal(s.boss.goals[1].progress, 0); // unmeasured, not hit
  assert.ok(Math.abs(s.boss.hp - (1 - (31840 / 50000 + 0 + 1) / 3)) < 1e-9);
  assert.equal(s.boss.remaining, 2);
  const fight = derive(board(), { scenario: 'fight' });
  assert.equal(fight.boss.beaten, false);
  assert.equal(fight.boss.goals[0].value, 25000);
  const fresh = derive(board(), { scenario: 'fresh' });
  assert.equal(fresh.boss.hp, 1);
  assert.equal(fresh.boss.remaining, 3);
  assert.equal(fresh.events.some((e) => e.kind === 'boss' || e.kind === 'hit'), false);
  const other = derive(board(), { raid: 'lich' });
  assert.equal(other.boss.boss.id, 'lich');
  assert.equal(other.boss.short, 'Lich');
  // November: every goal beaten
  const nov = board(); nov.openDay = '2026-11-20'; nov.openWeek = '2026-11-20';
  const won = derive(nov);
  assert.equal(won.boss.boss.id, 'gatekeeper');
  assert.equal(won.boss.beaten, true); assert.equal(won.boss.hp, 0); assert.equal(won.boss.remaining, 0);
  assert.equal(won.events[0].kind, 'boss');
  // a month with no goals: the boss with no fight
  const oct = board(); oct.openDay = '2026-10-20'; oct.openWeek = '2026-10-23';
  const idle = derive(oct);
  assert.equal(idle.boss.boss.id, 'lich');
  assert.equal(idle.boss.status, 'idle');
  assert.equal(idle.boss.hp, null);
  assert.equal(idle.events.some((e) => e.kind === 'boss' || e.kind === 'hit'), false);
});

test('derive: a theme override relabels the season', () => {
  const s = derive(board(), { theme: 'volcano' });
  assert.equal(s.theme, 'volcano');
  assert.equal(s.season.name, 'Season 4');
  assert.equal(s.season.quarter, 'Jul–Sep');
  assert.equal(derive(board(), { theme: 'nope' }).theme, 'haunted');
});

test('derive: the celebration queue holds the boss hit, promotions, then the MVP', () => {
  const s = derive(board());
  assert.equal(s.events[0].kind, 'hit');
  assert.match(s.events[0].key, /^hit:echo:2026-12:1:5$/);
  assert.equal(s.events.at(-1).kind, 'mvp');
  // more progress is a new hit
  const more = board(); more.bosses.find((b) => b.month === '2026-12-01').goals[0].value = 45000;
  assert.notEqual(derive(more).events[0].key, s.events[0].key);
  const b = board();
  for (const p of b.players) p.days.at(-1).band = p.days.at(-2).band; // nobody was promoted
  assert.equal(derive(b).events.some((e) => e.kind === 'promo'), false);
  const c = board();
  const first = c.players[0];
  first.days.at(-1).band = first.days.at(-2).band + 1;
  const promo = derive(c).events.find((e) => e.kind === 'promo');
  assert.equal(promo.player.id, first.id);
  assert.equal(new Set(derive(c).events.map((e) => e.key)).size, derive(c).events.length);
});

test('derive: a board with no closed days still derives', () => {
  const b = board();
  for (const p of b.players) { p.weeks = []; p.days = []; p.last = null; p.today = null; }
  b.season.closedWeeks = 0;
  const s = derive(b);
  assert.ok(Number.isFinite(s.chart.lo) && Number.isFinite(s.chart.hi));
  assert.equal(s.chart.closed, 0);
  assert.equal(s.players.every((p) => p.lastDay === null && p.promoted === false), true);
});

test('scene state follows the documented shape', () => {
  const s = derive(board());
  const game = { loadouts: { ben: defaultLoadout(), cleo: defaultLoadout(), ada: defaultLoadout() } };
  const st = sceneState(s, game, { colorScheme: 'dark', me: 'cleo' });
  assert.equal(st.theme, 'haunted');
  assert.equal(st.me, 'cleo');
  assert.deepEqual(st.players.map((p) => p.place), [1, 2, 3, 4]);
  assert.deepEqual(Object.keys(st.players[0]).sort(), ['id', 'loadout', 'name', 'place', 'rank', 'rankLp', 'rankName']);
  assert.ok(st.players.every((p) => p.rank >= 0 && p.rank <= 7));
  assert.deepEqual(st.boss, { id: 'echo', name: 'The Echo', hp: s.boss.hp, remaining: 2, total: 3, beaten: false, idle: false });
  assert.equal(st.selected, null);
  assert.notEqual(st.players[0].loadout, game.loadouts.ben);
  assert.equal(celebrations(s)[0].effect.type, 'hit');
  const oct = board(); oct.openDay = '2026-10-20'; oct.openWeek = '2026-10-23';
  assert.equal(sceneState(derive(oct), game, {}).boss.idle, true);
});

test('scene state carries each player\'s saved look, so the stage shows it after a reload', () => {
  const s = derive(board());
  const look = { v: 1, hair: 'bun', hairColor: 'brown', facial: 'moustache', eyewear: 'none', eyewearColor: 'gold', eyes: 'round', eyeColor: 'blue', brows: 'straight', skin: 's3', extras: [] };
  const game = { loadouts: { ben: defaultLoadout(), cleo: defaultLoadout(), ada: defaultLoadout() }, appearances: { ben: look } };
  const st = sceneState(s, game, { colorScheme: 'dark' });
  const ben = st.players.find((p) => p.id === 'ben');
  assert.deepEqual(ben.appearance, look);
  assert.notEqual(ben.appearance, look); // a copy: the scene cannot change the game's
  assert.equal('appearance' in st.players.find((p) => p.id === 'cleo'), false); // no saved look: the default
});

test('loadData: api first, ?demo=1 passed through, fixture only when asked or in dev with no server', async () => {
  const calls = [];
  const ok = (body) => ({ ok: true, status: 200, json: async () => body });
  const fetchFn = async (url) => { calls.push(url); return url.startsWith('api/me') ? ok({ email: 'z', player: 'cleo', googleWarning: true }) : ok({ ...fixture.board, demo: true }); };
  const fixtureFn = async () => fixture;
  const got = await loadData({ search: '?demo=1', fetchFn, dev: false, fixture: fixtureFn });
  assert.deepEqual(calls.sort(), ['api/board?demo=1', 'api/me?demo=1']);
  assert.equal(got.me, 'cleo');
  assert.equal(got.googleWarning, true);
  assert.equal(got.source, 'api');
  calls.length = 0;
  await loadData({ search: '', fetchFn, dev: false, fixture: fixtureFn });
  assert.deepEqual(calls.sort(), ['api/board', 'api/me']);
  calls.length = 0;
  assert.equal((await loadData({ search: '?fixture=1', fetchFn, fixture: fixtureFn })).source, 'fixture');
  assert.equal(calls.length, 0);
  const down = async () => { throw new TypeError('fetch failed'); };
  assert.equal((await loadData({ search: '', fetchFn: down, dev: true, fixture: fixtureFn })).source, 'fixture');
  await assert.rejects(loadData({ search: '', fetchFn: down, dev: false, fixture: fixtureFn }), DataError);
  const missing = async () => ({ ok: false, status: 404 }); // a server without the game API
  assert.equal((await loadData({ search: '', fetchFn: missing, dev: false, fixture: fixtureFn })).source, 'fixture');
  const denied = async () => ({ ok: false, status: 403, json: async () => ({}) });
  await assert.rejects(loadData({ search: '', fetchFn: denied, dev: true, fixture: fixtureFn }), (e) => e instanceof DataError && e.status === 403);
  const noMe = async (url) => (url.startsWith('api/me') ? { ok: false, status: 500 } : ok(fixture.board));
  assert.equal((await loadData({ search: '', fetchFn: noMe, dev: false, fixture: fixtureFn })).me, null);
});

test('a seeded regional walk adds visitable neighbours only to the explicit offline fixture', async () => {
  const load = search => loadData({ search, fixture: async () => fixture, fetchFn: async () => {
    assert.fail('offline walks must not call the server');
  } });
  const world = await load('?fixture=1&world=glacier');
  assert.equal(world.seed, 'glacier');
  assert.equal(world.me, fixture.me.player);
  assert.equal(world.board.players.length, 124);
  assert.equal(new Set(derive(world.board).ordered.map(p => p.id)).size, 124);
  const small = await load('?fixture=1');
  assert.equal(small.board.players.length, 4);
  assert.deepEqual(world.board.players.slice(0, 4), small.board.players);
});

test('the fixture carries the board contract (events; gain / close / delta / raid / placing / open per day) and derive passes it on', () => {
  const b = board();
  for (const p of b.players) {
    assert.ok(p.events.length > 10 && p.events.length <= 50, p.id);
    assert.deepEqual(p.events.map((e) => e.at), p.events.map((e) => e.at).sort().reverse(), `${p.id}: events newest first`);
    assert.ok(p.events.every((e) => Number.isFinite(e.lp) && e.kind && e.ref && e.at), `${p.id}: every event has its LP line`);
    assert.ok(p.days.every((d) => Number.isFinite(d.close) && !['points', 'median', 'slip', 'r', 'usual', 'excused', 'calibrating'].some((k) => k in d)), `${p.id}: LP lines only: no points, no median, no slip`);
    assert.equal(p.days.at(-1).close, 0, `${p.id}: the open day has no close line yet`);
    assert.ok(p.days[0].placing && !p.days.at(-1).placing && p.days.at(-1).open && p.days.slice(0, -1).every((d) => !d.open), `${p.id}: placing at the start, the open day last`);
    for (let i = 1; i < p.days.length; i++) assert.ok(p.days[i].lp === 0 || Math.abs(p.days[i].lp - p.days[i - 1].lp - p.days[i].delta - p.days[i].raid) < 0.2, `${p.id} ${p.days[i].day}: LP follows delta + raid`);
  }
  const s = derive(b);
  for (const p of s.players) {
    assert.equal(p.placing, false);
    assert.ok(Math.abs(p.lastDay.change - (p.days.at(-1).delta + p.days.at(-1).raid)) < 1e-9, 'the net is delta + raid');
    assert.ok(p.lastDay.gain > 0 && p.lastDay.close === 0);
    const week = p.days.filter((d) => d.day > '2026-12-11');
    assert.ok(Math.abs(p.weekNet - week.reduce((a, d) => a + d.delta + d.raid, 0)) < 1e-9, `${p.id}: this week's net`);
    assert.ok(p.path.length > p.days.length, `${p.id}: the line has steps`);
  }
  for (const sr of s.chart.series) {
    const [x] = sr.path.at(-1), last = sr.offset + sr.values.length - 1;
    assert.ok(x <= last && x > last - 1, 'the open day ends inside its day, at its latest event');
  }
  const placing = board(); placing.players.forEach((p) => { p.placing = true; });
  assert.ok(derive(placing).players.every((p) => p.placing));
  // the open items know their LP, and the HUD's list is in LP order
  assert.ok(s.items.filter((i) => i.points > 0).every((i) => i.lp > 0));
  assert.deepEqual(s.moves.map((i) => i.lp), s.moves.map((i) => i.lp).sort((a, b) => b - a));
  // the MVP and the weekly lead go by LP from tasks; the line says LP, never points
  assert.equal(s.mvp.id, [...s.players].sort((x, y) => y.weekGain - x.weekGain)[0].id);
  assert.match(celebrations(s).find((c) => c.key.startsWith('mvp')).text, /leads the week: \+[\d.]+ LP from tasks\.$/);
  // a board from before Model F still derives: only the old rows' delta and raid
  const old = board(); old.players.forEach((p) => { delete p.events; p.days = p.days.map(({ gain, close, placing, open, ...d }) => ({ ...d, delta: 2, raid: 0 })); });
  const o = derive(old);
  assert.equal(o.players[0].lastDay.change, 2); assert.equal(o.players[0].weekGain, null);
  assert.ok(o.chart.series.every((sr) => sr.path.length === sr.values.length), 'no events: the line is the days joined');
});

test('a signed-out viewer is sent to the sign-in page, which brings them back to the game', async () => {
  assert.equal(signInUrl({ pathname: '/play/', search: '?select=ada', hash: '#home/ada' }), '/login?next=%2Fplay%2F%3Fselect%3Dada%23home%2Fada');
  const signedOut = async () => ({ ok: false, status: 401, json: async () => ({}) });
  await assert.rejects(loadData({ search: '', fetchFn: signedOut, dev: false }), (e) => e instanceof DataError && e.status === 401);
});
