import test from 'node:test';
import assert from 'node:assert/strict';
import { createPresence } from '../../src/game/presence.js';
import { defaultHome } from '../../src/game/shared/home.js';

const idle = { x: 2, z: 3, yaw: 0, mode: 'idle' };
const join = (place, pose = idle) => ({ type: 'join', place, pose });
const move = ({ lease }, seq, pose = idle) => ({ type: 'move', lease, seq, pose });
const leave = ({ lease }) => ({ type: 'leave', lease });

function room(t, isPlayer = (id) => id === 'ada', readHome) {
  let at = 0;
  const server = createPresence({ now: () => at, isPlayer, readHome });
  t.after(server.close);
  return { ...server, tick(ms) { at += ms; } };
}

test('expiry removes peers at the deadline; reconnect cannot reclaim a superseded tab', async (t) => {
  const { update, tick } = room(t);
  const home = join('home/ada');
  const ada = await update('ada', home);
  const ben = await update('ben', home);
  assert.equal(ben.ownerOnline, true);
  tick(14_999);
  assert.deepEqual((await update('ben', move(ben, 1))).peers, [{ id: 'ada', ...idle }]);
  tick(1);
  const alone = await update('ben', move(ben, 2));
  assert.equal(alone.ownerOnline, false);
  assert.deepEqual(alone.peers, []);
  await assert.rejects(update('ada', move(ada, 1)), { status: 410, code: 'expired' });
  const reconnect = { ...home, resume: ada.lease };
  const back = await update('ada', reconnect);
  assert.notEqual(back.lease, ada.lease);
  assert.deepEqual(back.peers, [{ id: 'ben', ...idle }]);
  await assert.rejects(update('ada', leave(ada)), { code: 'stale_lease' });
  const other = await update('ada', join('village'));
  await assert.rejects(update('ada', { ...home, resume: back.lease }), { code: 'stale_lease' });
  await update('ada', leave(other));
  // Even if the replacing tab has since left, an old background tab must stay superseded.
  await assert.rejects(update('ada', { ...home, resume: back.lease }), { code: 'stale_lease' });
  const restored = await update('ada', { ...join('village'), resume: other.lease });
  assert.deepEqual(restored.peers, []);
});

test('admission is atomic at twelve visitors, reserves the owner, and never charges a replacement twice', async (t) => {
  const { update, tick } = room(t);
  const home = join('home/ada');
  const waiting = await update('visitor12', join('village'));
  const visitors = await Promise.allSettled(Array.from({ length: 13 }, (_, i) => update(`visitor${i}`, home)));
  assert.equal(visitors.filter((v) => v.status === 'fulfilled').length, 12);
  assert.equal(visitors[12].reason.code, 'home_full');
  assert.equal((await update('visitor12', move(waiting, 1))).place, 'village');
  const owner = await update('ada', home);
  assert.equal(owner.peers.length, 12);
  const replacement = await update('visitor0', home);
  assert.equal(replacement.peers.length, 12);
  await assert.rejects(update('visitor0', leave(visitors[0].value)), { code: 'stale_lease' });
  await assert.rejects(update('visitor12', home), { code: 'home_full' });
  await update('visitor0', leave(replacement));
  const admitted = await update('visitor12', home);
  assert.equal(admitted.peers.length, 12);
  tick(15_000);
  assert.deepEqual((await update('visitor13', home)).peers, []);
});

test('a delayed home lookup cannot overwrite a later explicit join', async (t) => {
  let resolve;
  const { update } = room(t, () => new Promise((done) => { resolve = done; }));
  const late = update('ben', join('home/ada'));
  const latest = await update('ben', join('village'));
  resolve(true);
  await assert.rejects(late, { code: 'stale_lease' });
  assert.equal((await update('ben', move(latest, 1))).place, 'village');
});

