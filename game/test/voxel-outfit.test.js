import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { defaultAppearance } from '../src/game/appearance.js';
import { createCharacter } from '../src/voxel/character.js';
import * as body from '../src/voxel/body/index.js';
import tunic from '../src/voxel/items/rag-tunic.js';
import stick from '../src/voxel/items/rag-stick.js';
import cloak from '../src/voxel/items/dragonwing-cloak.js';
import hood from '../src/voxel/items/gravelight-hood.js';
import { meshStats } from '../src/voxel/engine.js';

function renderState(character) {
  character.root.updateMatrixWorld(true);
  const meshes = [];
  character.root.traverse(o => {
    if (!o.isMesh) return;
    const attrs = Object.fromEntries(Object.entries(o.geometry.attributes).map(([k, attr]) => [k, attr.array]));
    meshes.push([o.name, o.visible, o.matrixWorld.elements.slice(), o.geometry.index.array, attrs]);
  });
  return meshes;
}

test('transferred outfits restore full geometry, outlines, blinks, gear and motion without recomposing or meshing', async t => {
  const { bakeOutfit } = await import('../src/voxel/rig/outfit.js');
  const itemArt = id => [tunic, stick, cloak, hood].find(art => art.id === id);
  const player = 'cleo', appearance = { ...defaultAppearance(player), skin: 's9', hair: 'ponytail' };
  for (const head of [null, hood.id]) {
    const loadout = { torso: tunic.id, mainHand: stick.id, back: cloak.id, head };
    const options = { player, appearance, loadout, itemArt, body, reducedMotion: false };
    const original = createCharacter({ THREE, ...options });
    const job = bakeOutfit(options);
    const outfit = structuredClone(job.outfit, { transfer: job.transfer });
    assert.ok(job.transfer.length > 0 && job.transfer.every(b => b.byteLength === 0));
    const before = meshStats();
    let rebuilt = false;
    const restored = createCharacter({
      THREE, ...options, outfit,
      body: { ...body, baseGrids() { rebuilt = true; return body.baseGrids(appearance); } },
    });
    t.after(() => { original.dispose(); restored.dispose(); });
    assert.equal(rebuilt, false);
    assert.deepEqual(meshStats(), before);
    assert.deepEqual(restored.bounds(), original.bounds());
    assert.deepEqual(restored.appearance(), original.appearance());
    assert.deepEqual(renderState(restored), renderState(original));
    for (const ch of [original, restored]) {
      await ch.play('walk', { speed: 3.4 });
      ch.update(0.54);
    }
    assert.deepEqual(renderState(restored), renderState(original));
  }
});
