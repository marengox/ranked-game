import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Grid3, fill, Box, Ell, Cap, get, set, merge, mirrorX, clone, meshData, meshStats, hexRamp, AND, OR, NOT, toGeometry, toMesh, outline, count, paint, RAMPS, DEFAULTS } from '../src/voxel/engine.js';

const tris = (m) => m.indices.length / 3;
const quads = (m) => m.positions.length / 12;
const srgbToLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const rgb = (hex) => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };

// A blobby test model: two ellipsoids, a box with a notch, a limb and some single-voxel details, three materials.
function blob(w = 24, h = 22, d = 22) {
  const g = Grid3(w, h, d);
  fill(g, 'skin', Ell(12, 8, 11, 8, 7, 7));
  fill(g, 'robe', Box(4, 0, 4, 20, 8, 18));
  fill(g, 'robe', (x, y, z) => x > 9 && x < 13 && y > 5 && y < 8 && z > 8 && z < 12 ? false : false);
  fill(g, 0, Box(9, 4, 12, 13, 8, 18));
  fill(g, 'iron', Cap([3, 20, 11], [20, 12, 11], 1.6));
  paint(g, [[12, 10, 15, '#ff0000'], [13, 10, 15, '#ff0000'], [12, 11, 15, '#2a1a30'], [5, 9, 7, 'gold']]);
  return g;
}

// Every corner colour of every unit face, from a mesh (greedy quads are expanded by bilinear interpolation).
// Key: normal, cell min corner, corner. Meshes must be built with scale 1, origin 0, eps 0.
function cornerColours(m) {
  const out = new Map(), P = m.positions, N = m.normals, C = m.colors;
  for (let q = 0; q < P.length / 12; q++) {
    const v = [0, 1, 2, 3].map((k) => { const i = (q * 4 + k) * 3; return { p: [P[i], P[i + 1], P[i + 2]], c: [C[i], C[i + 1], C[i + 2]] }; });
    const n = [N[q * 12], N[q * 12 + 1], N[q * 12 + 2]], a = n.findIndex((x) => x !== 0);
    const lo = [0, 1, 2].map((i) => Math.min(...v.map((x) => x.p[i]))), hi = [0, 1, 2].map((i) => Math.max(...v.map((x) => x.p[i])));
    const [u, w] = [0, 1, 2].filter((i) => i !== a);
    const at = (pu, pw) => { // colour at a lattice point of the quad, bilinear in its rectangle
      const s = (pu - lo[u]) / (hi[u] - lo[u]), t = (pw - lo[w]) / (hi[w] - lo[w]);
      const corner = (cu, cw) => v.find((x) => x.p[u] === (cu ? hi[u] : lo[u]) && x.p[w] === (cw ? hi[w] : lo[w])).c;
      return [0, 1, 2].map((k) => corner(0, 0)[k] * (1 - s) * (1 - t) + corner(1, 0)[k] * s * (1 - t) + corner(0, 1)[k] * (1 - s) * t + corner(1, 1)[k] * s * t);
    };
    for (let cu = lo[u]; cu < hi[u]; cu++) for (let cw = lo[w]; cw < hi[w]; cw++) for (const [du, dw] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      const cell = [0, 0, 0]; cell[a] = lo[a]; cell[u] = cu; cell[w] = cw;
      const key = n.join(',') + '|' + cell.join(',') + '|' + du + dw;
      assert.ok(!out.has(key), 'a unit face is covered twice: ' + key);
      out.set(key, at(cu + du, cw + dw));
    }
  }
  return out;
}

test('a single voxel meshes to 6 faces; two touching voxels share a merged side', () => {
  const g = Grid3(3, 3, 3); paint(g, [[1, 1, 1, 'skin']]);
  assert.equal(quads(meshData(g)), 6);
  paint(g, [[2, 1, 1, 'skin']]);
  assert.equal(quads(meshData(g, { greedy: false })), 10);
  assert.equal(quads(meshData(g)), 6); // greedy: 1x2 box is 6 quads
});

test('greedy meshing: a solid box is 6 quads, and the output shape is kept', () => {
  const g = fill(Grid3(10, 10, 10), 'stone', Box(0, 0, 0, 10, 10, 10));
  const m = meshData(g);
  assert.equal(quads(m), 6); assert.equal(tris(m), 12);
  for (const k of ['positions', 'normals', 'colors', 'indices', 'outline']) assert.ok(Array.isArray(m[k]), k);
  assert.equal(m.normals.length, m.positions.length); assert.equal(m.colors.length, m.positions.length);
  assert.deepEqual(meshStats(), { quads: 6, triangles: 12, voxels: 1000 });
});

