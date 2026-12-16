import test from 'node:test';
import assert from 'node:assert/strict';
import { playerRoute } from '../src/home/route.js';

const players = [{ id: 'ada_l' }, { id: 'grace-2' }];

test('Village opens at the square or at a rostered player’s gate', () => {
  assert.deepEqual(playerRoute('#village', []), { kind: 'village', id: null, tab: null });
  assert.deepEqual(playerRoute('#Village/ADA_L', players), { kind: 'village', id: 'ada_l', tab: null });
  assert.deepEqual(playerRoute('#village/grace-2', players), { kind: 'village', id: 'grace-2', tab: null });
});

test('Village rejects unknown gates, coordinates, tabs and malformed routes', () => {
  for (const hash of ['', '#other', '#village/', '#village/unknown', '#village/1/2', '#village/ada_l/work', '#village/ada%5fl']) {
    assert.equal(playerRoute(hash, players), null, hash);
  }
});
