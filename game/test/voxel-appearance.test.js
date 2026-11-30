// Appearance art: every option of src/game/appearance.js drawn as voxels, in every colour, on every skin tone. Pure node tests.
import test from 'node:test';
import { defaultAppearance as derivedLook } from '../src/game/appearance.js';
import assert from 'node:assert/strict';
import { merge, clone, count, get, meshData, RAMPS } from '../src/voxel/engine.js';
import { GRIDS } from '../src/voxel/body/skeleton.js';
import { baseGrids, identityGrids, PLAYER_IDS, HAT_LINE } from '../src/voxel/body/index.js';
import { boneFrame } from '../src/voxel/body/space.js';
import { eyeCells, browCells, skinTone } from '../src/voxel/body/looks/index.js';
import { lum } from '../src/voxel/body/looks/tones.js';
import { STYLES, PALETTES, FIELDS, DEFAULT_APPEARANCE, defaultAppearance, validateAppearance, appearanceKey, optionsFor, colorHex } from '../src/game/appearance.js';

const ids = (field) => optionsFor(field).map((o) => o.id);
const A = (over) => validateAppearance(over, defaultAppearance('ben'));
const HEX = /^#[0-9a-f]{6}$/;
const sizeOf = (g) => [g.w, g.h, g.d];
const model = (g, x, y, z) => boneFrame('head').toModel(x + 0.5, y + 0.5, z + 0.5);
const tris = (g) => meshData(g, { ramps: RAMPS }).indices.length / 3;
const SIDES = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const ALL_PARTS = ['hair', 'hairTop', 'face', 'blink'];

function components(g) {
  const seen = new Uint8Array(g.v.length), at = (x, y, z) => (z * g.h + y) * g.w + x;
  let n = 0;
  for (let z = 0; z < g.d; z++) for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
    if (!g.v[at(x, y, z)] || seen[at(x, y, z)]) continue;
    n++;
    const stack = [[x, y, z]]; seen[at(x, y, z)] = 1;
    while (stack.length) {
      const [cx, cy, cz] = stack.pop();
      for (const [dx, dy, dz] of SIDES) {
        const nx = cx + dx, ny = cy + dy, nz = cz + dz;
        if (nx < 0 || ny < 0 || nz < 0 || nx >= g.w || ny >= g.h || nz >= g.d) continue;
        if (g.v[at(nx, ny, nz)] && !seen[at(nx, ny, nz)]) { seen[at(nx, ny, nz)] = 1; stack.push([nx, ny, nz]); }
      }
    }
  }
  return n;
}
const validMaterial = (m) => !m || (typeof m === 'string' && (HEX.test(m) || RAMPS[m]));

test('every option builds: grids of exactly the bone size, known materials, for every hairstyle, facial hair, eyewear, eyes, brows and extra', () => {
  const variants = [];
  for (const field of Object.keys(FIELDS)) {
    if (FIELDS[field].kind === 'multi') variants.push(...ids(field).map((v) => A({ extras: [v] })), A({ extras: ids(field) }));
    else variants.push(...ids(field).map((v) => A({ [field]: v })));
  }
  assert.ok(variants.length > 80);
  for (const a of variants) {
    const id = identityGrids(a);
    assert.deepEqual(Object.keys(id).sort(), [...ALL_PARTS].sort());
    for (const part of ALL_PARTS) for (const [bone, g] of Object.entries(id[part])) {
      assert.ok(GRIDS[bone], bone + ' is a bone');
      assert.deepEqual(sizeOf(g), GRIDS[bone].size, `${appearanceKey(a)} ${part}.${bone}`);
      assert.equal(g.v.length, g.w * g.h * g.d);
      for (const m of g.v) assert.ok(validMaterial(m), 'material ' + m);
    }
    for (const [bone, g] of Object.entries(baseGrids(a))) { assert.deepEqual(sizeOf(g), GRIDS[bone].size, bone); for (const m of g.v) assert.ok(validMaterial(m), 'base material ' + m); }
  }
});

