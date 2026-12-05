// The seams that make the game a product: the company's time zone, its branding, its rule book and its players.
import test from 'node:test';
import assert from 'node:assert/strict';
import { gameZone, setGameZone, zoneOfBoard, zoneAbbr, DEFAULT_ZONE } from '../src/data/zone.js';
import { normalizeBranding, loadBranding, DEFAULT_BRANDING, BRANDING_URL } from '../src/data/branding.js';
import { rulesSource, RULES_URL } from '../src/hud/rules/source.js';
import { PLAYERS, syncPlayers, isPlayer, PLAYER_COLORS } from '../src/game/world.js';
import { defaultAppearance, validateAppearance, DEFAULT_APPEARANCE } from '../src/game/appearance.js';
import { gameDayOf } from '../src/data/lp-events.js';

const json = (status, body, type = 'application/json') => ({ ok: status < 400, status, headers: { get: () => type }, json: async () => body, text: async () => String(body) });

test('zone: the board names the company zone; unknown names are ignored; the game day follows it', () => {
  assert.equal(gameZone(), DEFAULT_ZONE);
  assert.equal(zoneOfBoard({ zone: 'Europe/Berlin' }), 'Europe/Berlin');
  assert.equal(zoneOfBoard({}), null);
  assert.equal(setGameZone('Not/AZone'), false);
  assert.equal(setGameZone(null), false);
  const at = '2026-12-01T17:30:00Z'; // 09:30 in Los Angeles, 18:30 in Berlin
  assert.equal(gameDayOf(at), '2026-12-01');
  assert.equal(setGameZone('Europe/Berlin'), true);
  assert.equal(gameZone(), 'Europe/Berlin');
  assert.equal(gameDayOf(at), '2026-12-02', 'after 16:00 company time the next game day has begun');
  assert.match(zoneAbbr(at), /CET|GMT\+1/);
  setGameZone(DEFAULT_ZONE);
});

test('branding: GET /api/branding, field by field fallbacks, never a script URL', async () => {
  assert.deepEqual(normalizeBranding(null), { ...DEFAULT_BRANDING });
  const b = normalizeBranding({ productName: '  Leaderboard ', companyName: 'Northwind Labs', accentColor: '#4F46E5', logoUrl: '/branding/logo?v=1', faviconUrl: 'javascript:alert(1)' });
  assert.deepEqual(b, { productName: 'Leaderboard', companyName: 'Northwind Labs', accentColor: '#4f46e5', homeUrl: null, logoUrl: '/branding/logo?v=1', faviconUrl: null });
  assert.equal(normalizeBranding({ homeUrl: 'https://intranet.northwind.example/' }).homeUrl, 'https://intranet.northwind.example/');
  for (const bad of ['javascript:alert(1)', '//evil.example/', 'data:text/html,x']) assert.equal(normalizeBranding({ homeUrl: bad }).homeUrl, null, bad);
  assert.equal(normalizeBranding({ accentColor: 'red', logoUrl: '//evil.example/x.png' }).accentColor, null);
  assert.equal(normalizeBranding({ logoUrl: '//evil.example/x.png' }).logoUrl, null);
  const calls = [];
  const got = await loadBranding({ fetchFn: async (url) => { calls.push(url); return json(200, { productName: 'Ranked at Northwind' }); } });
  assert.deepEqual(calls, [BRANDING_URL]);
  assert.equal(got.productName, 'Ranked at Northwind');
  assert.deepEqual(await loadBranding({ fetchFn: async () => json(404, {}) }), { ...DEFAULT_BRANDING });
  assert.deepEqual(await loadBranding({ fetchFn: async () => { throw new Error('down'); } }), { ...DEFAULT_BRANDING });
  assert.deepEqual(await loadBranding({ offline: true, fetchFn: () => assert.fail('no request offline') }), { ...DEFAULT_BRANDING });
});

test('rule book: the server\'s book when it has one (markdown or JSON), else the bundled default', async () => {
  const fallback = '# Default {#start "Start"}\n';
  const book = '# House rules {#start "Start"}\n\nHello.\n';
  const urls = [];
  assert.equal(await rulesSource({ fallback, fetchFn: async (u) => { urls.push(u); return json(200, book, 'text/markdown'); } }), book);
  assert.deepEqual(urls, [RULES_URL]);
  assert.equal(await rulesSource({ fallback, fetchFn: async () => json(200, { markdown: book }) }), book);
  assert.equal(await rulesSource({ fallback, fetchFn: async () => json(404, {}) }), fallback);
  assert.equal(await rulesSource({ fallback, fetchFn: async () => json(200, '<html>index</html>', 'text/html') }), fallback, 'a page that is not a book');
  assert.equal(await rulesSource({ fallback, fetchFn: async () => { throw new Error('down'); } }), fallback);
});

test('players: the demo four are known; any other board player joins with a colour and a stable look', () => {
  for (const id of ['ada', 'ben', 'cleo', 'dev']) assert.ok(isPlayer(id) && DEFAULT_APPEARANCE[id], id);
  syncPlayers([{ id: 'ada', name: 'Ada L.' }, { id: 'sam', name: 'Sam' }, { id: 'sam', name: 'Sam' }]);
  assert.equal(PLAYERS.find((p) => p.id === 'ada').name, 'Ada L.');
  const sam = PLAYERS.find((p) => p.id === 'sam');
  assert.equal(sam.color, PLAYER_COLORS[0]);
  assert.equal(PLAYERS.filter((p) => p.id === 'sam').length, 1);
  assert.ok(isPlayer('sam'));
  const look = defaultAppearance('sam');
  assert.deepEqual(look, defaultAppearance('sam'), 'stable');
  assert.deepEqual(validateAppearance(look), look, 'a valid appearance');
  assert.notDeepEqual(defaultAppearance('sam'), defaultAppearance('alex'));
});