test('bad intents, poses and sequenced replays neither change the body nor extend its lease', async (t) => {
  const { update, tick } = room(t);
  const home = join('home/ada');
  const ben = await update('ben', home);
  await update('ben', move(ben, 3));
  tick(10_000);
  await assert.rejects(update('ben', null), { code: 'bad_intent' });
  await assert.rejects(update('ben', join('leaderboard')), { code: 'bad_place' });
  await assert.rejects(update('ben', join('home/ada/other')), { code: 'bad_place' });
  await assert.rejects(update('ben', join('home/missing')), { code: 'no_home' });
  await assert.rejects(update('ben', join('village', { ...idle, x: Infinity })), { code: 'bad_pose' });
  for (const bad of [{ x: -65 }, { z: '2' }, { yaw: Infinity }, { x: NaN }, { mode: 'sit' }]) {
    await assert.rejects(update('ben', move(ben, 4, { ...idle, ...bad })), { code: 'bad_pose' });
  }
  for (const seq of [0, -1, 1.5, '1', 2 ** 53]) await assert.rejects(update('ben', move(ben, seq)), { code: 'bad_seq' });
  await assert.rejects(update('ben', move(ben, 2, { ...idle, x: 6 })), { code: 'stale_move' });
  const owner = await update('ada', home);
  assert.deepEqual(owner.peers, [{ id: 'ben', ...idle }]);
  tick(5_000);
  assert.deepEqual((await update('ada', move(owner, 1))).peers, []);
});

test('a far gate and travel beyond the former village square remain shared', async (t) => {
  const { update } = room(t);
  const gate = { ...idle, x: 6006, z: -3 };
  const ben = await update('ben', join('village', gate));
  const ada = await update('ada', join('village', gate));
  assert.deepEqual(ada.peers, [{ id: 'ben', ...gate }]);
  const far = { ...idle, x: -8013, z: 11527 };
  await update('ben', move(ben, 1, far));
  assert.deepEqual((await update('ada', move(ada, 1, far))).peers, [{ id: 'ben', ...far }]);
});

test('all 500 Village members see all 499 other exact ids, not Home occupants or other engines', async (t) => {
  const { update } = room(t);
  await update('ada', join('home/ada'));
  const players = Array.from({ length: 500 }, (_, i) => ({
    id: `north-office_researcher-${i}`, x: i / 4, z: -i / 8, yaw: 0,
    mode: i % 2 ? 'walk' : 'idle', travel: ['boat', 'mount', 'swim'][i % 3],
    ...(i % 10 ? {} : { activity: 'bell-race' }),
  }));
  const leases = [];
  for (const { id, ...pose } of players) leases.push(await update(id, join('village', pose)));
  for (const [i, { id, ...pose }] of players.entries()) {
    const view = await update(id, move(leases[i], 1, pose));
    assert.equal(view.truncated, undefined);
    assert.deepEqual(view.peers, players.filter(p => p.id !== id));
  }
  const second = room(t);
  assert.deepEqual((await second.update('ben', join('village'))).peers, []);
  await assert.rejects(second.update('ben', leave(leases[0])), { code: 'stale_lease' });
});

test('pose fields are validated in their own place, never carried to the other place', async (t) => {
  const { update } = room(t);
  const all = { ...idle, travel: 'boat', level: 7, activity: 'bell-race', score: 90 };
  const ada = await update('ada', join('village', all));
  for (const bad of [{ travel: 'walk' }, { travel: 1 }, { activity: ['bell'] }, { activity: 'x'.repeat(33) }, { activity: 'hey there' }]) {
    await assert.rejects(update('ada', move(ada, 1, { ...idle, ...bad })), { code: 'bad_pose' });
  }
  assert.deepEqual((await update('ben', join('village'))).peers, [{ id: 'ada', ...idle, travel: 'boat', activity: 'bell-race' }]);
  await update('ada', { ...transfer(ada, 1), pose: all });
  await update('ada', { ...move(ada, 2, all), place: 'home/ada' });
  for (const level of [-1, 8, 1.5, '1', null]) {
    await assert.rejects(update('ada', move(ada, 3, { ...idle, level })), { code: 'bad_pose' });
  }
  const ben = await update('ben', join('home/ada'));
  assert.deepEqual(ben.peers, [{ id: 'ada', ...idle, level: 7 }]);
  await update('ada', move(ada, 3, idle));
  assert.deepEqual((await update('ben', move(ben, 1))).peers, [{ id: 'ada', ...idle }]);
});

