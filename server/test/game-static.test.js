// The game (game/dist) is served at /play/, separately from the web app and from the API under /play/api/.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './helpers.js';

test('the game is served at /play/ with the web app\'s caching rules, and /play/api/ stays API', async (t) => {
  const app = await startApp();
  t.after(() => app.close());
  const c = app.client();

  const bare = await c.get('/play?demo=1');
  assert.equal(bare.status, 301);
  assert.equal(bare.location, '/play/?demo=1');

  const page = await c.get('/play/');
  assert.equal(page.status, 200);
  assert.match(page.data, /Ranked game/);
  assert.equal(page.headers.get('cache-control'), 'no-cache');
  assert.match(page.headers.get('content-type'), /text\/html/);
  assert.equal(page.headers.get('x-content-type-options'), 'nosniff');

  const route = await c.get('/play/home/ada'); // client-side paths fall back to the game's page, not the dashboard's
  assert.equal(route.status, 200);
  assert.match(route.data, /Ranked game/);

  const asset = await c.get('/play/assets/index-abc123.js');
  assert.equal(asset.status, 200);
  assert.equal(asset.headers.get('cache-control'), 'public, max-age=31536000, immutable');
  assert.match(asset.headers.get('content-type'), /javascript/);

  assert.equal((await c.get('/play/assets/missing.js')).status, 404);

  // The game's API is never answered with the game's page: unknown routes are JSON 404s (the game then uses its demo fixture).
  const api = await c.get('/play/api/board');
  assert.equal(api.status, 404);
  assert.equal(api.data.error.code, 'not_found');

  // The dashboard keeps its own page.
  const web = await c.get('/admin');
  assert.equal(web.status, 200);
  assert.match(web.data, /<div id="root">/);
});