test('a player id and its default appearance give the same grids; bad input throws; every call is a fresh copy', () => {
  for (const p of PLAYER_IDS) {
    const a = identityGrids(p), b = identityGrids(DEFAULT_APPEARANCE[p]);
    for (const part of ALL_PARTS) assert.deepEqual(a[part].head.v, b[part].head.v, p + ' ' + part);
  }
  // any other player id: the look derived from it (src/game/appearance.js defaultAppearance)
  assert.deepEqual(identityGrids('nobody').face.head.v, identityGrids(derivedLook('nobody')).face.head.v);
  assert.throws(() => identityGrids(''));
  assert.throws(() => identityGrids({ hair: 'nope' }), /hair/);
  const a = identityGrids('ben'); a.hair.head.v.fill(0); a.face.head.v.fill(0);
  assert.ok(count(identityGrids('ben').hair.head) > 0 && count(identityGrids('ben').face.head) > 0);
  // partial appearances fill in from Ben's look
  assert.deepEqual(identityGrids({ hair: 'bald' }).face.head.v, identityGrids(A({ hair: 'bald' })).face.head.v);
});

test('the default looks keep today\'s art (a checksum of every part)', () => {
  const sum = (g) => { let h = 2166136261; for (const m of g.v) { const s = m || '.'; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0; h = Math.imul(h ^ 124, 16777619) >>> 0; } return h; };
  const got = Object.fromEntries(PLAYER_IDS.map((p) => [p, ALL_PARTS.map((k) => sum(identityGrids(p)[k].head))]));
  // recorded from the pre-appearance identity.js (Cleo's iris moved from #3a3470 to the palette's violet #4a3c94: face and blink differ)
  assert.deepEqual(got, EXPECTED_DEFAULTS);
});
// Ben is exactly the art he always had. Cleo's mop and Ada's bowl cut were redrawn ON PURPOSE twice (looks-polish, then polish-art: the mop
// is a low crown over a flared skirt with a heavy ragged fringe, the bowl a tall dome over a flat rim); their faces and blinks (parts 2 and 3) are unchanged.
const EXPECTED_DEFAULTS = {
  ben: [1343524329, 3602876849, 1108452911, 3598295687],
  cleo: [3371213453, 1643530472, 3795952545, 1407437713],
  ada: [860376269, 927013785, 1005917475, 131151371],
  dev: [2292875291, 3573234620, 1680541743, 107895599], // added with the demo company's fourth player
};

test('hair and hairTop are disjoint for every style; hair stays under the hat line; hair alone and with the crown are one piece with the skull', () => {
  for (const hair of ids('hair')) {
    const a = A({ hair }), id = identityGrids(a), h = id.hair.head, top = id.hairTop.head, f = boneFrame('head');
    for (let i = 0; i < h.v.length; i++) assert.ok(!(h.v[i] && top.v[i]), hair + ' hair/hairTop overlap at ' + i);
    if (hair === 'bald') { assert.equal(count(h) + count(top), 0); continue; }
    assert.ok(count(top) > 20, hair + ' has a crown');
    for (let z = 0; z < h.d; z++) for (let y = 0; y < h.h; y++) for (let x = 0; x < h.w; x++) if (h.v[(z * h.h + y) * h.w + x]) assert.ok(y + 0.5 + f.offset[1] < HAT_LINE, hair + ' low hair is below the hat line');
    for (const parts of [[h], [h, top]]) { const g = clone(baseGrids(a).head); for (const p of parts) merge(g, p); assert.equal(components(g), 1, hair + ' attached to the skull (' + parts.length + ' parts)'); }
    // under a cap that hides the crown, no voxel of the style floats and nothing but the low hair remains
    assert.ok(count(h) > 0 || hair === 'buzz' || hair === 'mohawk' || hair === 'bun', hair + ' keeps some low hair');
  }
});

test('hair, facial hair and brows take the hair colour; eyewear its colour; eyes theirs; every palette colour paints', () => {
  const has = (g, m) => g.v.includes(m);
  for (const c of ids('hairColor')) {
    const a = A({ hairColor: c, facial: 'full-beard' }), id = identityGrids(a), hex = colorHex('hairColor', c);
    const mats = new Set([...id.hair.head.v, ...id.hairTop.head.v].filter(Boolean));
    assert.ok(mats.size >= 1 && [...mats].every((m) => m === hex || RAMPS[m]), c + ' hair materials ' + [...mats]);
    assert.ok([...mats].some((m) => has(id.face.head, m)), c + ' the beard has the hair material');
  }
  for (const c of ids('eyewearColor')) assert.ok(has(identityGrids(A({ eyewear: 'round', eyewearColor: c })).face.head, colorHex('eyewearColor', c)), c);
  for (const c of ids('eyeColor')) assert.ok(has(identityGrids(A({ eyeColor: c })).face.head, colorHex('eyeColor', c)), c);
  for (const s of ids('skin')) { const b = baseGrids(A({ skin: s })).head; assert.ok(has(b, colorHex('skin', s)) || (s === 's3' && has(b, 'skin')), 'skin ' + s); }
  // no eyewear, no facial hair: the face carries no beard or frame colour
  assert.ok(!has(identityGrids(A({ facial: 'none', eyewear: 'none', eyewearColor: 'red' })).face.head, colorHex('eyewearColor', 'red')));
  // the default skin is the original ramp; the limbs wear the tone too
  assert.ok(has(baseGrids().head, 'skin') && has(baseGrids(A({ skin: 's9' })).armL, colorHex('skin', 's9')));
  assert.deepEqual(baseGrids().head.v, baseGrids('ben').head.v);
});

