// Staircase art registry (src/home/art/stairs/index.js): every family bakes through buildStairArt into a Group with the
// engine contract (name, userData, stair tag on every mesh), shares geometry per key, and stays inside its footprint.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildStairArt, stairArtIds, stairArt, disposeStairArt } from '../src/home/art/stairs/index.js';

const SPECS = [
  { kind: 'ladder' }, { kind: 'spiral' },
  ...[1, 2].flatMap((width) => [3, 4, 5].map((length) => ({ kind: width === 1 ? 'straight-1xN' : 'straight-2xN', length }))),
  { kind: 'straight', width: 2, length: 4 },
  { kind: 'l-shaped', turn: 'left' }, { kind: 'l-shaped', turn: 'right', finish: 'library' },
  { kind: 'grand-winding' },
];
const EXIT = { ladder: '+z', spiral: '+z', 'straight-1xN': '-z', 'straight-2xN': '-z', straight: '-z', 'grand-winding': '-z' };

test('every family is registered', () => {
  for (const id of ['ladder', 'spiral', 'straight', 'straight-1xN', 'straight-2xN', 'l-shaped', 'grand-winding']) assert.ok(stairArt(id), id);
  assert.ok(stairArtIds().length >= 7);
  assert.throws(() => buildStairArt(THREE, { kind: 'escalator' }));
});

test('buildStairArt returns a tagged, centred group for up and down, inside the footprint', () => {
  for (const base of SPECS) for (const up of [true, false]) {
    const flight = { from: { level: up ? 0 : 1 }, to: { level: up ? 1 : 0 } };
    const g = buildStairArt(THREE, { ...base, flight });
    const label = JSON.stringify(base) + (up ? ' up' : ' down');
    assert.equal(g.name, up ? 'stairs:up' : 'stairs:down', label);
    const { footprint, entry, exit, path } = g.userData;
    assert.equal(entry, '+z', label);
    const want = base.kind === 'l-shaped' ? (base.turn === 'right' ? '+x' : '-x') : EXIT[base.kind];
    assert.equal(exit, want, label);
    assert.ok(Array.isArray(path) && path.length >= 2 && path.at(-1)[1] === 96, label + ' path');
    let meshes = 0;
    g.traverse((o) => { if (o.isMesh) { meshes++; assert.equal(o.userData.stair, flight, label); } });
    assert.ok(meshes >= 1);
    const box = new THREE.Box3().setFromObject(g), [w, d] = footprint, e = 1e-6;
    assert.ok(box.min.x >= -w / 2 - e && box.max.x <= w / 2 + e, label + ' x');
    assert.ok(box.min.z >= -d / 2 - e && box.max.z <= d / 2 + e, label + ' z');
    assert.ok(box.min.y >= -e && box.max.y <= (up ? 3 : 28 / 32) + e, label + ' y ' + box.max.y);
  }
});

test('geometry is baked once per key and shared between placements', () => {
  const a = buildStairArt(THREE, { kind: 'spiral', up: true }), b = buildStairArt(THREE, { kind: 'spiral', up: true });
  assert.equal(a.children[0].geometry, b.children[0].geometry);
  const c = buildStairArt(THREE, { kind: 'spiral', up: false });
  assert.notEqual(a.children[0].geometry, c.children[0].geometry);
  disposeStairArt();
});
