// What the feed finds on a board (src/ranked/slack/detect.js): keys, promotions, raids, daily, seasons, and what folds together.
import test from 'node:test';
import assert from 'node:assert/strict';
import { detect, fold, contextOf, itemView } from '../../src/connectors/slack/detect.js';
import { demoBoard } from '../../src/demo/demo.js';
import { board, player, event, dayRow, NOW } from './slack-helpers.js';

const types = (items) => items.map((i) => i.type);
const byType = (items, type) => items.filter((i) => i.type === type);

test('each event the board lists that paid LP is one item, keyed by player and ref', () => {
  const b = board({ players: [
    player('cleo', { place: 1, rating: 20, events: [event('northwind/app#7', 6.7, { size: 'L' }), event('northwind/app#6', 1.2, { at: '2026-11-18T16:00:00.000Z', size: 'S' })] }),
    player('ben', { place: 2, rating: 10 }), player('ada', { place: 3, rating: 5, events: [event('acme.example:deal', 8, { at: '2026-11-18T18:00:00.000Z', kind: 'outreach', stage: 'deal', size: undefined })] }),
  ] });
  const events = byType(detect(b, { now: NOW }), 'event');
  assert.equal(events[0].event.lp, 1.2); // oldest first
  assert.deepEqual(events.map((e) => e.key), ['event:cleo:northwind/app#6', 'event:cleo:northwind/app#7', 'event:ada:acme.example:deal']);
  assert.equal(events.at(-1).event.stage, 'deal');
});

test('a rank climb between two days is a promotion, once per day and rank; a drop is not news', () => {
  const days = [dayRow('2026-11-16', { band: 1, lp: 50 }), dayRow('2026-11-17', { band: 2, lp: 75 }), dayRow('2026-11-18', { band: 2, lp: 70, open: true })];
  const b = board({ players: [player('cleo', { place: 1, band: 2, rating: 70, days }), player('ben', { place: 2 }), player('ada', { place: 3 })] });
  const promos = byType(detect(b, { now: NOW }), 'promotion');
  assert.deepEqual(promos.map((p) => p.key), ['promo:1:cleo:2026-11-16:Iron', 'promo:1:cleo:2026-11-17:Bronze']);
  assert.equal(promos[1].from, 'Iron');
  assert.equal(promos[1].rank, 'Bronze');
  const down = board({ players: [player('cleo', { place: 1, band: 1, days: [dayRow('2026-11-16', { band: 3 }), dayRow('2026-11-17', { band: 1, open: true })] }), player('ben', { place: 2 }), player('ada', { place: 3 })] });
  assert.deepEqual(byType(detect(down, { now: NOW }), 'promotion').map((p) => p.rank), ['Silver']);
  // The top band is Challenger for #1 only, which a past day cannot tell: reaching it is never announced as a promotion.
  const top = board({ players: [player('cleo', { place: 1, band: 7, rank: 7, days: [dayRow('2026-11-17', { band: 6 }), dayRow('2026-11-18', { band: 7, open: true })] }), player('ben', { place: 2 }), player('ada', { place: 3 })] });
  assert.deepEqual(byType(detect(top, { now: NOW }), 'promotion').map((p) => p.rank), ['Diamond']);
});

test('each beaten goal is an item; a finished boss is one item that takes its goals with it', () => {
  const goal = (g, state) => ({ goal: g, state });
  const b = board({ bosses: [
    { month: '2026-11-01', state: 'live', goals: [goal('Ship A', 'beaten'), goal('Ship B', 'live')], beaten: 1, total: 2, daysLeft: 10 },
  ] });
  const items = detect(b, { now: NOW });
  assert.deepEqual(byType(items, 'goal').map((g) => [g.goal, g.beaten, g.total]), [['Ship A', 1, 2]]);
  assert.equal(byType(items, 'boss').length, 0);
  const won = board({ bosses: [{ month: '2026-11-01', state: 'live', goals: [goal('Ship A', 'beaten'), goal('Ship B', 'beaten')], beaten: 2, total: 2, daysLeft: 10 }] });
  const raw = detect(won, { now: NOW });
  assert.equal(byType(raw, 'boss')[0].key, 'boss:2026-11');
  assert.equal(byType(raw, 'boss')[0].boss.name, 'The Gatekeeper');
  const folded = fold(raw);
  assert.equal(byType(folded, 'goal').length, 0); // the boss message already says both
  assert.deepEqual(byType(folded, 'boss')[0].keys.length, 3); // the boss and its two goals are recorded together
  // A month with no goals has no fight.
  assert.equal(byType(detect(board({ bosses: [{ month: '2026-11-01', state: 'none', goals: [], beaten: 0, total: 0 }] }), { now: NOW }), 'boss').length, 0);
});

