import test from 'node:test';
import assert from 'node:assert/strict';
import { createPresence } from '../src/game/presence.js';
import { defaultHome, validateHome, checkHomeSet } from '../src/game/shared/home.js';
import { FURNITURE } from '../src/game/shared/furniture.js';
import { buildNav } from '../src/game/shared/home-layout.js';
import { stairsOf } from '../src/game/shared/estate.js';
import {
  HALL_CAPACITY, hallKindOf, hallLayout, hallSeats, hallTables, hallMeta,
} from '../src/game/shared/halls.js';

const idle = { x: 7.5, z: 10.5, yaw: 0, mode: 'idle' };
const join = (place, pose = idle) => ({ type: 'join', place, pose });
const move = ({ lease }, seq, pose = idle, extra = {}) => ({ type: 'move', lease, seq, pose, ...extra });
const transfer = ({ lease }, seq, place, pose = idle) => ({ type: 'transfer', lease, seq, place, pose });
const leave = ({ lease }) => ({ type: 'leave', lease });

function makePresence(t, opts = {}) {
  let at = 0;
  const server = createPresence({ now: () => at, isPlayer: (id) => id === 'ada', ...opts });
  t.after(server.close);
  return { ...server, tick(ms) { at += ms; } };
}

test('hallKindOf accepts valid venue IDs and rejects invalid ones', () => {
  assert.equal(hallKindOf('tavern'), 'tavern');
  assert.equal(hallKindOf('tavern-1'), 'tavern');
  assert.equal(hallKindOf('tavern-12'), 'tavern');
  assert.equal(hallKindOf('guild'), 'guild');
  assert.equal(hallKindOf('library'), 'library');
  for (const bad of ['', 'tavern-0', 'tavern-', 'guild-1', 'library-2', 'market', 'forge', 'home/ada', null, 42]) {
    assert.equal(hallKindOf(bad), null, String(bad));
  }
});

test('all shared hall layouts validate cleanly with valid stairs, tables, and reachable seats', () => {
  for (const venueId of ['tavern', 'tavern-1', 'guild', 'library']) {
    const layout = hallLayout(venueId);
    const meta = hallMeta(venueId);
    assert.ok(layout && meta, venueId);
    assert.equal(meta.capacity, 48);

    const validation = validateHome(layout, { allowHallOnly: true });
    assert.equal(validation.ok, true, `${venueId} validation errors: ${JSON.stringify(validation.errors)}`);

    const nav = buildNav(layout);
    const flights = stairsOf(layout);
    if (meta.levels > 1) {
      assert.ok(flights.length >= 1, `${venueId} should have stairs`);
      for (const flight of flights) {
        const { from, to, landingFrom, landingTo } = flight;
        assert.equal(nav.spaceAt(from.level, Math.floor(from.x), Math.floor(from.z))?.id, from.space);
        assert.equal(nav.spaceAt(to.level, Math.floor(to.x), Math.floor(to.z))?.id, to.space);
        assert.equal(nav.free(from.level, Math.floor(landingFrom.x), Math.floor(landingFrom.z)), true, `${venueId} lower stair landing free`);
        assert.equal(nav.free(to.level, Math.floor(landingTo.x), Math.floor(landingTo.z)), true, `${venueId} upper stair landing free`);
        assert.equal(nav.canLand(from.level, landingFrom.x, landingFrom.z), true, `${venueId} lower stair landing walkable`);
        assert.equal(nav.canLand(to.level, landingTo.x, landingTo.z), true, `${venueId} upper stair landing walkable`);
      }
    }

    const seats = hallSeats(venueId);
    const tables = hallTables(venueId);
    assert.ok(tables.length >= 4, `${venueId} has game tables`);
    assert.ok(seats.size >= 10, `${venueId} has sittable seats`);

    for (const table of tables) {
      assert.equal(table.venueId, venueId);
      assert.equal(table.seatKeys.length, table.maxSeats, `${table.tableId} seatKeys count`);
      for (let i = 0; i < table.seatKeys.length; i++) {
        const key = table.seatKeys[i];
        const seat = seats.get(key);
        assert.ok(seat, `${table.tableId} seat ${key} must exist and be reachable`);
        assert.ok(Array.isArray(seat.approach), `${key} must have approach cell`);
        assert.equal(seat.tableId, table.tableId);
        assert.equal(seat.seatIndex, i);
        assert.equal(nav.canLand(seat.level, seat.approach[0] + 0.5, seat.approach[1] + 0.5), true, `${key} approach walkable`);
      }
    }
  }
});

test('hallOnly furniture items are rejected in private player Homes', () => {
  const hallOnlyItems = FURNITURE.filter((f) => f.hallOnly);
  assert.ok(hallOnlyItems.length >= 9);
  for (const item of hallOnlyItems) {
    const home = defaultHome();
    const obj = item.mount === 'wall'
      ? { uid: 'bad-hall', kind: 'furniture', ref: item.id, space: 'main', at: [6, 0], rot: 0, wall: 'n', y: 1 }
      : { uid: 'bad-hall', kind: 'furniture', ref: item.id, space: 'main', at: [2, 2], rot: 0 };
    home.objects.push(obj);
    const v = validateHome(home);
    assert.equal(v.ok, false, `validateHome must reject hallOnly ${item.id}`);
    const save = checkHomeSet(home);
    assert.equal(save.ok, false, `checkHomeSet must reject hallOnly ${item.id}`);
  }
});

