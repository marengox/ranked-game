// Model F's player-facing pure parts (src/data/lp-events.js): game days, event labels, event cards, the stepped LP line, the match history.
import test from 'node:test';
import assert from 'node:assert/strict';
import { gameDayOf, dayFraction, kindLabel, eventTitle, eventCards, lpPath, matchDays, signed, isTeammates } from '../src/data/lp-events.js';

test('gameDayOf: a game day runs 16:00 PT to 16:00 PT and is named by the day it closes (PST and PDT)', () => {
  assert.equal(gameDayOf('2026-12-15T23:59:59Z'), '2026-12-15'); // 15:59:59 PST
  assert.equal(gameDayOf('2026-12-16T00:00:00Z'), '2026-12-16'); // 16:00 PST: the next day's
  assert.equal(gameDayOf('2026-10-20T22:59:00Z'), '2026-10-20'); // 15:59 PDT
  assert.equal(gameDayOf('2026-10-20T23:00:00Z'), '2026-10-21');
  assert.equal(gameDayOf('2027-01-01T00:30:00Z'), '2027-01-01', '16:30 PST on Dec 31 is the new year\'s first game day');
  assert.equal(gameDayOf('nope'), null);
});

test('dayFraction: 0 at the 16:00 PT close, a half at 04:00 PT, nearly 1 just before the next close', () => {
  assert.equal(dayFraction('2026-12-16T00:00:00Z'), 0);
  assert.equal(dayFraction('2026-12-15T12:00:00Z'), 0.5);
  assert.ok(dayFraction('2026-12-15T23:59:00Z') > 0.99);
  assert.equal(dayFraction('2026-10-20T11:00:00Z'), 0.5); // 04:00 PDT
});

test('kindLabel: "L PR", "Meeting", "Deal"... whichever way the kind arrives; eventTitle falls back to the ref', () => {
  const cases = [
    [{ kind: 'pr', type: 'L' }, 'L PR'], [{ kind: 'pr_M' }, 'M PR'], [{ kind: 'pr:s' }, 'S PR'], [{ kind: 'pr', size: 'S' }, 'S PR'], [{ kind: 'pr' }, 'PR'],
    [{ kind: 'meeting' }, 'Meeting'], [{ kind: 'reply' }, 'Reply'], [{ kind: 'qualified' }, 'Qualified'], [{ kind: 'deal' }, 'Deal'],
    [{ kind: 'outreach', ref: 'acme.example:deal' }, 'Deal'], [{ kind: 'outreach', stage: 'meeting' }, 'Meeting'], [{ kind: 'raid' }, 'Raid'], [{ kind: 'ship' }, 'Ship'], [{}, 'Task'],
  ];
  for (const [e, label] of cases) assert.equal(kindLabel(e), label, JSON.stringify(e));
  assert.equal(eventTitle({ title: 'Rebuild sync', ref: 'a/b#1' }), 'Rebuild sync');
  assert.equal(eventTitle({ ref: 'a/b#1' }), 'a/b#1');
  assert.equal(eventTitle({ ref: 'acme.example:deal' }), 'acme.example');
});

const T = '2026-12-15'; // the open day; PST: 09:00 PT = 17:00Z
const ev = (h, lp, over = {}) => ({ at: `${T}T${String(h + 8).padStart(2, '0')}:00:00Z`, kind: 'pr_L', ref: `a/b#${h}`, title: `PR ${h}`, lp, ...over });
const bd = (players) => ({ openDay: T, players });

test('eventCards: today\'s unseen events, mine first, only LP; older events are only counted as seen', () => {
  const board = bd([
    { id: 'ben', name: 'Ben', events: [ev(10, 4.2), { ...ev(9, 1.5), at: '2026-12-13T18:00:00Z' }] },
    { id: 'cleo', name: 'Cleo', events: [ev(11, 6.7), ev(9, 5)] },
  ]);
  const { cards, more, all } = eventCards(board, new Set(), { me: 'cleo' });
  assert.deepEqual(cards.map((c) => [c.player, c.lp]), [['cleo', 5], ['cleo', 6.7], ['ben', 4.2]], 'mine first, each player\'s in time order');
  assert.equal(more, 0);
  assert.equal(all.length, 4, 'every event is remembered, shown or not');
  assert.deepEqual(Object.keys(cards[0]).sort(), ['at', 'key', 'kind', 'label', 'lp', 'mine', 'name', 'player', 'title']);
  assert.equal(cards[0].label, 'L PR');
  assert.ok(!JSON.stringify(cards).match(/point/i));
  // seen on this device: no replay
  assert.equal(eventCards(board, new Set(all), { me: 'cleo' }).cards.length, 0);
  assert.deepEqual(eventCards(board, new Set([all[0]]), { me: 'cleo' }).cards.map((c) => c.lp), [5, 6.7]);
  // ?cards=1 shows the seen ones again (today's only: it replays the cards, not the season)
  assert.equal(eventCards(board, new Set(all), { me: 'cleo', force: true }).cards.length, 3);
  // a long stack is capped
  const many = bd([{ id: 'cleo', name: 'Cleo', events: Array.from({ length: 9 }, (_, i) => ev(i + 1, 1)) }]);
  const capped = eventCards(many, new Set(), { me: 'cleo', limit: 5 });
  assert.equal(capped.cards.length, 5); assert.equal(capped.more, 4);
  assert.deepEqual(capped.cards.map((c) => c.title), ['PR 5', 'PR 6', 'PR 7', 'PR 8', 'PR 9'], 'the newest five, oldest first');
  // nothing without events (a board from before Model F)
  assert.deepEqual(eventCards(bd([{ id: 'cleo', name: 'Cleo' }])).cards, []);
});