test('stored grants are items; a rank item rides on the promotion, a boss drop on the victory, one drop for the team', () => {
  const days = [dayRow('2026-11-17', { band: 3, lp: 91 }), dayRow('2026-11-18', { band: 4, lp: 111, open: true })];
  const b = board({
    players: [player('cleo', { place: 1, band: 4, rating: 111, days }), player('ben', { place: 2 }), player('ada', { place: 3 })],
    bosses: [{ month: '2026-11-01', state: 'live', goals: [{ goal: 'Ship A', state: 'beaten' }], beaten: 1, total: 1, daysLeft: 10 }],
  });
  const grants = [
    { player: 'cleo', item: 'gilded-aegis', week: '2026-11-20', reason: 'Promoted to Gold' },
    ...['cleo', 'ben', 'ada'].map((p) => ({ player: p, item: 'gatekeeper-keyblade', week: '2026-11-20', reason: 'The team beat The Gatekeeper' })),
    { player: 'ben', item: 'no-such-item', week: '2026-11-20', reason: 'x' },
  ];
  const raw = detect(b, { grants, now: NOW });
  assert.equal(byType(raw, 'item').length, 4); // the unknown item is dropped
  const folded = fold(raw);
  assert.equal(byType(folded, 'item').length, 0);
  const promo = byType(folded, 'promotion').at(-1); // Silver on the 17th, then Gold
  assert.equal(promo.unlocks[0].name, 'Gilded Aegis');
  assert.ok(promo.keys.includes('grant:cleo:gilded-aegis'));
  const boss = byType(folded, 'boss')[0];
  assert.deepEqual(boss.drops.map((d) => d.players.map((p) => p.id).sort()), [['ada', 'ben', 'cleo']]);
  // Without the victory in the same pass the drop is still one message for everyone.
  const alone = fold(detect(board(), { grants: grants.slice(1, 4), now: NOW }).filter((i) => i.type === 'item'));
  assert.equal(alone.length, 1);
  assert.equal(alone[0].players.length, 3);
  assert.equal(alone[0].keys.length, 3);
  // A rank item with no promotion in the pass is its own message.
  assert.equal(fold(detect(board(), { grants: [grants[0]], now: NOW }).filter((i) => i.type === 'item')).length, 1);
  assert.equal(itemView('soulreaper').rarity, 'legendary');
});

test('the daily recap is for the game day that just closed, and only when something happened', () => {
  const row = (id, d, extra) => player(id, { ...extra, days: [dayRow('2026-11-16', { lp: 40, band: 1 }), d, dayRow('2026-11-18', { open: true, lp: 50 })] });
  const quiet = board({ players: ['cleo', 'ben', 'ada'].map((id, i) => row(id, dayRow('2026-11-17', { lp: 40, band: 1, close: -2, delta: -2 }), { place: i + 1 })) });
  // the closed day is addDays(openDay, -1) = 2026-11-17
  assert.equal(byType(detect(quiet, { now: NOW }), 'daily').length, 0, 'a close line alone is not news');
  const busy = board({ players: [
    row('cleo', dayRow('2026-11-17', { lp: 46, band: 2, gain: 8.2, close: -2.2, delta: 6, raid: 0 }), { place: 1, band: 2, rating: 50 }),
    row('ben', dayRow('2026-11-17', { lp: 40, band: 1, gain: 0, close: -1.9, delta: -1.9 }), { place: 2 }),
    row('ada', dayRow('2026-11-17', { lp: 30, band: 1, gain: 3, close: -1, delta: 2 }), { place: 3 }),
  ] });
  const [daily] = byType(detect(busy, { now: NOW }), 'daily');
  assert.equal(daily.key, 'daily:2026-11-17');
  assert.deepEqual(daily.mvp, [{ name: 'Cleo', gain: 8.2 }]);
  assert.deepEqual(daily.players.map((p) => p.id), ['cleo', 'ben', 'ada']);
  assert.equal(daily.players[0].from, 'Iron'); // the day before is band 1
  assert.equal(daily.players[0].rankUp, true);
  assert.equal(daily.players[1].from, null);
  // A rank change alone, or a raid win alone, is enough to post.
  const raid = board({ players: ['cleo', 'ben', 'ada'].map((id, i) => row(id, dayRow('2026-11-17', { lp: 150, band: 1, raid: 110, delta: -1, close: -1 }), { place: i + 1 })) });
  assert.equal(byType(detect(raid, { now: NOW }), 'daily').length, 1);
  assert.deepEqual(byType(detect(raid, { now: NOW }), 'daily')[0].mvp, []);
});

