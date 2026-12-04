// PTO days: a per-player, per-game-day flag in the store. A player sets it for the open game day or a later one (a closed
// day never changes); the calendar's out-of-office sync sets and clears its own days without overriding the player. On a
// PTO day the board gives the player no match: no LP change, and the roster's median leaves them out.
import test from 'node:test';
import assert from 'node:assert/strict';
import { testStore } from './helpers.js';
import { readBoard, readCareer } from '../../src/engine/view.js';

// Wednesday 2026-11-18, 12:00 in Los Angeles: the game day 2026-11-18 is open until 16:00.
const NOON = '2026-11-18T20:00:00Z';
const days = (rows) => rows.map((r) => [r.player, r.day, r.source]);

test('a player marks and unmarks PTO for the open day and later ones, never a closed day', async (t) => {
  const { store, clock } = await testStore(t, NOON);
  await store.markPto({ player: 'ben', day: '2026-11-18', by: 'ben' });
  await store.markPto({ player: 'ben', day: '2026-11-23', by: 'ben' });
  await store.markPto({ player: 'ben', day: '2026-11-23', by: 'ben' }); // idempotent
  await store.markPto({ player: 'ada', day: '2026-11-20', by: 'ada' });
  assert.deepEqual(days(await store.ptoDays()), [['ben', '2026-11-18', 'player'], ['ada', '2026-11-20', 'player'], ['ben', '2026-11-23', 'player']]);
  assert.deepEqual(days(await store.ptoDays({ player: 'ben', from: '2026-11-19' })), [['ben', '2026-11-23', 'player']]);
  await assert.rejects(store.markPto({ player: 'ben', day: '2026-11-17', by: 'ben' }), (e) => e.status === 400, 'yesterday is closed');
  await store.unmarkPto({ player: 'ben', day: '2026-11-23', by: 'ben' });
  assert.deepEqual(days(await store.ptoDays({ player: 'ben' })), [['ben', '2026-11-18', 'player']]);
  // After the close, the day is over: it can no longer be unmarked.
  clock.at = new Date('2026-11-19T01:00:00Z');
  await assert.rejects(store.unmarkPto({ player: 'ben', day: '2026-11-18', by: 'ben' }), (e) => e.status === 400);
  assert.deepEqual(days(await store.ptoDays({ player: 'ben' })), [['ben', '2026-11-18', 'player']]);
});

test('the calendar sync sets and clears only its own days, from the open day on; the player has the last word', async (t) => {
  const { store } = await testStore(t, NOON);
  await store.markPto({ player: 'ada', day: '2026-11-20', by: 'ada' });
  await store.syncCalendarPto({ player: 'ada', from: '2026-11-18', to: '2026-11-30', days: ['2026-11-19', '2026-11-20', '2026-11-24'] });
  assert.deepEqual(days(await store.ptoDays({ player: 'ada' })), [['ada', '2026-11-19', 'calendar'], ['ada', '2026-11-20', 'player'], ['ada', '2026-11-24', 'calendar']]);
  // The player is in the office after all on the 24th: the next sync does not put it back.
  await store.unmarkPto({ player: 'ada', day: '2026-11-24', by: 'ada' });
  await store.syncCalendarPto({ player: 'ada', from: '2026-11-18', to: '2026-11-30', days: ['2026-11-19', '2026-11-20', '2026-11-24'] });
  assert.deepEqual(days(await store.ptoDays({ player: 'ada' })), [['ada', '2026-11-19', 'calendar'], ['ada', '2026-11-20', 'player']]);
  // The out-of-office event is deleted: its days clear, the player's own day stays.
  await store.syncCalendarPto({ player: 'ada', from: '2026-11-18', to: '2026-11-30', days: [] });
  assert.deepEqual(days(await store.ptoDays({ player: 'ada' })), [['ada', '2026-11-20', 'player']]);
  await assert.rejects(store.syncCalendarPto({ player: 'ada', from: '2026-11-17', to: '2026-11-30', days: [] }), (e) => e.status === 400, 'never a closed day');
});

test('on a PTO day the player has no match: no LP change, and the median leaves them out', async (t) => {
  const { store, clock } = await testStore(t, '2026-11-17T19:00:00Z');
  const award = (player, at, points, ref) => store.award({ player, eventAt: new Date(at), points, kind: 'pr', ref });
  await award('cleo', '2026-11-17T18:00:00Z', 30, 'example/app#1');
  clock.at = new Date(NOON);
  await award('ada', '2026-11-18T17:00:00Z', 2, 'example/app#2');
  await award('ben', '2026-11-18T17:30:00Z', 8, 'example/app#3');
  await award('cleo', '2026-11-18T18:00:00Z', 30, 'example/app#4');
  await store.markPto({ player: 'cleo', day: '2026-11-18', by: 'cleo' });
  const after = new Date('2026-11-19T01:00:00Z'); // the 18th has closed
  const { players } = await readCareer(store, after);
  const day = (id, d) => players.find((p) => p.id === id).days.find((x) => x.day === d);
  assert.equal(day('ada', '2026-11-18').median, 5, 'the median of Ada and Ben only (2 and 8)');
  const [before, pto] = [day('cleo', '2026-11-17'), day('cleo', '2026-11-18')];
  assert.ok(before.lp > 0);
  assert.deepEqual([pto.away, pto.delta, pto.lp], [true, 0, before.lp]);
  assert.equal(day('ada', '2026-11-18').away, false);
  // The board says it was a PTO day, and nothing else about it.
  const board = await readBoard(store, after);
  const cleo = board.players.find((p) => p.id === 'cleo');
  assert.equal(cleo.days.find((d) => d.day === '2026-11-18').away, true);
  assert.equal('away' in board.players.find((p) => p.id === 'ada').days.find((d) => d.day === '2026-11-18'), false);
});