const rows = [
  { day: '2026-12-13', lp: 100 },
  { day: '2026-12-14', lp: 100, gain: 0, close: 0 },
  { day: T, lp: 100 + 6.7 + 5 - 12, gain: 11.7, close: -12 }, // a full day: 6.7 + 5 on the events, then 12 back at the close
];
test('lpPath: flat between lines, a step at each event and at the close, the day ends on its LP; a day whose events do not add up is a straight line', () => {
  const events = [ev(10, 6.7), ev(14, 5)]; // 10:00 and 14:00 PT of the game day that opened at 16:00 the day before
  const path = lpPath(rows, events, { offset: 10 });
  assert.deepEqual(path.slice(0, 2), [[10, 100], [11, 100]], 'a quiet day with no events: a straight line from the day before');
  const day = path.filter(([x]) => x > 11 && x <= 12);
  assert.equal(path.at(-1)[0], 12); assert.ok(Math.abs(path.at(-1)[1] - 99.7) < 1e-9, 'ends on the day\'s LP');
  const steps = day.map((p, i) => [i ? day[i - 1] : [11, 100], p]).filter(([a, b]) => a[0] === b[0] && a[1] !== b[1]);
  assert.equal(steps.length, 3, 'two events and the close');
  assert.ok(Math.abs(steps[0][1][1] - steps[0][0][1] - 6.7) < 1e-9 && Math.abs(steps[1][1][1] - steps[1][0][1] - 5) < 1e-9, 'by the event\'s LP');
  assert.ok(Math.abs(steps[2][1][1] - steps[2][0][1] + 12) < 1e-9 && steps[2][0][0] === 12, 'the close line, at the cutoff');
  for (let i = 1; i < path.length; i++) assert.ok(path[i][0] >= path[i - 1][0], 'x never goes back');
  // 10:00 PT is 18 h after the 16:00 close: the line is flat until then, so the first step starts from the day before's 100
  const first = day.find((p) => Math.abs(p[0] - (11 + 18 / 24)) < 1e-9);
  assert.equal(first[1], 100, String(first));
  // a step can go down: an event line that lost LP
  const down = lpPath([{ day: '2026-12-14', lp: 10 }, { day: T, lp: 7, gain: -3, close: 0 }], [ev(10, -3)], {});
  assert.deepEqual(down.filter(([x]) => x === 18 / 24).map(([, v]) => v), [10, 7]);
  // events that do not make up the day's lines (only recent ones listed): joined straight
  const partial = lpPath(rows, [ev(14, 5)], { offset: 10 });
  assert.deepEqual(partial.slice(-2), [[11, 100], [12, 99.7]]);
  // an unfinished day ends at "now", not at its close
  const now = lpPath(rows, events, { offset: 10, until: `${T}T20:00:00Z` }); // 12:00 PT: 20 of 24 hours
  assert.ok(Math.abs(now.at(-1)[0] - (11 + 20 / 24)) < 1e-9);
  // the line never goes below 0
  const low = lpPath([{ day: '2026-12-14', lp: 2 }, { day: T, lp: 0, gain: -2, close: 0 }], [ev(10, -5)], {});
  assert.ok(low.every(([, v]) => v >= 0));
});

test('matchDays: newest first, each day\'s event lines, close line and net with its events; days without a list say so', () => {
  const player = { days: rows.map((r) => ({ ...r, change: r.gain === undefined ? 0 : r.gain + r.close })), events: [ev(10, 6.7), ev(14, 5)] };
  const days = matchDays(player, { openDay: T });
  assert.deepEqual(days.map((d) => d.day), [T, '2026-12-14', '2026-12-13']);
  const today = days[0];
  assert.equal(today.today, true);
  assert.equal(today.gain, 11.7); assert.equal(today.close, -12); assert.ok(Math.abs(today.net + 0.3) < 1e-9);
  assert.ok(!('slip' in today), 'no slip line');
  assert.deepEqual(today.events.map((e) => [e.label, e.title, e.lp]), [['L PR', 'PR 14', 5], ['L PR', 'PR 10', 6.7]], 'newest first');
  assert.equal(today.listed, true);
  assert.equal(days[1].gain, 0); assert.equal(days[1].listed, true, 'a day with no lines has nothing to list');
  assert.equal(days[2].gain, null, 'the first day has no lines');
  assert.equal(matchDays({ ...player, events: [] }, { openDay: T })[0].listed, false, 'event lines but no events on the board');
  assert.deepEqual([signed(-0.04), signed(0), signed(6.74), signed(-1), signed(2)], ['−0.04', '±0.0', '+6.7', '−1.0', '+2.0'], 'one decimal at/above 1 LP; two decimals under 1 LP');
  assert.deepEqual([signed(0.041), signed(0.004), signed(0.055), signed(0.996)], ['+0.04', '±0.0', '+0.06', '+1.0'], 'smooth two-decimal precision under 1 LP avoids a 0.05→0.1 cliff');
});