test('Village roster changes invalidate deltas even when departure and arrival cancel out', async (t) => {
  const { update, tick } = room(t);
  const ben = await update('ben', join('village'));
  const ada = await update('ada', join('village'));
  tick(1000);
  for (let i = 0; i < 50; i++) await update('guest' + i, join('village'));
  const first = await update('cleo', join('village'));
  assert.ok(Number.isSafeInteger(first.revision));
  const poll = (seq, since) => update('cleo', { ...move(first, seq), since });
  await update('ben', leave(ben));
  const dee = await update('dee', join('village'));
  const changed = await poll(1, first.revision);
  assert.equal(changed.peers.length, 52);
  assert.equal(changed.peers.at(-1).id, 'dee');
  await update('dee', transfer(dee, 1));
  assert.deepEqual((await poll(2, changed.revision)).changes, []);
  await update('dee', { ...move(dee, 2), place: 'home/ada' });
  const outside = await poll(3, changed.revision);
  assert.equal(outside.peers.length, 51);
  tick(14_000);
  const expired = await poll(4, outside.revision);
  assert.equal(expired.peers.length, 50);
  await update('ada', { ...join('village'), resume: ada.lease });
  assert.equal((await poll(5, expired.revision)).peers.at(-1).id, 'ada');
});


const transfer = ({ lease }, seq, place = 'home/ada') => ({ type: 'transfer', lease, seq, place, pose: idle });

test('a transfer holds the last visitor slot without moving the body until confirmation', async (t) => {
  const { update } = room(t);
  const home = join('home/ada');
  const street = await update('ben', join('village'));
  const neighbor = await update('cleo', join('village'));
  for (let i = 0; i < 11; i++) await update(`visitor${i}`, home);
  const held = await update('ben', transfer(street, 1));
  assert.equal(held.lease, street.lease);
  assert.equal(held.place, 'home/ada');
  assert.deepEqual((await update('cleo', move(neighbor, 1))).peers, [{ id: 'ben', ...idle }]);
  const owner = await update('ada', home);
  assert.equal(owner.peers.length, 11, 'a reservation is not a visitor');
  await assert.rejects(update('cleo', transfer(neighbor, 2)), { code: 'home_full' });
  await assert.rejects(update('another', home), { code: 'home_full' });
  assert.equal((await update('ben', move(street, 2))).place, 'village', 'old movement cancels admission');
  await assert.rejects(update('ben', { ...move(street, 3), place: 'home/ada' }), { code: 'stale_move' });
  await update('cleo', transfer(neighbor, 3));
  const arrived = await update('cleo', { ...move(neighbor, 4), place: 'home/ada' });
  assert.equal(arrived.peers.length, 12);
  assert.equal(arrived.ownerOnline, true);
  assert.deepEqual((await update('ben', move(street, 4))).peers, []);
});

test('a delayed reservation loses to a newer move, expiry or tab takeover', async (t) => {
  let release;
  const { update, tick } = room(t, () => new Promise((done) => { release = done; }));
  const ben = await update('ben', join('village'));
  const late = update('ben', transfer(ben, 1));
  await update('ben', move(ben, 2));
  release(true);
  await assert.rejects(late, { code: 'stale_move' });
  const expired = update('ben', transfer(ben, 3));
  tick(15_000);
  release(true);
  await assert.rejects(expired, { code: 'expired' });
  const back = await update('ben', { ...join('village'), resume: ben.lease });
  const superseded = update('ben', transfer(back, 1));
  await update('ben', join('village'));
  release(true);
  await assert.rejects(superseded, { code: 'stale_lease' });
});