test('a season is announced when the board moves on: its end with the winner and legendary, the next one\'s start', () => {
  const one = { number: 1, name: 'Season 1', start: '2026-10-16', end: '2026-12-31' };
  const b = board({
    openDay: '2026-12-28', season: { number: 2, name: 'Season 2', start: '2027-01-01', end: '2027-03-31' },
    players: [player('cleo', { place: 1 }), player('ben', { place: 2 }), player('ada', { place: 3 })],
    seasons: [
      { ...one, live: false, winner: 'Cleo', shame: 'Ada', players: [{ id: 'cleo', rankName: 'Gold', rating: 120, place: 1 }, { id: 'ben', rankName: 'Silver', rating: 90, place: 2 }, { id: 'ada', rankName: 'Iron', rating: 50, place: 3 }] },
      { number: 2, name: 'Season 2', start: '2027-01-01', end: '2027-03-31', live: true, players: [], winner: null, shame: null },
    ],
  });
  const grants = [{ player: 'cleo', item: 'soulreaper', week: '2026-12-25', reason: 'Won Season 1' }];
  const items = detect(b, { grants, now: new Date('2026-12-28T20:00:00Z') });
  const end = byType(items, 'season-end')[0], start = byType(items, 'season-start')[0];
  assert.equal(end.key, 'season-end:1');
  assert.equal(end.theme, 'haunted');
  assert.deepEqual(end.winners.map((w) => w.name), ['Cleo']);
  assert.equal(end.dinner, 'Ada');
  assert.equal(start.key, 'season-start:2');
  assert.equal(start.theme, 'glacier');
  assert.deepEqual(start.bosses.map((x) => x.name), ['The Colossus', 'The Sphinx', 'The Hydra']);
  // the new season's words and boss, even while the calendar is still in December
  assert.equal(contextOf(b, { now: new Date('2026-12-28T20:00:00Z') }).theme, 'glacier');
  assert.equal(contextOf(b, { now: new Date('2026-12-28T20:00:00Z') }).boss.name, 'The Colossus');
  const folded = fold(items);
  assert.equal(byType(folded, 'season-end')[0].legendary[0].name, 'Soulreaper');
  assert.equal(byType(folded, 'item').length, 0);
  assert.ok(types(items).indexOf('season-end') < types(items).indexOf('season-start'));
  // A season nobody scored in has no winner.
  const none = board({ openDay: '2026-12-28', season: { number: 2, name: 'Season 2', start: '2027-01-01', end: '2027-03-31' }, seasons: [{ ...one, live: false, players: [{ id: 'cleo', rankName: 'Wood', rating: 0, place: 1 }] }, { number: 2, live: true, players: [] }] });
  assert.deepEqual(byType(detect(none, { now: NOW }), 'season-end')[0].winners, []);
});

test('the month item names that month\'s boss and how the last one went', () => {
  const b = board({ bosses: [
    { month: '2026-10-01', state: 'done', goals: [], beaten: 3, total: 4 },
    { month: '2026-11-01', state: 'live', goals: [], beaten: 0, total: 5, daysLeft: 12 },
  ] });
  const [month] = byType(detect(b, { now: NOW }), 'month');
  assert.equal(month.key, 'month:2026-11');
  assert.equal(month.boss.name, 'The Gatekeeper');
  assert.equal(month.total, 5);
  assert.deepEqual(month.prev, { boss: { id: 'lich', name: 'The Lich' }, beaten: 3, total: 4 });
});

test('the real demo board goes through detect without surprises', () => {
  const b = demoBoard();
  const now = new Date(`${b.openDay}T12:00:00Z`);
  const items = fold(detect(b, { now }));
  assert.ok(items.length > 10);
  const keys = items.flatMap((i) => i.keys);
  assert.equal(new Set(keys).size, keys.length, 'keys are unique');
  assert.ok(byType(items, 'promotion').length >= 3);
  assert.ok(byType(items, 'event').length > 0);
  assert.ok(items.every((i) => i.at && i.key));
});

test('a teammates\' progress line is not an event message', () => {
  const b = board({ players: [player('cleo', { events: [event('a/b#1', 3), event('a/b#2', -0.4, { kind: 'teammates', title: "Teammates' progress", size: undefined }), event('a/b#2', 0.9)] })] });
  const events = detect(b, { now: NOW }).filter((c) => c.type === 'event');
  assert.deepEqual(events.map((c) => [c.event.kind, c.event.lp]), [['pr', 3], ['pr', 0.9]]);
});
