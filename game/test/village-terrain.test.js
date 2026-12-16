import test from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry, Color, Mesh, Raycaster, Scene, SRGBColorSpace, Triangle, Vector3 } from 'three';
import { createTerrain } from '../src/village/terrain.js';

function close(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} ≈ ${expected}`);
}

function checkHit(hit, x, y, z, distance) {
  close(hit.x, x);
  close(hit.y, y);
  close(hit.z, z);
  close(hit.t, distance);
}

function down(x, z) {
  return new Raycaster(new Vector3(x, 30, z), new Vector3(0, -1, 0));
}

test('pick hits the rendered tops and exposed risers, not other scenery or the old art distance', t => {
  // An isolated turf block on two chunk seams, with water at its foot.
  const district = {
    height: (x, z) => Math.floor(x) === 0 && Math.floor(z) === 0 ? 2.25 : -0.5,
    ground: (x, z) => Math.floor(x) === 0 && Math.floor(z) === 0 ? 'grass' : 'water',
  };
  const scene = new Scene(), terrain = createTerrain(scene, district);
  t.after(terrain.dispose);
  const roof = new Mesh(new BoxGeometry(3, 1, 3));
  roof.position.y = 5;
  scene.add(roof);
  scene.updateMatrixWorld();
  const ray = down(0.1, 0.83);
  ray.far = 0.2;
  assert.equal(terrain.pick(ray), null);
  terrain.follow(0, 0);
  checkHit(terrain.pick(ray), 0.1, 2.25, 0.83, 27.75);
  assert.equal(ray.far, 0.2);
  checkHit(terrain.pick(down(-0.01, 0.83)), -0.01, -0.5, 0.83, 30.5);

  // The facing wall occludes the water behind it, at a true ray distance.
  const oblique = new Raycaster(new Vector3(-2, 2, 0.5), new Vector3(2, -1, 0).normalize());
  checkHit(terrain.pick(oblique), 0, 1, 0.5, Math.sqrt(5));

  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    for (const y of [-0.49, 1, 2.24]) {
      const start = new Vector3(0.5 - 2 * dx, y, 0.5 - 2 * dz);
      const side = new Raycaster(start, new Vector3(dx, 0, dz));
      checkHit(terrain.pick(side), 0.5 - dx / 2, y, 0.5 - dz / 2, 1.5);
    }
  }
  assert.equal(terrain.pick(new Raycaster(new Vector3(0, 6, 0), new Vector3(0, 1, 0))), null);
});

test('both axes stream stable, bounded batches past the fog line; only new ground is sampled', t => {
  let samples = 0;
  const district = {
    height: (x, z) => Math.round(20 * Math.sin(x / 13) + 25 * Math.cos(z / 9)) / 4,
    ground() { samples++; return 'grass'; },
  };
  const scene = new Scene(), terrain = createTerrain(scene, district);
  function checkRing(x, z) {
    for (let i = 0; i < 32; i++) {
      const a = i * Math.PI / 16;
      const px = x + Math.cos(a) * 112, pz = z + Math.sin(a) * 112;
      const ray = down(px, pz), hits = ray.intersectObjects(scene.children);
      assert.equal(hits.length, 1, `one surface at ${px}, ${pz}`);
      const y = district.height(Math.floor(px) + 0.5, Math.floor(pz) + 0.5);
      close(hits[0].point.y, y);
      close(terrain.pick(ray).y, y);
    }
  }

  const start = performance.now();
  terrain.follow(-0.2, 0.37);
  const initial = performance.now() - start, sampled = samples;
  assert.ok(sampled > 39000 && sampled < 80000);
  const meshes = [...scene.children], { material } = meshes[0];
  assert.ok(meshes.length < 150);
  assert.ok(material.vertexColors && material.map);
  assert.ok(meshes.every(mesh => mesh.material === material && mesh.geometry.attributes.color));
  const underfoot = down(-0.2, 0.37).intersectObjects(meshes)[0];
  terrain.follow(0.1, 0.55);
  assert.equal(samples, sampled);
  checkRing(0.1, 0.55);

  const move = performance.now();
  terrain.follow(8.1, 0.55);
  terrain.follow(8.1, -8.55);
  const elapsed = performance.now() - move;
  assert.ok(samples > sampled && samples < 1.25 * sampled);
  assert.ok(scene.children.includes(underfoot.object));
  checkRing(8.1, -8.55);
  t.diagnostic(`${sampled} samples (incl. seams) in ${initial.toFixed(1)} ms; X + Z steps added ${samples - sampled} in ${elapsed.toFixed(1)} ms`);

  terrain.follow(-6006.2, 2134.37);
  assert.equal(terrain.pick(down(0, 0)), null);
  checkRing(-6006.2, 2134.37);
  terrain.follow(-0.2, 0.37);
  const returned = down(-0.2, 0.37).intersectObjects(scene.children)[0];
  assert.deepEqual(returned.uv, underfoot.uv);
  assert.deepEqual(returned.point, underfoot.point);
  terrain.dispose();
  assert.equal(scene.children.length, 0);
  assert.equal(terrain.pick(down(0, 0)), null);
});

test('the shared atlas paints distinct ground, a green lip over soil and darkens the foot of a step', t => {
  const kinds = ['grass', 'rock', 'snow', 'water', 'path', 'cobble', 'sand', 'plank'];
  const scene = new Scene(), terrain = createTerrain(scene, {
    height(x, z) {
      if (z < 0) return 0;
      return Math.floor(x) === 0 ? 0.75 : Math.floor(x) === 7 ? 0.5 : 0;
    },
    ground: (x, z) => z < 0 ? 'water' : kinds[Math.abs(Math.floor(x)) % kinds.length],
  });
  t.after(terrain.dispose);
  terrain.follow(0, 0);
  function sample(ray) {
    const [{ object, uv }] = ray.intersectObjects(scene.children);
    const { width, height, data } = object.material.map.image;
    const texel = 4 * (Math.floor(uv.y * height) * width + Math.floor(uv.x * width));
    assert.equal(data[texel + 3], 255);
    return data.slice(texel, texel + 3);
  }
  const swatches = kinds.map((_, i) => sample(down(i + 0.25, 0.375)).join());
  assert.equal(new Set(swatches).size, kinds.length);

  // The pier top and exposed fascia share honey boards with dark seams.
  const timber = sample(down(7.4, 0.11)), seam = sample(down(7.4, 0.24));
  assert.ok(timber[0] > timber[1] && timber[1] > timber[2] && timber[0] > seam[0]);
  const pier = new Raycaster(new Vector3(7.4, 0.39, -1), new Vector3(0, 0, 1));
  assert.deepEqual(sample(pier), timber);
  checkHit(terrain.pick(pier), 7.4, 0.39, 0, 1);

  const face = y => new Raycaster(new Vector3(-0.5, y, 0.375), new Vector3(1, 0, 0));
  const [lipR, lipG] = sample(face(0.72)), [soilR, soilG] = sample(face(0.3));
  assert.ok(lipG > lipR && soilR > soilG);
  function darkerAtStart(ray, axis) {
    const [hit] = ray.intersectObjects(scene.children);
    const { color, position } = hit.object.geometry.attributes;
    const corners = [hit.face.a, hit.face.b, hit.face.c].sort((a, b) => position[axis](a) - position[axis](b));
    return color.getX(corners[0]) < color.getX(corners[2]);
  }
  assert.ok(darkerAtStart(face(0.3), 'getY'), 'wall foot beneath the lip');
  assert.ok(darkerAtStart(down(6.1, 0.3), 'getZ'), 'damp beach beside water across the z=0 seam');
});

// Sample the albedo that reaches Lambert lighting: the sRGB atlas times
// linear vertex colours, including the contact shade at the ray hit.
function paint(scene, ray) {
  const [{ object, uv, face, barycoord }] = ray.intersectObjects(scene.children);
  const { width, height, data } = object.material.map.image;
  const i = 4 * (Math.floor(uv.y * height) * width + Math.floor(uv.x * width));
  const { color } = object.geometry.attributes;
  const tint = Triangle.getInterpolatedAttribute(color, face.a, face.b, face.c, barycoord, new Vector3());
  return new Color().setRGB(data[i] / 255, data[i + 1] / 255, data[i + 2] / 255, SRGBColorSpace)
    .multiply(new Color(tint.x, tint.y, tint.z)).convertLinearToSRGB().multiplyScalar(255);
}

test('site greens continue over the turf lip; soil depth reveals the local bedrock', t => {
  const columns = [
    { green: 0 }, { green: 1 / 3 }, { green: 2 / 3 }, { green: 1 }, { green: 1 },
    { soil: 'clay' }, { soil: 'peat' }, { soil: 'sand' }, { depth: 0.375 },
    { surface: 'rock', geology: 'slate' }, { surface: 'rock', geology: 'granite' },
    { surface: 'rock', geology: 'sandstone' }, { geology: 'sandstone' },
    { green: 1, road: true }, { depth: 0.125 },
  ];
  const scene = new Scene(), terrain = createTerrain(scene, {
    height: (x, z) => z < 0 ? 0 : 3,
    site(x, z) {
      return { y: this.height(x, z), surface: 'grass', green: 0.5, depth: 1.5,
        soil: 'loam', geology: 'slate', ...columns[Math.floor(x)] };
    },
    ground(x, z) {
      const site = this.site(x, z);
      return site.road ? 'path' : site.surface;
    },
  });
  t.after(terrain.dispose);
  terrain.follow(0, 0);

  // Average across brush marks inside a band, avoiding exact UV seams.
  function strip(x, depth) {
    const sum = new Color(0);
    for (let j = 0; j < 16; j++) {
      const u = x + (j + 0.5) / 16;
      const ray = depth == null ? down(u, 0.47) : new Raycaster(new Vector3(u, 3 - depth, -0.5), new Vector3(0, 0, 1));
      sum.add(paint(scene, ray));
    }
    return sum.multiplyScalar(1 / 16);
  }
  const rgb = color => color.toArray().map(Math.round).join('/');
  const palette = [[168, 185, 101], [145, 171, 96], [115, 151, 90], [88, 126, 84]];
  const tops = palette.map((_, x) => strip(x));
  t.diagnostic(`grass RGB dry to damp: ${tops.map(rgb).join(', ')}`);
  tops.forEach((color, x) => {
    assert.ok(color.toArray().every((channel, j) => Math.abs(channel - palette[x][j]) < 10));
  });
  for (const depth of [0.04, 0.2]) {
    const [dry, meadow, hill, damp, adjacent] = [0, 1, 2, 3, 4].map(x => strip(x, depth));
    assert.ok(dry.r > meadow.r && meadow.r > hill.r && hill.r > damp.r && dry.r - damp.r > 45);
    assert.ok(damp.g > damp.r && Math.abs(damp.g - adjacent.g) < 6);
  }
  assert.ok(strip(13).r > strip(13).g, 'a path covers the natural grass');
  const clay = strip(5, 1.23), peat = strip(6, 1.23), sand = strip(7, 1.23);
  t.diagnostic(`clay, peat, sand RGB at depth 1.23: ${[clay, peat, sand].map(rgb).join(', ')}`);
  assert.ok(clay.r > clay.g + 30 && clay.r > peat.r + 50 && sand.g > clay.g + 25);
  assert.ok(sand.r > sand.g && sand.g > sand.b);
  const deep = strip(0, 0.5), thin = strip(8, 0.5);
  assert.ok(deep.r > deep.b && thin.r < thin.b);
  const veneer = strip(14, 0.2);
  assert.ok(veneer.r < veneer.b, 'a thin turf lip stops at bedrock');
  for (const depth of [undefined, 0.51, 2.01]) {
    const slate = strip(9, depth), granite = strip(10, depth), sandstone = strip(11, depth);
    assert.ok(slate.b > slate.r + 15 && granite.r > slate.r + 20 && sandstone.r > sandstone.b + 35);
  }
  assert.ok(strip(0, 2.01).b > strip(0, 2.01).r && strip(12, 2.01).r > strip(12, 2.01).b);
});

test('broken glints follow the sand edge across a chunk seam, not the open water', t => {
  const scene = new Scene(), terrain = createTerrain(scene, {
    height: x => x < 0 ? 0 : -0.25,
    ground: x => x < 0 ? 'sand' : 'water',
  });
  t.after(terrain.dispose);
  terrain.follow(0, 0);
  function glints(x) {
    let count = 0;
    for (let z = 0; z < 8; z += 1 / 16) {
      for (let j = 0; j < 6; j++) {
        if (paint(scene, down(x + (j + 0.5) / 32, z + 1 / 32)).r > 120) count++;
      }
    }
    return count;
  }
  const shore = glints(0);
  const open = glints(3);
  t.diagnostic(`glints across 768 samples per strip: ${shore} at shore, ${open} offshore`);
  assert.ok(shore > 10 && shore < 300);
  assert.equal(open, 0);
});


test('grass, beach and rock exchange colour across flat seams without painting over a road', t => {
  const scene = new Scene(), terrain = createTerrain(scene, {
    site: () => ({ y: 0, green: 0.7, moisture: 0.52, geology: 'slate', soil: 'loam' }),
    ground: x => x < -24 ? 'grass' : x < 0 ? 'sand' : x < 24 ? 'rock' : x < 48 ? 'grass' : 'path',
  });
  t.after(terrain.dispose);
  terrain.follow(0, 0);

  // Average through the pixel strokes, sampling the actual albedo on either
  // side of a chunk seam and one cell inland from each edge.
  function strip(x) {
    const sum = new Color(0);
    for (let j = 0; j < 64; j++) sum.add(paint(scene, down(x, -8 + (j + 0.5) / 8)));
    return new Vector3().fromArray(sum.multiplyScalar(1 / 64).toArray());
  }
  for (const x of [-24, 0, 24, 48]) {
    const inland = strip(x - 1.5).distanceTo(strip(x + 1.5));
    const edge = strip(x - 0.03).distanceTo(strip(x + 0.03));
    t.diagnostic(`RGB distance at x=${x}: ${inland.toFixed(1)} inland, ${edge.toFixed(1)} at edge`);
    assert.ok(inland > 36);
    if (x === 48) assert.ok(edge > 0.85 * inland, 'path stays legible');
    else assert.ok(edge < 0.45 * inland, 'both sides pick up their neighbour');
  }

  const before = strip(-24.03);
  terrain.follow(600, -700);
  terrain.follow(-24, -8);
  assert.deepEqual(strip(-24.03), before);
});

test('brush families and connected swatches follow soils, exposure and dampness', t => {
  const kinds = ['grass', 'rock', 'sand'];
  const scene = new Scene(), terrain = createTerrain(scene, {
    site(x, z) {
      return {
        y: z < 0 ? 11 : 0, green: 0.5, geology: 'slate',
        moisture: x < -24 ? 0.12 : x < 24 ? 0.5 : 0.98,
        soil: x < -24 ? 'sand' : x < 24 ? 'loam' : 'peat',
      };
    },
    ground: (_, z) => z < 0 ? 'rock' : kinds[Math.floor(z / 6)] ?? 'grass',
  });
  t.after(terrain.dispose);
  terrain.follow(0, 0);

  function swatches(z, brushes) {
    const red = [];
    for (let x = -48; x < 48; x++) {
      const ray = down(x + 0.36, z + 0.47);
      const [{ uv }] = ray.intersectObjects(scene.children);
      brushes.add(`${uv.x.toFixed(4)},${uv.y.toFixed(4)}`);
      let sum = 0;
      for (let j = 0; j < 8; j++) sum += paint(scene, down(x + (j + 0.5) / 8, z + 0.47)).r;
      red.push(sum / 8);
    }
    return red;
  }
  const mean = values => values.reduce((a, b) => a + b, 0) / values.length;
  for (const [i, kind] of kinds.entries()) {
    const brushes = new Set();
    const reds = swatches(i * 6 + 3, brushes);
    const dry = mean(reds.slice(0, 22)), damp = mean(reds.slice(-22));
    t.diagnostic(`${kind}: ${brushes.size} brushes; red dry/damp ${dry.toFixed(1)}/${damp.toFixed(1)}`);
    assert.ok(dry - damp > 12, `${kind} has a distinct wet palette`);
    assert.ok(brushes.size > 8, `${kind} has more than one family of eight brushes`);
    // Within a uniform site, adjacent cells should read as one patch,
    // not shimmer as much as cells a whole drift apart.
    const field = reds.slice(26, -26);
    const contrast = d => mean(field.slice(d).map((red, j) => Math.abs(red - field[j])));
    assert.ok(contrast(1) < contrast(6), `${kind} colour carries across cells`);
    if (kind === 'rock') assert.ok(Math.abs(mean(swatches(-4, brushes)) - mean(reds)) > 5);
  }
});