test('hall presence enforces 48-player cap, authoritative table seating, levels, and rejects bad hall IDs', async (t) => {
  const { update, tick } = makePresence(t);
  await assert.rejects(update('p0', join('hall/market')), { status: 400, code: 'bad_place' });
  await assert.rejects(update('p0', join('hall/guild-1')), { status: 400, code: 'bad_place' });
  await assert.rejects(update('p0', join('hall/tavern-0')), { status: 400, code: 'bad_place' });

  // Fill tavern to exact 48-player capacity
  const joined = [];
  for (let i = 0; i < HALL_CAPACITY; i++) {
    joined.push(await update(`player${i}`, join('hall/tavern')));
  }
  assert.equal(joined[47].peers.length, 47);

  // 49th player rejected with 409 hall_full (both join and transfer)
  await assert.rejects(update('overflow', join('hall/tavern')), { status: 409, code: 'hall_full' });
  const outsider = await update('overflow', join('village'));
  await assert.rejects(update('overflow', transfer(outsider, 1, 'hall/tavern')), { status: 409, code: 'hall_full' });

  // Existing occupant rejoining does not double-count
  const rejoined = await update('player0', join('hall/tavern'));
  assert.equal(rejoined.peers.length, 47);

  // Authoritative table seating on ground floor and upstairs balcony
  const seats = hallSeats('tavern');
  const tables = hallTables('tavern');
  const groundSeat = seats.get(tables.find((x) => x.level === 0).seatKeys[0]);
  const balconySeat = seats.get(tables.find((x) => x.level === 1).seatKeys[0]);
  assert.ok(groundSeat && balconySeat);

  const [gx, gz] = groundSeat.approach;
  const sat0 = await update('player0', move(rejoined, 1, { x: gx + 0.5, z: gz + 0.5, yaw: 0, mode: 'idle', level: 0, seat: groundSeat.key }));
  assert.equal(sat0.seat, groundSeat.key);

  // Second player cannot steal the occupied table seat
  const stolen = await update('player1', move(joined[1], 1, { x: gx + 0.5, z: gz + 0.5, yaw: 0, mode: 'idle', level: 0, seat: groundSeat.key }));
  assert.equal(stolen.seat, null);

  // Upstairs balcony seat requires level 1
  const [bx, bz] = balconySeat.approach;
  const wrongLevel = await update('player2', move(joined[2], 1, { x: bx + 0.5, z: bz + 0.5, yaw: 0, mode: 'idle', level: 0, seat: balconySeat.key }));
  assert.equal(wrongLevel.seat, null);
  const rightLevel = await update('player2', move(joined[2], 2, { x: bx + 0.5, z: bz + 0.5, yaw: 0, mode: 'idle', level: 1, seat: balconySeat.key }));
  assert.equal(rightLevel.seat, balconySeat.key);

  // Leaving frees capacity and seat immediately
  await update('player0', leave(rejoined));
  const admitted = await update('overflow', join('hall/tavern'));
  assert.equal(admitted.peers.length, 47);
  const claimedAfterLeave = await update('player1', move(joined[1], 2, { x: gx + 0.5, z: gz + 0.5, yaw: 0, mode: 'idle', level: 0, seat: groundSeat.key }));
  assert.equal(claimedAfterLeave.seat, groundSeat.key);

  // Expiry clears room
  tick(15_000);
  const fresh = await update('fresh', join('hall/tavern'));
  assert.deepEqual(fresh.peers, []);
});

test('onLeave hook fires on leave, TTL expiry, and place change (join & transfer)', async (t) => {
  const left = [];
  const { update, tick } = makePresence(t, {
    onLeave(playerId, place) { left.push([playerId, place]); },
  });

  // 1. Explicit leave
  const a = await update('ada', join('hall/tavern'));
  await update('ada', leave(a));
  assert.deepEqual(left, [['ada', 'hall/tavern']]);

  // 2. Place change via join (same-place reconnect does NOT fire onLeave)
  const b1 = await update('ben', join('hall/guild'));
  await update('ben', join('hall/guild'));
  assert.equal(left.length, 1);
  await update('ben', join('hall/library'));
  assert.deepEqual(left.at(-1), ['ben', 'hall/guild']);

  // 3. Place change via transfer + move confirmation
  const c1 = await update('cleo', join('hall/tavern-1'));
  await update('cleo', transfer(c1, 1, 'village'));
  assert.equal(left.length, 2, 'transfer reservation alone does not fire onLeave');
  await update('cleo', move(c1, 2, idle, { place: 'village' }));
  assert.deepEqual(left.at(-1), ['cleo', 'hall/tavern-1']);

  // 4. TTL expiry fires onLeave
  tick(15_000);
  await update('dev', join('village'));
  assert.ok(left.some(([id, pl]) => id === 'ben' && pl === 'hall/library'));
  assert.ok(left.some(([id, pl]) => id === 'cleo' && pl === 'village'));
});