test('parity: greedy covers exactly the faces the naive mesher does, with the same corner colours (AO on and off)', () => {
  const g = blob();
  for (const ao of [true, false]) for (const linear of [true, false]) {
    const o = { scale: 1, origin: [0, 0, 0], eps: 0, ao, linear };
    const naive = meshData(g, { ...o, greedy: false }), greedy = meshData(g, o);
    assert.ok(tris(greedy) < tris(naive) * (ao ? 0.75 : 0.5), 'fewer triangles: ' + tris(greedy) + ' vs ' + tris(naive));
    const a = cornerColours(naive), b = cornerColours(greedy);
    assert.equal(a.size, b.size);
    for (const [k, c] of a) { const e = b.get(k); assert.ok(e, 'missing ' + k); c.forEach((x, i) => assert.ok(Math.abs(x - e[i]) < 1e-5, k)); }
  }
});

test('every triangle winds counter-clockwise around its stored normal, in both meshers', () => {
  const g = blob();
  for (const greedy of [true, false]) {
    const m = meshData(g, { greedy, scale: 1 }), P = m.positions;
    for (let t = 0; t < m.indices.length; t += 3) {
      const [a, b, c] = [m.indices[t], m.indices[t + 1], m.indices[t + 2]].map((i) => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]);
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], s = m.normals.slice(m.indices[t] * 3, m.indices[t] * 3 + 3);
      assert.ok(n[0] * s[0] + n[1] * s[1] + n[2] * s[2] > 0);
    }
  }
});

test('ambient occlusion: a crease darkens the vertices next to the wall, flat ground stays bright and still merges', () => {
  const g = fill(Grid3(5, 3, 5), 'stone', Box(0, 0, 0, 5, 1, 5));
  assert.equal(quads(meshData(g)), 6); // the open slab: no occlusion, one quad per side
  fill(g, 'stone', Box(3, 1, 0, 4, 2, 5)); // a wall standing on it
  const o = { greedy: false, scale: 1, origin: [0, 0, 0], eps: 0, linear: false };
  const lum = (m) => { // top-face (y = 1) vertex brightness by position; vertices of the ground quads that touch the wall
    const out = new Map();
    for (let i = 0; i < m.positions.length; i += 3) if (m.normals[i + 1] === 1 && m.positions[i + 1] === 1 && m.positions[i] <= 3) out.set(m.positions[i] + ',' + m.positions[i + 2], m.colors[i]);
    return out;
  };
  const on = lum(meshData(g, o)), off = lum(meshData(g, { ...o, ao: false }));
  assert.equal(new Set(off.values()).size, 1);
  assert.ok(Math.abs(on.get('3,2') - off.get('3,2') * 0.6) < 1e-5, 'along the wall: one side and the corner behind it = level 2');
  assert.ok(on.get('2,2') === off.get('2,2'), 'one voxel away from the wall is untouched');
  assert.equal(on.get('0,0'), off.get('0,0'));
  assert.ok(quads(meshData(g)) > 6 && quads(meshData(g)) < quads(meshData(g, { greedy: false })));
  const strong = lum(meshData(g, { ...o, aoStrength: 1.5 }));
  assert.ok(strong.get('3,2') < on.get('3,2')); // aoStrength scales it
});

test('origin and scale place vertices; unknown materials throw', () => {
  const g = Grid3(2, 2, 2); paint(g, [[0, 0, 0, 'skin']]);
  const m = meshData(g, { scale: 0.5, origin: [1, 0, 1], eps: 0 });
  assert.ok(Math.min(...m.positions.filter((_, i) => i % 3 === 0)) === -0.5);
  assert.ok(Math.max(...m.positions.filter((_, i) => i % 3 === 0)) === 0);
  paint(g, [[1, 1, 1, 'no-such-ramp']]);
  assert.throws(() => meshData(g), /unknown material/);
});

