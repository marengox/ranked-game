// The server doesn't ship artwork. Check its saved-room geometry against the
// actual voxel models, including every cushion and orientation.
import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultHome } from '../src/game/home.js';
import { FURNITURE } from '../src/game/furniture.js';
import { seatsOf } from '../src/home/grid.js';
import { VOXEL } from '../src/voxel/contract.js';
import { homeSeats } from '../../server/src/game/home-seats.js';

test('shared cushions match the chairs, sofas and benches in the room', async () => {
  for (const { id } of FURNITURE.filter(f => f.seat)) {
    const { default: art } = await import('../src/home/art/furniture/' + id + '.js');
    const anchors = art.seats ?? [art.seat];
    for (let rot = 0; rot < 4; rot++) {
      const home = defaultHome();
      home.objects = [{ uid: 'my-seat', kind: 'furniture', ref: id, space: 'main', at: [4, 3], rot }];
      const expected = seatsOf(home, () => anchors, art.voxel ?? VOXEL);
      assert.equal(expected.length, id === 'sofa' || id === 'bench' ? 2 : 1);
      assert.deepEqual([...homeSeats(home).values()], expected, `${id}, rotation ${rot}`);
    }
  }
});

test('a chair with no reachable landing is not claimable', () => {
  const home = defaultHome();
  const chair = home.objects.find(o => o.uid === 'armchair');
  const block = (x, z) => ({ ...chair, uid: `wall-${x}-${z}`, ref: 'chest', at: [x, z] });
  home.objects = [chair, block(6, 3), block(8, 3), block(7, 2), block(7, 4)];
  assert.equal(homeSeats(home).size, 0);
  home.objects.pop();
  assert.deepEqual(homeSeats(home).get('armchair#0').approach, [7, 4]);
});
