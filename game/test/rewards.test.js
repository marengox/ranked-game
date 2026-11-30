import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeInventory, launchWeekOf, rankHistory, weekOfDay, GAME_LAUNCH_WEEK } from '../src/game/rewards.js';
import { DEFAULT_ITEMS, itemById } from '../src/game/catalog.js';
// Parity with the server's engine (server/src/engine/, ported from the original engine). The parity tests are skipped
// while the engine is not there, so the game's tests also run on their own.
const engine = await Promise.all(['view', 'scoring', 'weeks'].map((m) => import(`../../server/src/engine/${m}.js`))).catch(() => null);
const [view = {}, scoring = {}, weeks = {}] = engine ?? [];
const { publicPlayer, publicRules, seasonDays: seasonDaysOf } = view;
const { scoreEvents, standings, weekRows } = scoring;
const { season, seasonOf, seasonWeeks, addDays: backendAddDays, closeInstant, weekOfDay: backendWeekOfDay } = weeks;
const parity = [publicPlayer, publicRules, seasonDaysOf, scoreEvents, standings, weekRows, season, seasonOf, seasonWeeks, backendAddDays, closeInstant, backendWeekOfDay].every((f) => typeof f === 'function')
  ? {} : { skip: 'the server engine (server/src/engine) is not ported yet' };
import { board, rows, goal, won, month, deepFreeze, demoFixture, MID, SEASON_1, SEASON_2 } from './fixtures/boards.js';

const earned = (inv, id) => inv[id].filter((g) => g.week !== null).map((g) => g.item);
const rankItems = (inv, id) => earned(inv, id).filter((i) => itemById(i).source.kind === 'rank');
const entry = (inv, id, item) => inv[id].find((g) => g.item === item);
const ALL = { launchWeek: '2026-10-16' };
const flat = (n, lp = 0, score = 0) => Array.from({ length: n }, () => ({ score, lp }));