test('fill, merge and mirrorX', () => {
  const g = fill(Grid3(8, 8, 8), 'stone', Box(0, 0, 0, 2, 8, 8));
  assert.equal(count(g), 2 * 8 * 8);
  const m = mirrorX(g);
  assert.equal(get(m, 7, 0, 0), 'stone'); assert.equal(get(m, 0, 0, 0), 0);
  assert.deepEqual(mirrorX(m).v, g.v);
  const e = fill(Grid3(8, 8, 8), '#ff0000', Ell(4, 4, 4, 2, 2, 2));
  merge(g, e);
  assert.equal(get(g, 4, 4, 4), '#ff0000'); assert.equal(get(g, 0, 0, 0), 'stone');
  const o = merge(Grid3(4, 4, 4), paint(Grid3(2, 2, 2), [[1, 1, 1, 'skin'], [0, 0, 0, 0]]), 2, 2, 1);
  assert.equal(get(o, 3, 3, 2), 'skin'); assert.equal(count(o), 1);
  set(o, 9, 9, 9, 'skin'); assert.equal(count(o), 1); // out of range writes are ignored
  const c = clone(g); set(c, 0, 0, 0, 0); assert.equal(get(g, 0, 0, 0), 'stone');
  // a mirrored model meshes to the mirrored faces
  const a = meshData(blob(), { scale: 1, greedy: false }), b = meshData(mirrorX(blob()), { scale: 1, greedy: false });
  assert.equal(quads(a), quads(b));
});

test('AND / OR / NOT combine 3D shapes (they forward z)', () => {
  const shell = fill(Grid3(10, 10, 10), 'stone', AND(Ell(5, 5, 5, 5, 5, 5), NOT(Ell(5, 5, 5, 3, 3, 3))));
  assert.equal(get(shell, 5, 5, 5), 0); assert.equal(get(shell, 5, 5, 0), 'stone'); assert.equal(get(shell, 5, 0, 5), 'stone');
  const two = fill(Grid3(10, 10, 10), 'stone', OR(Box(0, 0, 0, 2, 2, 2), Box(0, 0, 8, 2, 2, 10)));
  assert.equal(count(two), 16);
  assert.equal(count(fill(Grid3(4, 4, 4), 'stone', AND(Box(0, 0, 0, 4, 4, 2), Box(0, 0, 1, 4, 4, 4)))), 16); // only z = 1 survives: z matters
});

test('colour: sRGB to linear, ramp faces by direction, and #hex shades like a ramp voxel', () => {
  const g = Grid3(3, 3, 3); paint(g, [[1, 1, 1, 'skin']]);
  const face = (m, nx, ny, nz) => { for (let i = 0; i < m.normals.length; i += 3) if (m.normals[i] === nx && m.normals[i + 1] === ny && m.normals[i + 2] === nz) return m.colors.slice(i, i + 3); };
  const lin = meshData(g, { ao: false }), srgb = meshData(g, { ao: false, linear: false });
  const want = (hex, f) => rgb(hex).map((x) => f(x / 255));
  for (const [n, idx] of [[[0, 1, 0], 0], [[0, 0, 1], 1], [[1, 0, 0], 2], [[0, -1, 0], 3]]) {
    face(lin, ...n).forEach((x, i) => assert.ok(Math.abs(x - want(RAMPS.skin[idx], srgbToLinear)[i]) < 1e-6));
    face(srgb, ...n).forEach((x, i) => assert.ok(Math.abs(x - want(RAMPS.skin[idx], (c) => c)[i]) < 1e-6));
  }
  assert.ok(Math.max(...lin.colors) <= 1 && Math.min(...lin.colors) >= 0);
  // a hex voxel of a ramp's base colour stays near that ramp on every face
  for (const k of Object.keys(RAMPS)) {
    if (k === 'void' || k === 'dark') continue;
    const hr = hexRamp(RAMPS[k][1]);
    assert.equal(hr[1], RAMPS[k][1]);
    let err = 0; for (const i of [0, 2, 3]) rgb(hr[i]).forEach((x, c) => { err += Math.abs(x - rgb(RAMPS[k][i])[c]) / 9; });
    assert.ok(err < 30, k + ' hex ramp is off by ' + err.toFixed(1));
  }
  const h = Grid3(3, 3, 3); paint(h, [[1, 1, 1, '#f4bd8e']]);
  const a = meshData(h, { ao: false, linear: false }), b = meshData(g, { ao: false, linear: false });
  a.colors.forEach((x, i) => assert.ok(Math.abs(x - b.colors[i]) < 0.15, i + ': ' + x + ' ' + b.colors[i]));
  assert.ok(a.colors.reduce((s, x, i) => s + Math.abs(x - b.colors[i]), 0) / a.colors.length < 0.06);
  assert.deepEqual(hexRamp('#123456'), hexRamp('#123456'));
});