test('kindLabel on the backend\'s own events: kind "pr" + size, kind "outreach" + stage', () => {
  assert.equal(kindLabel({ kind: 'pr', size: 'L', ref: 'a/b#1', lp: 6.7 }), 'L PR');
  assert.equal(kindLabel({ kind: 'pr', size: 'S' }), 'S PR');
  assert.equal(kindLabel({ kind: 'outreach', stage: 'deal', ref: 'x.example:deal' }), 'Deal');
  assert.equal(kindLabel({ kind: 'outreach', stage: 'qualified' }), 'Qualified');
  assert.equal(kindLabel({ kind: 'override', size: 'M' }), 'M PR');
});

test('lpPath: the close line and then a raid win step at the close; the open day ends at its latest event (no clock needed)', () => {
  const days = [
    { day: '2026-12-10', lp: 100 },
    { day: '2026-12-11', lp: 100 - 12 + 110, gain: 0, close: -12, delta: -12, raid: 110 },
    { day: '2026-12-12', lp: 198, gain: 0, close: 0, delta: 0, raid: 0, open: true },
  ];
  const path = lpPath(days, [], { offset: 0 });
  assert.deepEqual(path.filter((p) => p[0] === 1).map((p) => p[1]), [88, 198], 'the close takes the day to 88, then the raid steps it to 198');
  assert.deepEqual(path.at(-1), [2, 198], 'an open day with nothing yet: flat');
  // an event 2 h into the open day (18:00 PT the evening before) is where the open day ends
  const open = { ...days[2], gain: 2, delta: 2, lp: 200 };
  const withEvent = lpPath([days[0], days[1], open], [{ at: '2026-12-12T02:00:00Z', kind: 'pr', size: 'M', ref: 'x#1', lp: 2 }], { offset: 0 });
  assert.deepEqual(withEvent.filter((p) => p[0] === 1 + 2 / 24).map((p) => p[1]), [198, 200]);
  assert.deepEqual(withEvent.at(-1), [1 + 2 / 24, 200]);
});

test('a teammates\' progress line: listed with the events as "Teammates", in the LP line, never a card', () => {
  const drift = (h, lp) => ({ at: `${T}T${String(h + 8).padStart(2, '0')}:00:00Z`, kind: 'teammates', ref: `a/b#${h}`, title: "Teammates' progress", lp });
  assert.equal(kindLabel({ kind: 'teammates' }), 'Teammates');
  assert.equal(isTeammates({ kind: 'teammates' }), true);
  assert.equal(isTeammates({ kind: 'pr' }), false);
  // ada worked at 10:00; teammates then caught up, and at 14:00 the drop is its own line right before her event's
  const events = [ev(10, 6.7), drift(14, -1.2), ev(14, 0.8)];
  const day = { day: T, lp: 100 + 6.7 - 1.2 + 0.8 - 3, gain: 7.5, drift: -1.2, close: -3, delta: 7.5 - 1.2 - 3 };
  const [today] = matchDays({ days: [{ day: '2026-12-14', lp: 100 }, day], events }, { openDay: T });
  assert.equal(today.drift, -1.2);
  assert.equal(today.listed, true, 'the task lines still add up to the tasks total');
  assert.deepEqual(today.events.map((e) => [e.label, e.title, e.lp]), [['L PR', 'PR 14', 0.8], ['Teammates', "Teammates' progress", -1.2], ['L PR', 'PR 10', 6.7]], 'newest first: the line right below its event');
  // the board lists newest first (the event, then its teammates' line): the LP line still takes teammates' progress first
  const reversed = lpPath([{ day: '2026-12-14', lp: 100 }, day], [...events].reverse(), {});
  assert.deepEqual(reversed, lpPath([{ day: '2026-12-14', lp: 100 }, day], events, {}));
  assert.equal(matchDays({ days: [{ day: '2026-12-14', lp: 100 }, { ...day, drift: undefined }], events: [ev(10, 6.7)] })[0].drift, 0, 'a board without the lines');
  // the LP line steps down by teammates' progress, then up by the event, at 14:00
  const path = lpPath([{ day: '2026-12-14', lp: 100 }, day], events, {});
  const at14 = path.filter(([x]) => Math.abs(x - 22 / 24) < 1e-9).map(([, v]) => Math.round(v * 10) / 10);
  assert.deepEqual(at14, [106.7, 105.5, 106.3]);
  assert.ok(Math.abs(path.at(-1)[1] - day.lp) < 1e-9);
  // cards are for work: a teammates' progress line never flashes one
  const { cards, all } = eventCards(bd([{ id: 'ada', name: 'Ada', events }]), new Set(), { me: 'ada' });
  assert.deepEqual(cards.map((c) => c.label), ['L PR', 'L PR']);
  assert.equal(all.length, 2);
});