test('blink closes the chosen eye shape: it differs from the open face only in the eye cells', () => {
  for (const eyes of ids('eyes')) for (const extras of [[], ids('extras')]) for (const eyewear of ['none', 'round', 'goggles']) {
    const id = identityGrids(A({ eyes, extras, eyewear })), face = id.face.head, blink = id.blink.head, f = boneFrame('head');
    const cells = new Set(eyeCells(eyes).map(([x, y]) => x + ',' + y));
    let diff = 0;
    for (let z = 0; z < face.d; z++) for (let y = 0; y < face.h; y++) for (let x = 0; x < face.w; x++) {
      const i = (z * face.h + y) * face.w + x;
      if (face.v[i] === blink.v[i]) continue;
      diff++;
      const [mx, my] = f.toModel(x + 0.5, y + 0.5, z + 0.5);
      assert.ok(cells.has(Math.floor(mx) + ',' + Math.floor(my)), `${eyes}: blink changed ${mx},${my}, which is not an eye cell`);
    }
    if (eyes === 'happy') assert.equal(diff, 0, 'a happy eye is already closed'); else assert.ok(diff >= 6, eyes + ' blink changes the eyes');
  }
  // the original eye: exactly 12 voxels, skin above a dark lid line
  const g = identityGrids('ben'); let n = 0; g.face.head.v.forEach((m, i) => { if (m !== g.blink.head.v[i]) n++; });
  assert.equal(n, 12);
});

test('every eye shape is at least 2 wide and 2 tall, symmetric left to right, and the brows sit above the eyes', () => {
  for (const eyes of ids('eyes')) {
    const cells = eyeCells(eyes), xs = cells.map((c) => c[0]), ys = cells.map((c) => c[1]);
    assert.ok(Math.max(...xs) - Math.min(...xs) + 1 >= 2 * 2 + 1 && Math.max(...ys) - Math.min(...ys) >= 1, eyes);
    for (const [x, y] of cells) assert.ok(cells.some(([a, b]) => a === -x && b === y), eyes + ' mirrors');
  }
  for (const brows of ids('brows')) for (const [x, y] of browCells(brows)) assert.ok(y >= 36 && y <= 38 && x >= 2, brows + ' brow cell ' + x + ',' + y);
});

test('face-hiding, hair-hiding: the face part holds eyewear and facial hair, the hair parts hold no face', () => {
  const plain = identityGrids(A({ facial: 'none', eyewear: 'none', extras: [] })).face.head;
  for (const [field, v] of [['facial', 'full-beard'], ['eyewear', 'sunglasses'], ['extras', ['freckles']]]) {
    const g = identityGrids(A({ [field]: v })).face.head;
    assert.ok(count(g) > count(plain) || field === 'extras', field + ' adds voxels to the face');
    assert.notDeepEqual(g.v, plain.v, field + ' changes the face');
  }
  const a = identityGrids(A({ eyewear: 'goggles' }));
  assert.deepEqual(a.hair.head.v, identityGrids(A({ eyewear: 'none' })).hair.head.v, 'eyewear never touches the hair parts');
});