test('returning before leave arrives may rotate only the exact current lease', async (t) => {
  const { update } = room(t);
  const before = await update('ada', join('village'));
  const after = await update('ada', { ...join('home/ada'), resume: before.lease });
  await assert.rejects(update('ada', leave(before)), { code: 'stale_lease' });
  assert.equal((await update('ada', move(after, 1))).place, 'home/ada');
});

const approach = { ...idle, x: 6.5, z: 3.5 };
const sit = { ...approach, seat: 'armchair#0' };
const seated = { ...sit, x: 7.375, yaw: 3 * Math.PI / 2 };

test('one arrival wins a Home cushion and peers see only its authoritative pose', async (t) => {
  const { update } = room(t);
  const ada = await update('ada', join('home/ada'));
  const ben = await update('ben', join('home/ada'));
  const [winner, other] = await Promise.all([update('ada', move(ada, 1, sit)), update('ben', move(ben, 1, sit))]);
  assert.equal(winner.seat, sit.seat);
  assert.equal(other.seat, null);
  assert.deepEqual(other.peers, [{ id: 'ada', ...seated }]);
  await assert.rejects(update('ada', move(ada, 1)), { code: 'stale_move' });
  assert.deepEqual((await update('ada', move(ada, 2, seated))).peers, [{ id: 'ben', ...approach }]);
  assert.equal((await update('ben', move(ben, 2, sit))).seat, null);
  assert.equal((await update('ada', move(ada, 3, approach))).seat, null);
  assert.equal((await update('ben', move(ben, 3, sit))).seat, sit.seat);
});

test('requesting a cushion requires its Home, approach, idle mode and valid key', async (t) => {
  const { update } = room(t);
  const ada = await update('ada', join('home/ada', seated));
  assert.equal(ada.seat, null);
  const invalid = [{ ...idle, seat: sit.seat }, { ...sit, mode: 'walk' }, { ...sit, seat: 'armchair#1' }, { ...sit, seat: [sit.seat] }];
  for (const [i, pose] of invalid.entries()) assert.equal((await update('ada', move(ada, i + 1, pose))).seat, null);
  const ben = await update('ben', join('home/ada', sit));
  assert.equal(ben.seat, sit.seat);
  assert.equal((await update('cleo', join('home/cleo', sit))).seat, sit.seat);
  const street = await update('ben', join('village', sit));
  assert.ok(!('seat' in street));
  assert.deepEqual((await update('dee', join('village'))).peers, [{ id: 'ben', ...approach }]);
  assert.equal((await update('ada', move(ada, 5, sit))).seat, sit.seat);
});

test('resume from a cushion after expiry rechecks occupancy; leave frees it immediately', async (t) => {
  const { update, tick } = room(t);
  const ada = await update('ada', join('home/ada', sit));
  tick(15_000);
  const back = await update('ada', { ...join('home/ada', seated), resume: ada.lease });
  assert.equal(back.seat, sit.seat);
  tick(15_000);
  const ben = await update('ben', join('home/ada', sit));
  assert.equal(ben.seat, sit.seat);
  const late = await update('ada', { ...join('home/ada', { ...seated, yaw: 0 }), resume: back.lease });
  assert.equal(late.seat, null);
  assert.deepEqual(late.peers, [{ id: 'ben', ...seated }]);
  const view = await update('ben', move(ben, 1, seated));
  assert.deepEqual(view.peers, [{ id: 'ada', ...approach }]);
  await update('ben', leave(ben));
  assert.equal((await update('ada', move(late, 1, sit))).seat, sit.seat);
});

