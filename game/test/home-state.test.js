// The shared home helpers (src/game/home.js) that the server and the offline fallback both run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultHome, validateHome, sanitizeHome, settleHome, checkHomeSet, describeHomeErrors, normalizeGuestbookText, GUESTBOOK } from '../src/game/home.js';

test('sanitizeHome keeps the known fields only, never throws, and leaves wrong values for validateHome to reject', () => {
  const home = defaultHome();
  home.junk = 1; home.spaces[0].junk = { a: 1 }; home.spaces[0].name = 'x'.repeat(100);
  home.objects[0].junk = 'x'.repeat(1000);
  home.objects.find((o) => o.kind === 'stand').data = { loadout: { mainHand: 'rag-stick', legs: 5 }, padding: 'z'.repeat(1000) };
  const clean = sanitizeHome(home);
  assert.equal(JSON.stringify(clean).includes('junk'), false);
  assert.equal(clean.spaces[0].name.length, 40);
  assert.deepEqual(clean.objects.find((o) => o.kind === 'stand').data, { loadout: { mainHand: 'rag-stick' } });
  assert.deepEqual(sanitizeHome(clean), clean, 'idempotent');
  assert.equal(validateHome(clean).ok, true);
  for (const bad of [null, 'x', 5, [], { v: 1 }, { v: 1, spaces: 'a', objects: 'b' }, { v: 1, spaces: [null, 3, { size: 4, openings: [null] }], objects: [null, { at: 5 }] }]) {
    assert.doesNotThrow(() => sanitizeHome(bad));
    assert.equal(validateHome(sanitizeHome(bad)).ok, false);
  }
  const big = { ...defaultHome(), objects: Array.from({ length: 5000 }, (_, i) => ({ uid: 'o' + i })) };
  assert.equal(sanitizeHome(big).objects.length, 151, 'cut one past the limit, so validation still reports it');
  assert.match(describeHomeErrors(validateHome(sanitizeHome(big)).errors), /At most 150 objects/);
});

test('settleHome places each earned trophy once; placed is the memory of what was ever placed', () => {
  const first = settleHome({ home: defaultHome(), placed: [] }, ['trophy-echo', 'trophy-lich']);
  assert.deepEqual(first.added, ['trophy-echo', 'trophy-lich']);
  assert.deepEqual(first.placed.sort(), ['trophy-echo', 'trophy-lich']);
  const noMore = settleHome({ home: first.home, placed: first.placed }, ['trophy-echo', 'trophy-lich']);
  assert.deepEqual(noMore.added, []);
  const away = { ...first.home, objects: first.home.objects.filter((o) => o.kind !== 'trophy') };
  assert.deepEqual(settleHome({ home: away, placed: first.placed }, ['trophy-echo']).added, [], 'put away: not put back');
  assert.deepEqual(settleHome({ home: away, placed: [] }, ['trophy-echo']).added, ['trophy-echo'], 'never placed: placed');
  assert.deepEqual(settleHome({ home: first.home, placed: [] }, []).placed.sort(), ['trophy-echo', 'trophy-lich'], 'trophies in the room count as placed');
});

test('checkHomeSet: sanitize, validate with the owner, settle; an unknown owner or trophy list skips that check', () => {
  const owned = new Set(['rag-stick']);
  const ok = checkHomeSet({ ...defaultHome(), extra: 1 }, { owned, earned: ['trophy-echo'], placed: [] });
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.placed, ['trophy-echo']);
  assert.equal('extra' in ok.home, false);
  const stand = defaultHome();
  stand.objects.find((o) => o.kind === 'stand').data.loadout = { head: 'diamond-circlet' };
  assert.equal(checkHomeSet(stand, { owned, earned: [] }).ok, false);
  assert.equal(checkHomeSet(stand, {}).ok, true, 'no owner given: not checked');
  const wall = defaultHome();
  wall.objects.find((o) => o.ref === 'painting').y = 1.5;
  assert.match(describeHomeErrors(checkHomeSet(wall, {}).errors), /Outside the wall/, 'a fractional height is refused');
  assert.match(describeHomeErrors([1, 2, 3, 4, 5].map((n) => ({ path: 'p' + n, message: 'm' + n }))), /m1 \(p1\); m2 \(p2\); m3 \(p3\); and 2 more/);
});

test('normalizeGuestbookText: trimmed, control characters dropped, 1..280 characters (counted as characters)', () => {
  assert.equal(normalizeGuestbookText('  hi \u0007there  '), 'hi there');
  assert.equal(normalizeGuestbookText('a\r\n\r\n\r\n\r\nb'), 'a\n\nb');
  assert.equal(normalizeGuestbookText('x'.repeat(GUESTBOOK.maxText)).length, 280);
  assert.equal(normalizeGuestbookText('\u{1F600}'.repeat(280)).length, 560, 'emoji count once');
  for (const bad of ['', ' \n\t ', '\u0000', 'x'.repeat(281), null, undefined, 5, {}]) assert.throws(() => normalizeGuestbookText(bad), (e) => e.code === 'bad_text');
});