test('the head stays within the triangle budget for every combination (the heaviest hair, beard, eyewear and extras together)', () => {
  const bareHead = baseGrids().head, bare = tris(bareHead);
  const head = (a) => { const g = baseGrids(a).head, id = identityGrids(a); merge(g, id.hair.head); merge(g, id.hairTop.head); merge(g, id.face.head); return g; };
  const nothing = { hair: 'bald', facial: 'none', eyewear: 'none', extras: [] };
  const extra = (field, v) => tris(head(A({ ...nothing, [field]: v }))) - tris(head(A(nothing)));
  const worst = (field) => Math.max(...ids(field).map((v) => extra(field, v)));
  const ben = tris(head(defaultAppearance('ben'))) - bare;       // the heaviest original identity (the spiky crown)
  for (const hair of ids('hair')) assert.ok(tris(head(A({ ...nothing, hair }))) - bare <= ben * 1.15, hair + ' is no heavier than the original spiky hair');
  const sum = ids('hair').reduce((m, hair) => Math.max(m, tris(head(A({ ...nothing, hair }))) - bare), 0) + worst('facial') + worst('eyewear') + 140;
  const heavy = A({ hair: 'curly', facial: 'full-beard', eyewear: 'goggles', extras: ids('extras'), brows: 'bushy', eyes: 'wide' });
  const total = tris(head(heavy)) - bare;
  assert.ok(total <= 3000, 'the heaviest combination adds ' + total + ' triangles to the head (limit 3000; Ben adds ' + ben + ')');
  assert.ok(total <= sum + 100);
});

test('validateAppearance round-trips every option and every palette colour; appearanceKey tells looks apart', () => {
  const keys = new Set();
  for (const field of Object.keys(FIELDS)) {
    for (const o of optionsFor(field)) {
      const a = A({ [field]: FIELDS[field].kind === 'multi' ? [o.id] : o.id });
      assert.deepEqual(validateAppearance(a), a, field + ' ' + o.id);
      assert.deepEqual(validateAppearance(JSON.parse(JSON.stringify(a))), a);
      keys.add(appearanceKey(a));
    }
  }
  assert.ok(keys.size > 50);
  for (const p of PLAYER_IDS) assert.deepEqual(validateAppearance(DEFAULT_APPEARANCE[p]), { ...DEFAULT_APPEARANCE[p], extras: [] });
  assert.equal(appearanceKey(A({ extras: ['blush', 'freckles'] })), appearanceKey(A({ extras: ['freckles', 'blush'] })));
  assert.ok(Object.values(PALETTES).every((p) => p.length >= 8 && p.length <= 12 && p.every((c) => HEX.test(c.hex))));
  assert.ok(Object.keys(STYLES).every((k) => STYLES[k].length >= 6));
});

// ---- looks-polish: every choice must read as different at a glance ----

// the whole head (skull, neck, hair) of an appearance as one grid
const headOf = (a) => { const g = clone(baseGrids(a).head), id = identityGrids(a); merge(g, id.hair.head); merge(g, id.hairTop.head); return g; };
// its silhouette from the front and the side (the set of occupied columns), and the first voxel seen from the back and from the front
function views(g) {
  const front = new Set(), side = new Set(), back = new Map(), near = new Map();
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
    for (let z = 0; z < g.d; z++) if (g.v[(z * g.h + y) * g.w + x]) { front.add(x + ',' + y); side.add(z + ',' + y); if (!back.has(x + ',' + y)) back.set(x + ',' + y, z); near.set(x + ',' + y, z); }
  }
  return { front, side, back, near };
}
const setDiff = (a, b) => { let n = 0; for (const k of a) if (!b.has(k)) n++; for (const k of b) if (!a.has(k)) n++; return n; };
const mapDiff = (a, b) => { let n = 0; for (const k of new Set([...a.keys(), ...b.keys()])) if ((a.get(k) ?? -99) !== (b.get(k) ?? -99)) n++; return n; };

test('every hairstyle has its own outline: any two differ clearly from the front plus the side, and from the back', () => {
  const styles = ids('hair').filter((h) => h !== 'bald'), v = Object.fromEntries(styles.map((h) => [h, views(headOf(A({ hair: h })))]));
  for (let i = 0; i < styles.length; i++) for (let j = i + 1; j < styles.length; j++) {
    const a = v[styles[i]], b = v[styles[j]], name = styles[i] + ' / ' + styles[j];
    assert.ok(setDiff(a.front, b.front) + setDiff(a.side, b.side) >= 80, name + ' look alike from the front and the side');
    assert.ok(mapDiff(a.back, b.back) >= 100, name + ' look alike from behind');
  }
});