test('a transfer changes seat ownership only on confirmation, without reading the Home per move', async (t) => {
  const reads = [];
  const { update } = room(t, undefined, async (owner) => { reads.push(owner); return null; });
  const ben = await update('ben', join('village'));
  const held = await update('ben', { ...transfer(ben, 1), pose: sit });
  assert.equal(held.seat, null);
  assert.equal((await update('ben', { ...move(ben, 2, sit), place: 'home/ada' })).seat, sit.seat);
  assert.equal((await update('ben', move(ben, 3, seated))).seat, sit.seat);
  assert.deepEqual(reads, ['ada']);
  await update('ben', transfer(ben, 4, 'village'));
  const ada = await update('ada', join('home/ada', sit));
  assert.equal(ada.seat, null);
  await update('ben', { ...move(ben, 5), place: 'village' });
  assert.equal((await update('ada', move(ada, 1, sit))).seat, sit.seat);
});

test('a saved layout, not the starter furniture, decides the available cushions', async (t) => {
  const home = defaultHome();
  home.objects = home.objects.filter((o) => o.uid !== 'armchair');
  const { update } = room(t, undefined, async () => ({ home, version: 1 }));
  const ada = await update('ada', join('home/ada', sit));
  assert.equal(ada.seat, null);
  assert.deepEqual((await update('ben', join('home/ada'))).peers, [{ id: 'ada', ...approach }]);
});


test('a publication beats a delayed read, moves matching sitters and releases only invalid seats', async (t) => {
  let release;
  const delayed = new Promise((resolve) => { release = resolve; });
  const { update, homeChanged } = room(t, undefined, () => delayed);
  const home = defaultHome();
  const arriving = update('ada', join('home/ada', sit));
  homeChanged('ada', { home, version: 2 });
  release({ home: { ...home, objects: [] }, version: 1 });
  const ada = await arriving;
  assert.equal(ada.seat, sit.seat);
  const spare = { ...idle, x: 8.5, z: 6.5, seat: 'chair#0' };
  const ben = await update('ben', join('home/ada', spare));
  assert.equal(ben.seat, spare.seat);
  const moved = structuredClone(home);
  Object.assign(moved.objects.find((o) => o.uid === 'armchair'), { at: [2, 3], rot: 0 });
  homeChanged('ada', { home: moved, version: 3 });
  homeChanged('ada', { home, version: 2 });
  const expected = [{ id: 'ada', ...sit, x: 2.5, z: 3.625 }];
  assert.deepEqual((await update('ben', move(ben, 1, spare))).peers, expected);
  assert.equal((await update('ada', move(ada, 1, seated))).seat, sit.seat);
  assert.deepEqual((await update('ben', move(ben, 2, spare))).peers, expected);
  homeChanged('ada', { home: { ...home, objects: home.objects.filter((o) => o.uid !== 'armchair') }, version: 4 });
  const remaining = await update('ben', move(ben, 3, spare));
  assert.equal(remaining.seat, spare.seat);
  assert.ok(!('seat' in remaining.peers[0]));
  assert.equal((await update('ada', move(ada, 2, sit))).seat, null);
});

test('upstairs seat requires its level, survives resume, and follows saved furniture downstairs', async (t) => {
  const { update, tick, homeChanged } = room(t);
  const upstairs = defaultHome();
  upstairs.spaces[0].level = 2;
  homeChanged('ada', { home: upstairs, version: 1 });
  const ada = await update('ada', join('home/ada', sit));
  assert.equal(ada.seat, null);
  assert.equal((await update('ada', move(ada, 1, { ...sit, level: 2 }))).seat, sit.seat);
  tick(15_000);
  const back = await update('ada', { ...join('home/ada', { ...seated, level: 2 }), resume: ada.lease });
  assert.equal(back.seat, sit.seat);
  const ben = await update('ben', join('home/ada', { ...sit, level: 2 }));
  assert.equal(ben.seat, null);
  assert.deepEqual(ben.peers, [{ id: 'ada', ...seated, level: 2 }]);
  homeChanged('ada', { home: defaultHome(), version: 2 });
  assert.deepEqual((await update('ben', move(ben, 1))).peers, [{ id: 'ada', ...seated }]);
});