test('custom ramps merged over RAMPS work in both meshers; hex voxels need none', () => {
  const ramps = { ...RAMPS, glow: ['#ffffff', '#00ff00', '#00aa00', '#005500', '#000000'] };
  const g = fill(Grid3(6, 6, 6), 'glow', Box(0, 0, 0, 6, 6, 6)); fill(g, 'skin', Box(0, 0, 0, 2, 2, 2));
  for (const greedy of [true, false]) {
    const m = meshData(g, { ramps, greedy, ao: false, linear: false });
    assert.ok(m.colors.some((x, i) => i % 3 === 1 && x === 1)); // the green base
  }
  assert.throws(() => meshData(g), /unknown material "glow"/);
});

test('outline directions: a voxel pushes out along all three axes at every corner; creases and flats stay consistent', () => {
  const g = Grid3(3, 3, 3); paint(g, [[1, 1, 1, 'skin']]);
  const m = meshData(g, { scale: 1, eps: 0 });
  for (let i = 0; i < m.positions.length; i += 3) for (let a = 0; a < 3; a++) assert.equal(m.outline[i + a], m.positions[i + a] === 2 ? 1 : -1);
  const slab = fill(Grid3(6, 2, 6), 'stone', Box(0, 0, 0, 6, 1, 6)); // on a flat top only +y matters at interior points
  const s = meshData(slab, { scale: 1, greedy: false, eps: 0 });
  for (let i = 0; i < s.positions.length; i += 3) if (s.normals[i + 1] === 1) assert.equal(s.outline[i + 1], 1);
});

test('toGeometry / toMesh: typed attributes, a small outline hull child, dispose', () => {
  const g = blob(), mesh = toMesh(THREE, g, { scale: 1 / 32, origin: [12, 0, 11] });
  const geo = mesh.geometry, pos = geo.getAttribute('position');
  assert.ok(pos.array instanceof Float32Array); assert.ok(geo.index.array instanceof Uint16Array);
  for (const k of ['normal', 'color']) assert.equal(geo.getAttribute(k).count, pos.count);
  const hull = mesh.userData.hull;
  assert.ok(hull && mesh.children.includes(hull) && hull.material.side === THREE.BackSide);
  assert.ok(hull.geometry.index.count < geo.index.count, 'the hull merges across colours');
  assert.equal(hull.geometry.getAttribute('outline').count, hull.geometry.getAttribute('position').count);
  assert.equal(toMesh(THREE, g, { outline: false }).children.length, 0);
  assert.throws(() => outline(THREE, toMesh(THREE, g, { outline: false })), /no hull/);
  assert.ok(outline(THREE, toMesh(THREE, g, { outline: false, scale: 1 }) && toMesh(THREE, g), { width: 1, minPx: 0, color: 0xff0000 }));
  assert.ok(toGeometry(THREE, g, { outline: false }).userData.hullGeometry === undefined);
  geo.dispose(); mesh.material.dispose();
});

test('DEFAULTS are on: greedy, ao, linear colour, outline', () => {
  assert.deepEqual([DEFAULTS.greedy, DEFAULTS.ao, DEFAULTS.linear, DEFAULTS.outline], [true, true, true, true]);
});

test('benchmark: meshing a 24x22x22 grid is fast, and large grids mesh', () => {
  const g = blob(24, 22, 22), N = 200;
  for (let i = 0; i < 20; i++) meshData(g); // warm up
  // The median of several batches, so a busy machine (parallel test runs, other processes) can't fail it on one slow
  // batch; the bound still catches a real regression (a naive mesher is ~10x slower).
  const batches = [];
  let n = 0;
  for (let b = 0; b < 7; b++) {
    const t0 = performance.now();
    for (let i = 0; i < N / 5; i++) n += toGeometry(THREE, g).index.count; // geometry + hull, what toMesh does
    batches.push((performance.now() - t0) / (N / 5));
  }
  const per = batches.sort((a, b) => a - b)[3];
  console.log('  toGeometry (mesh + hull) of 24x22x22: median ' + per.toFixed(3) + ' ms, ' + Math.round(n / (7 * N / 5) / 3) + ' triangles');
  assert.ok(per < 8, 'meshing took ' + per.toFixed(2) + ' ms (median of 7 batches)'); // well under 2 ms on an idle laptop
  const big = fill(Grid3(96, 96, 96), 'stone', Ell(48, 48, 48, 46, 46, 46));
  assert.ok(tris(meshData(big)) > 1000);
});