test('the launch week constant is a Friday weekly close', () => {
  assert.match(GAME_LAUNCH_WEEK, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(new Date(`${GAME_LAUNCH_WEEK}T00:00:00Z`).getUTCDay(), 5);
});

test('weekOfDay matches the backend', parity, () => {
  for (const d of ['2026-11-06', '2026-11-07', '2026-11-12', '2026-11-13', '2026-12-31', '2027-01-01']) assert.equal(weekOfDay(d), backendWeekOfDay(d), d);
});

test('everyone owns the default items, even with no data', () => {
  const none = computeInventory({ players: [{ id: 'ben', name: 'Ben', weeks: [], days: [] }], rules: {} }, { launchWeek: '2026-01-01' });
  assert.deepEqual(none.ben.map((g) => g.item), DEFAULT_ITEMS.map((i) => i.id));
  assert.ok(none.ben.every((g) => g.week === null && g.reason === 'default'));
  assert.deepEqual(computeInventory({ players: [] }), {});
});

test('the input board is never mutated and the result is deterministic', () => {
  const b = deepFreeze(demoFixture());
  const a1 = computeInventory(b, ALL);
  const a2 = computeInventory(b, ALL);
  assert.deepEqual(a1, a2);
  assert.deepEqual(Object.keys(a1).sort(), ['ada', 'ben', 'cleo', 'dev']);
});

// ---- the real demo board (fixture generated from the server's demo) ----
test('demo board, launch at the start of its data: rank items by name, weekly wins, the November drop', () => {
  const b = demoFixture();
  assert.equal(launchWeekOf(b), '2026-10-16');
  const inv = computeInventory(b, { launchWeek: launchWeekOf(b) });
  for (const p of b.players) {
    const ranks = rankItems(inv, p.id).map((i) => itemById(i).source.rank);
    const names = b.rules.ranks.slice(1, p.rank + 1);
    // every rank up to where they stand now was climbed through at some point
    for (const name of names) assert.ok(ranks.includes(name), `${p.id} ${name}`);
  }
  // November: both goals beaten (the last paid in the week closing 11-27), so everyone gets the Gatekeeper's drop.
  // December is still being fought: no Echo drop.
  for (const p of b.players) {
    assert.deepEqual(entry(inv, p.id, 'gatekeeper-keyblade'), { item: 'gatekeeper-keyblade', week: '2026-11-27', reason: 'Beat The Gatekeeper (November)' });
    assert.ok(!earned(inv, p.id).includes('echo-shroud'), p.id);
  }
  assert.equal(entry(inv, 'ben', 'gravelight-hood').reason, '1st place, Season 1 week 1');
});

test('demo board, with the real launch week: only what lands on or after it', () => {
  const inv = computeInventory(demoFixture(), { launchWeek: GAME_LAUNCH_WEEK });
  for (const list of Object.values(inv)) for (const g of list) if (g.week) assert.ok(g.week >= GAME_LAUNCH_WEEK, `${g.item} ${g.week}`);
});

test('launchWeekOf: real boards use the constant, demo and preview boards start at their data', () => {
  const b = demoFixture();
  assert.equal(launchWeekOf({ ...b, demo: false }), GAME_LAUNCH_WEEK);
  assert.equal(launchWeekOf({ ...b, demo: false }, { preview: true }), '2026-10-16');
  assert.equal(launchWeekOf({ players: [], demo: true, season: { start: '2027-01-01' } }), '2027-01-01');
});

test('rankHistory rebuilds the rank after each closed day, from Wood at the season start', () => {
  const b = board({ ben: [{ score: 10, lp: 20 }, { score: 10, days: [30, 50, 50, 50, 80, 80, 80] }], cleo: flat(2, 10), ada: flat(2, 5) });
  const h = rankHistory(b);
  assert.deepEqual(h.ben[0], { day: '2026-10-10', week: '2026-10-16', season: 1, rank: 0, prev: 0 });
  assert.deepEqual(h.ben.find((r) => r.day === '2026-10-18'), { day: '2026-10-18', week: '2026-10-23', season: 1, rank: 1, prev: 0 });
  assert.deepEqual(h.ben.find((r) => r.day === '2026-10-21'), { day: '2026-10-21', week: '2026-10-23', season: 1, rank: 2, prev: 1 });
  const demo = demoFixture(), dh = rankHistory(demo);
  for (const p of demo.players) assert.equal(dh[p.id].at(-1).rank, p.rank, p.id);
});

// ---- rank items: linked by name, first promotion ever ----
test('a promotion grants that rank item, with a readable reason and the week of the day it happened', () => {
  const inv = computeInventory(board({ ben: [{ score: 1, lp: 20 }, { score: 1, days: [20, 20, 55, 55, 55, 55, 55] }], cleo: flat(2, 10), ada: flat(2, 5) }), ALL);
  assert.deepEqual(entry(inv, 'ben', 'riveted-vest'), { item: 'riveted-vest', week: '2026-10-23', reason: 'Promoted to Iron' });
  assert.deepEqual(rankItems(inv, 'cleo'), []);
});

test('Wood is the starting rank: no item for it', () => {
  const inv = computeInventory(board({ ben: flat(3, 30), cleo: flat(3, 10), ada: flat(3, 5) }), ALL);
  assert.deepEqual(rankItems(inv, 'ben'), []);
});

test('a promotion that skips ranks grants every skipped rank too', () => {
  const inv = computeInventory(board({ ben: [{ score: 1, lp: 10 }, { score: 1, lp: MID[4] }], cleo: flat(2, 10), ada: flat(2, 5) }), ALL);
  assert.deepEqual(rankItems(inv, 'ben'), ['riveted-vest', 'bronze-buckle', 'silver-greaves', 'gilded-aegis']);
  assert.equal(entry(inv, 'ben', 'silver-greaves').reason, 'Promoted to Silver, on the way to Gold');
  assert.equal(entry(inv, 'ben', 'gilded-aegis').reason, 'Promoted to Gold');
});

test('a promotion before the launch week is granted at the launch week; one on a day of the launch week counts there too', () => {
  const weeks = SEASON_1; // launch 2026-11-13 is weeks[4]; its days are 11-07 .. 11-13
  const before = board({ ben: [...flat(3, 10), { score: 1, lp: MID[1] }, { score: 1, lp: MID[1] }], cleo: flat(5, 10), ada: flat(5, 5) }, { weeks });
  const early = computeInventory(before, { launchWeek: GAME_LAUNCH_WEEK });
  assert.deepEqual(rankItems(early, 'ben'), ['riveted-vest']); // Iron on 10-31: before launch, still his
  assert.deepEqual(entry(early, 'ben', 'riveted-vest'), { item: 'riveted-vest', week: GAME_LAUNCH_WEEK, reason: 'Promoted to Iron' });
  const during = board({ ben: [...flat(4, 10), { score: 1, days: [10, MID[2], MID[2], MID[2], MID[2], MID[2], MID[2]] }], cleo: flat(5, 10), ada: flat(5, 5) }, { weeks });
  const inv = computeInventory(during, { launchWeek: GAME_LAUNCH_WEEK });
  assert.deepEqual(rankItems(inv, 'ben'), ['riveted-vest', 'bronze-buckle']);
  assert.equal(entry(inv, 'ben', 'bronze-buckle').week, GAME_LAUNCH_WEEK);
});

test('a demotion and a second promotion grant the item once, from its first grant', () => {
  const inv = computeInventory(board({ ben: [{ score: 1, lp: MID[3] }, { score: 1, lp: 20 }, { score: 1, lp: MID[3] }], cleo: flat(3, 10), ada: flat(3, 5) }), ALL);
  assert.deepEqual(rankItems(inv, 'ben'), ['riveted-vest', 'bronze-buckle', 'silver-greaves']);
  assert.equal(entry(inv, 'ben', 'silver-greaves').week, '2026-10-16');
});

test('Challenger needs first place: second in the top band is Diamond, and the aura comes when first', () => {
  const inv = computeInventory(board({ ben: [{ score: 1, lp: 230 }, { score: 1, lp: 230 }], cleo: [{ score: 1, lp: 210 }, { score: 1, lp: 240 }], ada: flat(2, 5) }), ALL);
  assert.ok(rankItems(inv, 'ben').includes('challenger-radiance'));
  assert.equal(entry(inv, 'cleo', 'challenger-radiance').week, '2026-10-23');
  assert.equal(entry(inv, 'cleo', 'diamond-circlet').week, '2026-10-16');
});

test('every rank a player reached is theirs: the ones reached before launch are granted at the launch week', () => {
  // SEASON_1 closes 10-16, 10-23, 10-30, 11-06, 11-13, 11-20; the game launches 11-13
  const inv = computeInventory(board({ ben: [{ score: 1, lp: 50 }, { score: 1, lp: 80 }, { score: 1, lp: 100 }, { score: 1, lp: 100 }, { score: 1, lp: 100 }, { score: 1, lp: 120 }] }), { launchWeek: '2026-11-13' });
  const ranks = inv.ben.filter((g) => itemById(g.item).source.kind === 'rank').map((g) => [g.item, g.week, g.reason]);
  assert.deepEqual(ranks, [
    ['riveted-vest', '2026-11-13', 'Promoted to Iron'],
    ['bronze-buckle', '2026-11-13', 'Promoted to Bronze'],
    ['silver-greaves', '2026-11-13', 'Promoted to Silver'],
    ['gilded-aegis', '2026-11-20', 'Promoted to Gold'], // after launch: its own week
  ]);
});

test('LP resets each season: a rank is not granted again, but one first reached in a later season is', () => {
  const s1 = rows(SEASON_1, flat(11, MID[2]));
  const seasons = [
    { number: 1, name: 'Season 1', start: '2026-10-16', end: '2026-12-31', live: false, players: [{ id: 'ben', rank: 2, rating: MID[2], ...s1 }, { id: 'cleo', rank: 0, rating: 10, ...rows(SEASON_1, flat(11, 10)) }] },
    { number: 2, name: 'Season 2', start: '2027-01-01', end: '2027-03-31', live: true, players: [] },
  ];
  const b = board({ ben: [{ score: 1, lp: 10 }, { score: 1, lp: MID[3] }], cleo: flat(2, 10) }, { weeks: SEASON_2, season: 2, seasons });
  const inv = computeInventory(b, ALL);
  assert.deepEqual(rankItems(inv, 'ben'), ['riveted-vest', 'bronze-buckle', 'silver-greaves']);
  assert.equal(entry(inv, 'ben', 'bronze-buckle').week, '2026-10-16'); // its first grant, in season 1
  assert.equal(entry(inv, 'ben', 'silver-greaves').week, '2027-01-08'); // first reached in season 2
  const h = rankHistory(b);
  assert.deepEqual(h.ben.find((r) => r.day === '2026-12-26'), { day: '2026-12-26', week: '2027-01-01', season: 2, rank: 0, prev: 0 }); // Wood again
});

// ---- weekly set pieces: the most points in a closed week ----
// The weekly set pieces a player earned (rank items left out: LP at a close also earns ranks).
const weekly = (inv, id) => earned(inv, id).filter((i) => itemById(i).source.kind === 'weekly');
const at = (lp, extra = {}) => ({ score: 10, lp, ...extra });

test('the most LP at a closed week\'s close wins the next set piece; the n-th win is piece n', () => {
  const inv = computeInventory(board({ ben: [at(120), at(50), at(130)], cleo: [at(100), at(90), at(80)], ada: [at(10), at(20), at(30)] }), ALL);
  assert.deepEqual(weekly(inv, 'ben'), ['gravelight-hood', 'gravelight-coat']);
  assert.deepEqual(entry(inv, 'ben', 'gravelight-coat'), { item: 'gravelight-coat', week: '2026-10-30', reason: '1st place, Season 1 week 3' });
  assert.deepEqual(weekly(inv, 'cleo'), ['gravelight-hood']);
});

test('weekly ties all win; nobody at 0 LP wins; the week\'s gain does not count, only LP at the close', () => {
  const inv = computeInventory(board({ ben: [at(100), at(40, { score: 300, gain: 300 }), at(0)], cleo: [at(100), at(50, { score: 0, gain: 0 }), at(0)], ada: [at(20), at(20), at(0)] }), ALL);
  assert.equal(entry(inv, 'ben', 'gravelight-hood').reason, '1st place (tied), Season 1 week 1');
  assert.equal(entry(inv, 'cleo', 'gravelight-hood').reason, '1st place (tied), Season 1 week 1');
  assert.deepEqual(weekly(inv, 'cleo'), ['gravelight-hood', 'gravelight-coat']); // week 2: cleo closed on more LP, though ben gained more
  assert.equal(weekly(inv, 'ben').length, 1); // week 3: everyone at 0, so nobody
  assert.equal(weekly(inv, 'ada').length, 0);
});

test('weekly wins count from launch and use the season theme of the week (glacier in Q1)', () => {
  const inv = computeInventory(board({ ben: Array(5).fill(at(100)), cleo: Array(5).fill(at(50)) }), { launchWeek: '2026-11-13' });
  assert.deepEqual(weekly(inv, 'ben'), ['gravelight-hood']);
  const q1 = computeInventory(board({ ben: [at(100)], cleo: [at(50)] }, { weeks: SEASON_2, season: 2 }), ALL);
  assert.deepEqual(weekly(q1, 'ben'), ['rimeguard-helm']);
});

// ---- boss drops: every one of the month's goals beaten ----
test("the month's boss drops its Epic for every player when all of its goals are beaten, in the week the last fell", () => {
  const nov = month('2026-11-01', [won('$50K revenue', '2026-11-20'), won('10 posts', '2026-11-27')]);
  const inv = computeInventory(board({ ben: [10], cleo: [10], ada: [10] }, { bosses: [nov], lastClosed: '2026-12-04', openWeek: '2026-12-11' }), ALL);
  for (const id of ['ben', 'cleo', 'ada']) assert.deepEqual(entry(inv, id, 'gatekeeper-keyblade'), { item: 'gatekeeper-keyblade', week: '2026-11-27', reason: 'Beat The Gatekeeper (November)' });
});

test('a goal left, or a month with no goals, drops nothing', () => {
  const partial = month('2026-11-01', [won('$50K revenue', '2026-11-20'), goal('10 posts', { state: 'escaped' })]);
  const empty = month('2026-12-01', [], 'live');
  const inv = computeInventory(board({ ben: [10], cleo: [10] }, { bosses: [partial, empty] }), ALL);
  assert.deepEqual(earned(inv, 'ben').filter((i) => itemById(i).source.kind === 'boss'), []);
});

test('a measured goal whose number got there counts as beaten even before the sync pays it', () => {
  const live = month('2026-12-01', [goal('Ship 4 deliverables', { metric: 'deliverables', target: 4, direction: 'at_least', value: 5 }), goal('Posts', { status: 'hit' })], 'live');
  const inv = computeInventory(board({ ben: [10], cleo: [10] }, { bosses: [live], openWeek: '2026-12-11', lastClosed: '2026-12-04' }), ALL);
  assert.equal(entry(inv, 'ben', 'echo-shroud').week, '2026-12-11'); // the open week
  const over = month('2026-11-01', [goal('Posts', { status: 'hit' })]);
  const inv2 = computeInventory(board({ ben: [10] }, { bosses: [over], openWeek: '2026-12-11', lastClosed: '2026-12-04' }), ALL);
  assert.equal(entry(inv2, 'ben', 'gatekeeper-keyblade').week, '2026-11-27'); // the month's last close
});

test('a boss beaten before the launch week drops nothing; one beaten in it does', () => {
  const oct = month('2026-10-01', [won('A', '2026-10-30')]);
  const nov = month('2026-11-01', [won('B', '2026-11-13')]);
  const inv = computeInventory(board({ ben: [10] }, { bosses: [oct, nov], lastClosed: '2026-12-04' }), { launchWeek: GAME_LAUNCH_WEEK });
  assert.deepEqual(earned(inv, 'ben').filter((i) => itemById(i).source.kind === 'boss'), ['gatekeeper-keyblade']);
});

// ---- season legendary: the highest LP at the season's last close ----
const finished = (players, extra = {}) => [{ number: 1, name: 'Season 1', start: '2026-10-16', end: '2026-12-31', live: false, players, ...extra }, { number: 2, name: 'Season 2', start: '2027-01-01', end: '2027-03-31', live: true, players: [] }];
test('the highest LP at the last close of a finished season wins its Legendary', () => {
  const b = board({ ben: [10], cleo: [10], ada: [10] }, { weeks: SEASON_2, season: 2, seasons: finished([{ id: 'ben', rating: 150 }, { id: 'cleo', rating: 190 }, { id: 'ada', rating: 20 }]) });
  const inv = computeInventory(b, ALL);
  assert.deepEqual(entry(inv, 'cleo', 'soulreaper'), { item: 'soulreaper', week: '2026-12-25', reason: 'Season 1 winner' });
  assert.ok(!entry(inv, 'ben', 'soulreaper'));
});

test('a tie for the highest LP: all of them win; nobody above 0 LP: no winner', () => {
  const tie = computeInventory(board({ ben: [10], cleo: [10] }, { weeks: SEASON_2, season: 2, seasons: finished([{ id: 'ben', rating: 120 }, { id: 'cleo', rating: 120 }]) }), ALL);
  assert.ok(entry(tie, 'ben', 'soulreaper') && entry(tie, 'cleo', 'soulreaper'));
  const zero = computeInventory(board({ ben: [10], cleo: [10] }, { weeks: SEASON_2, season: 2, seasons: finished([{ id: 'ben', rating: 0 }, { id: 'cleo', rating: 0 }]) }), ALL);
  assert.ok(!entry(zero, 'ben', 'soulreaper'));
});

test('a season that ended before the launch week grants nothing; the Legendary is the season theme', () => {
  const b = board({ ben: [10] }, { weeks: SEASON_2, season: 2, seasons: finished([{ id: 'ben', rating: 120 }]) });
  assert.ok(!entry(computeInventory(b, { launchWeek: '2027-01-08' }), 'ben', 'soulreaper'));
  const q1 = [{ number: 2, name: 'Season 2', start: '2027-01-01', end: '2027-03-31', live: false, players: [{ id: 'ben', rating: 99 }] }, { number: 3, name: 'Season 3', start: '2027-04-01', end: '2027-06-30', live: true, players: [] }];
  const inv = computeInventory(board({ ben: [10] }, { weeks: ['2027-04-02'], season: 3, seasons: q1 }), ALL);
  assert.equal(entry(inv, 'ben', 'winters-heart').reason, 'Season 2 winner');
});

test('each item appears once per player; entries are ordered defaults, then by week, then catalog order', () => {
  const b = board({ ben: [{ score: 300, lp: MID[4] }, { score: 150, lp: MID[4] }], cleo: [100, 100], ada: [90, 90] }, { bosses: [month('2026-10-01', [won('A', '2026-10-16')])] });
  const inv = computeInventory(b, ALL);
  for (const id of Object.keys(inv)) assert.equal(new Set(inv[id].map((g) => g.item)).size, inv[id].length);
  const week1 = inv.ben.filter((g) => g.week === '2026-10-16').map((g) => g.item);
  assert.deepEqual(week1, ['riveted-vest', 'bronze-buckle', 'silver-greaves', 'gilded-aegis', 'gravelight-hood', 'lich-phylactery']);
});

// ---- cross-check against the backend's own scoring ----
// The backend's F + MMR scorer (hidden MMR carried across seasons, one par for everyone) is the reference. A second pass scores
// Season 2 with the MMR (and no placement) carried over from Season 1, and checks the rebuilt ranks there too.
for (const number of [1, 2]) test(`the rank rebuilt for every day matches the backend standings, over many random seasons (Season ${number})`, parity, () => {
  const info = season(number);
  const weeks = seasonWeeks(info);
  const days = seasonDaysOf(info);
  const scoredDays = number === 1 ? days : [...seasonDaysOf(season(1)), ...days]; // earlier seasons come first: they set the MMR
  const ids = ['cleo', 'ben', 'ada'];
  let seed = 12345;
  const rand = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  let promotions = 0, challengers = 0;
  const seasonEnd = closeInstant(days.at(-1));
  for (let run = 0; run < 25; run++) {
    // Random events through every game day (a few a day, S/M/L worth 1/3/8 points), scored by the backend's event scorer. Each player
    // has their own pace, so the hidden MMRs (and the forms) differ; any kind of work scores the same.
    const events = Object.fromEntries(ids.map((id, who) => [id, scoredDays.flatMap((day) => {
      const start = closeInstant(backendAddDays(day, -1)).getTime(), length = closeInstant(day).getTime() - start;
      const busy = (run % 2 ? 9 : 3) * [1, 0.6, 1.5][who];
      return Array.from({ length: Math.floor(rand() ** 1.5 * busy) }, () => ({ at: new Date(start + 60_000 + rand() * (length - 120_000)), points: [1, 3, 8][Math.floor(rand() * 3)] }));
    })]));
    const raidDays = run % 3 === 0 ? [weeks[4]] : [];
    const career = ids.map((id) => {
      const all = scoreEvents(events[id], { seasonOf: (day) => seasonOf(backendWeekOfDay(day))?.number ?? null, from: scoredDays[0], now: seasonEnd, raidDays });
      const scored = { ...all, days: all.days.filter((d) => d.season === number) };
      if (number === 2) assert.ok(scored.days.every((d) => !d.placing), 'no placement in a later season');
      const weekly = weeks.map((week) => ({ week, score: scored.days.filter((d) => backendWeekOfDay(d.day) === week).reduce((s, d) => s + d.points, 0) }));
      return { id, name: id[0].toUpperCase() + id.slice(1), dayRows: scored.days, weekRows: weekRows(weekly, scored.days, { weekOfDay: backendWeekOfDay }).map((r, i) => ({ ...r, label: i + 1 })) };
    });
    const at = (t) => standings(career.map((p) => ({ id: p.id, name: p.name, days: p.dayRows.slice(0, t + 1), rows: p.weekRows.filter((r) => r.week <= days[t]) })));
    const final = at(days.length - 1);
    const b = { demo: false, season: { ...info, days }, rules: publicRules(), players: final.map((p) => publicPlayer(p)), seasons: [], bosses: [] };
    const history = rankHistory(b);
    for (let t = 0; t < days.length; t++) {
      for (const p of at(t)) {
        const h = history[p.id][t];
        assert.equal(h.day, days[t]);
        assert.equal(h.rank, p.rank, `run ${run} ${p.id} ${days[t]}`);
        if (h.rank > h.prev) promotions++;
        if (h.rank === 7) challengers++;
      }
    }
    // the rank items granted are exactly the ranks climbed through
    const inv = computeInventory(b, { launchWeek: weeks[0] });
    for (const p of final) {
      const climbed = new Set(history[p.id].flatMap((h) => (h.rank > h.prev ? Array.from({ length: h.rank - h.prev }, (_, k) => b.rules.ranks[h.prev + 1 + k]) : [])));
      const items = inv[p.id].filter((g) => itemById(g.item).source.kind === 'rank').map((g) => itemById(g.item).source.rank);
      assert.deepEqual(items.sort(), [...climbed].sort(), `run ${run} ${p.id}`);
    }
  }
  assert.ok(promotions > 20 && challengers > 0, `random seasons should exercise promotions (${promotions}) and Challenger (${challengers})`);
});

// ---- the rollover: finished seasons carry their days, weeks and raid months ----
test('finished seasons that carry their days, weeks and bosses count too (the season-final week survives the rollover)', () => {
  const spec = { ben: [...flat(10, 10, 100), { score: 160, days: [10, 10, 10, 10, 10, 10, MID[2]] }], cleo: flat(11, 10, 90), ada: flat(11, 5, 80) };
  const dec = month('2026-12-01', [won('Ship it', '2026-12-04')]);
  const full = board(spec, { bosses: [dec] });
  const old = (id) => ({ id, rank: id === 'ben' ? 2 : 0, rating: id === 'ben' ? MID[2] : 10, ...rows(SEASON_1, spec[id]) });
  const seasons = finished(['ben', 'cleo', 'ada'].map(old), { bosses: full.bosses });
  const now = board({ ben: [100], cleo: [90], ada: [80] }, { weeks: SEASON_2, season: 2, seasons });
  const inv = computeInventory(now, ALL);
  assert.deepEqual(earned(inv, 'ben').filter((i) => i.startsWith('gravelight')), ['gravelight-hood', 'gravelight-coat', 'gravelight-breeches', 'gravelight-boots']);
  assert.equal(entry(inv, 'ben', 'bronze-buckle').week, '2026-12-25'); // promoted on the last day of season 1
  assert.equal(entry(inv, 'ada', 'echo-shroud').week, '2026-12-04');
  assert.ok(entry(inv, 'ben', 'soulreaper'));
  const live = computeInventory(full, ALL);
  assert.deepEqual(earned(inv, 'ben').filter((i) => i !== 'soulreaper' && i !== 'rimeguard-helm'), earned(live, 'ben'));
});