test('the hairstyles keep their character: buzz hugs the skull, long and wavy reach the shoulders, the ponytail and the bun stand clear of the head, the mohawk is the tallest crest', () => {
  const count_ = (g, test) => { let n = 0; const f = boneFrame('head'); for (let z = 0; z < g.d; z++) for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) if (g.v[(z * g.h + y) * g.w + x] && test(...f.toModel(x + 0.5, y + 0.5, z + 0.5))) n++; return n; };
  const hair = (h) => { const id = identityGrids(A({ hair: h })), g = clone(id.hair.head); merge(g, id.hairTop.head); return g; };
  const total = (h) => count(hair(h));
  assert.ok(total('buzz') < total('bowl') * 0.45 && total('buzz') < total('mop') * 0.4, 'buzz is one thin voxel layer');
  const minY = (g) => { const f = boneFrame('head'); let m = 99; for (let z = 0; z < g.d; z++) for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) if (g.v[(z * g.h + y) * g.w + x]) m = Math.min(m, y + f.offset[1]); return m; };
  assert.ok(minY(hair('long')) <= 24 && minY(hair('wavy')) <= 26 && minY(hair('ponytail')) <= 24, 'long, wavy and the ponytail hang down to the shoulder line');
  assert.ok(minY(hair('long')) < minY(hair('wavy')) + 3 && minY(hair('bowl')) >= 33 && minY(hair('mop')) <= 30, 'a bowl ends at the ears, a mop at the jaw');
  assert.ok(count_(hair('ponytail'), (x, y, z) => z < -8.5 && y < 37 && Math.abs(x) <= 3) >= 80, 'a thick ponytail tail below the tie');
  const top = (h) => { const g = hair(h), f = boneFrame('head'); let m = 0; for (let z = 0; z < g.d; z++) for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) if (g.v[(z * g.h + y) * g.w + x]) m = Math.max(m, y + f.offset[1] + 1); return m; };
  assert.ok(top('mohawk') >= 51 && top('bun') >= 51 && top('bowl') <= 49 && top('buzz') <= 46, 'a mohawk and a bun rise well above the scalp, a bowl and a buzz cut do not');
});

test('long hair stays on the head bone and clear of the shoulders: no voxel within the arm footprint below the arm caps (y 26) and none inside the torso', () => {
  const f = boneFrame('head');
  for (const hair of ids('hair')) {
    const id = identityGrids(A({ hair })), parts = [id.hair.head, id.hairTop.head];
    for (const g of parts) for (let z = 0; z < g.d; z++) for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
      if (!g.v[(z * g.h + y) * g.w + x]) continue;
      const [mx, my, mz] = f.toModel(x + 0.5, y + 0.5, z + 0.5);
      if (Math.abs(mx) >= 7.5 && mz > -2.5 && mz < 2.5) assert.ok(my >= 26, hair + ' hair at ' + [mx, my, mz] + ' would sit inside the shoulder');
      if (my < 25) assert.ok(mz < -4 || mz > 5.5 || Math.abs(mx) > 7.5, hair + ' hair at ' + [mx, my, mz] + ' would sit inside the chest');
    }
  }
});

test('faces read on every skin tone: the iris, the mouth and the lower lid stand out from the skin, a lighter lid under the eyes on the deep tones', () => {
  for (const s of ids('skin')) {
    const tone = skinTone(s), L = lum(tone.hex);
    for (const e of ids('eyeColor')) assert.ok(Math.abs(lum(tone.irisLift(colorHex('eyeColor', e))) - L) >= 0.12, `iris ${e} on ${s}`);
    assert.ok(Math.abs(lum(tone.mouthD) - L) >= 0.12 && Math.abs(lum(tone.mouth) - L) >= 0.08, 'mouth on ' + s);
    assert.ok(Math.abs(lum(tone.lash) - L) >= 0.14, 'lashes on ' + s);
    if (tone.dark) assert.ok(tone.rim && Math.abs(lum(tone.rim) - L) >= 0.12, 'a lower lid on ' + s);
    // and it is what the face carries: the eye's cells hold the lash colour, the lid, the white
    const face = identityGrids(A({ skin: s, eyes: 'round' })).face.head;
    assert.ok(face.v.includes(tone.lash) && face.v.includes('#ffffff'), 'lash and white on ' + s);
    if (tone.rim) assert.ok(face.v.includes(tone.rim), 'lid on ' + s);
  }
  // the default tone is untouched by all of this (its face is part of the defaults' checksum)
  assert.equal(skinTone('s3').lash, '#1c1430');
});
