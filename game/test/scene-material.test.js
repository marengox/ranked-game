import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { prepareMaterials, createBoost, setLift, createVoxelBoss, createPlaceholderBoss, createPlaceholderHero } from '../src/scene/voxels.js';
import { readdirSync } from 'node:fs';
import { BOSSES } from '../src/game/world.js';

const SHADER = () => ({ uniforms: {}, fragmentShader: '#include <common>\n#include <emissivemap_fragment>\n#include <opaque_fragment>' });

test('prepareMaterials adds the lift and boost as shader terms and never writes the models\' own emissive or colour', () => {
  const lit = new THREE.MeshLambertMaterial({ color: 0x336699, emissive: new THREE.Color(0.2, 0.1, 0.05) });
  const unlit = new THREE.MeshBasicMaterial({ color: 0xffeeaa });
  const hull = new THREE.MeshBasicMaterial({ side: THREE.BackSide });
  const root = new THREE.Group(), a = new THREE.Mesh(new THREE.BoxGeometry(), lit), b = new THREE.Mesh(new THREE.BoxGeometry(), unlit), h = new THREE.Mesh(new THREE.BoxGeometry(), hull);
  h.name = 'outline'; a.add(h); root.add(a, b);
  const boost = createBoost();
  prepareMaterials(root, boost);
  boost.value = 0.5; setLift(0.3);
  assert.equal(lit.emissive.r, 0.2);
  assert.equal(unlit.color.getHex(), 0xffeeaa);
  assert.equal(hull.onBeforeCompile.toString().includes('uBoost'), false, 'outline hulls are not patched');
  const s1 = SHADER(), s2 = SHADER();
  lit.onBeforeCompile(s1); unlit.onBeforeCompile(s2);
  assert.ok(s1.fragmentShader.includes('totalEmissiveRadiance += diffuseColor.rgb * uLift'), 'lit: lift as an emissive term');
  assert.ok(s1.fragmentShader.includes('uBoost'), 'lit: boost');
  assert.ok(!s2.fragmentShader.includes('uLift;') || !s2.fragmentShader.includes('diffuseColor.rgb * uLift'), 'unlit: no lift');
  assert.ok(s2.fragmentShader.includes('outgoingLight += vec3(uBoost)'), 'unlit: boost');
  assert.equal(s1.uniforms.uBoost, boost, 'the model\'s boost uniform is shared');
  assert.notEqual(lit.customProgramCacheKey(), unlit.customProgramCacheKey());
});

test('every boss builds all its states; the scene boost leaves their materials alone; draw budget holds', async () => {
  // (the registry uses vite's import.meta.glob, so the modules are read from the folder here)
  const ids = readdirSync(new URL('../src/voxel/bosses/', import.meta.url)).filter((f) => f.endsWith('.js') && f !== 'index.js').map((f) => f.slice(0, -3));
  for (const b of BOSSES) assert.ok(ids.includes(b.id), 'a voxel module for ' + b.id);
  for (const id of ids) {
    const mod = (await import('../src/voxel/bosses/' + id + '.js')).default;
    const boss = createVoxelBoss(mod);
    for (const n of [3, 2, 1, 0]) {
      boss.show(n);
      boss.pose({ clip: 'idle', t: 0.3, k: 0 });
      const before = [];
      boss.root.traverse((o) => { if (o.material?.emissive) before.push([o.material, o.material.emissive.getHex()]); });
      boss.glow(0.5);
      for (const [m, hex] of before) assert.equal(m.emissive.getHex(), hex, id + ': scene glow must not write emissive');
      let tris = 0;
      boss.root.traverse((o) => { if (!o.isMesh) return; for (let p = o; p; p = p.parent) if (!p.visible) return; tris += (o.geometry.index?.count ?? 0) / 3; });
      assert.ok(tris < 24000, id + ' state ' + n + ' draws ' + tris + ' triangles (budget ~20k, hard limit 24k)');
      assert.ok(boss.view.height > 0.5 && boss.view.width > 0.5, id + ' has a size');
    }
    boss.glow(0);
    boss.dispose();
  }
});

test('placeholders stand in for a model that cannot be built and have the same interface', () => {
  const hero = createPlaceholderHero('#8664e2');
  assert.ok(hero.root.children.length >= 3);
  hero.dispose();
  const boss = createPlaceholderBoss('x');
  assert.ok(boss.width > 1 && boss.height > 1 && boss.view.box.max.y > 0);
  boss.show(1); boss.pose({}); boss.glow(0.2); boss.setOutlineColor('#fff'); boss.dispose();
});
