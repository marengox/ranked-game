// The game's API at /play/api/* (the game is served at /play/ and fetches relative paths). Same paths and payloads as
// the internal app's /ranked/api/*: errors are { ok: false, error } and the game handlers write their own responses
// (ETags, 304s, images, the live event stream). Identity is the signed-in user's player (players.user_id), not a proxy
// header. ?demo=1 serves the Northwind Labs demo board and an in-memory demo game.
//   GET  /play/api/me                      -> { email, player, name }
//   GET  /play/api/board                   -> the board (engine/view.js readBoard)
//   GET  /play/api/players/<id>/week?week= -> one player's items in a week
//   GET  /play/api/sky?lat=&lon=           -> the weather for the game's sky
//   GET  /play/api/world                   -> the district and shared office weather
//   GET  /play/api/live | versions | activity
//   GET  /play/api/game, /play/api/game/events, POST /play/api/game/actions, PUT /play/api/game/loadout (game/http.js)
//   GET  /play/api/home/<id>, /play/api/portraits/<id>.png
import { googleWarnings } from '../connectors/connections.js';
import { SECURITY_HEADERS } from '../http/util.js';
import { PLAYERS } from '../engine/rules.js';
import { scoringRoster } from '../engine/config.js';
import { readPlayerWeek } from '../engine/view.js';
import { parseLocation } from '../engine/sky.js';
import { readWorldWeather } from '../engine/world-weather.js';
import { readDistrict } from '../game/addresses.js';
import { estateStage } from '../game/shared/estate.js';
import { engineFor } from '../engine/service.js';
import { demoBoard, demoItems } from '../demo/demo.js';
import { handleGame, handleHome, handlePortrait } from '../game/http.js';

const json = (res, status, body) => {
  if (res.headersSent) return;
  res.writeHead(status, { ...SECURITY_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
};
const fail = (status, message) => Object.assign(new Error(message), { status });

// Wraps a handler: refreshes the engine, resolves the player, answers errors in the game's shape.
// open: 'player' (players only, or ?demo=1), 'user' (any signed-in user).
const route = (method, path, open, work) => ({
  method, path, auth: 'user',
  async handler(ctx) {
    const engine = ctx.engine ?? engineFor(ctx);
    try {
      const settings = await engine.refresh();
      const me = ctx.me !== undefined ? ctx.me : PLAYERS.find((p) => p.userId === ctx.user.id) ?? null;
      const preview = ctx.url.searchParams.get('demo') === '1' || Boolean(ctx.demoOnly);
      if (open === 'player' && !me && !preview) throw fail(403, 'Ranked is only open to its players');
      const result = await work({ ...ctx, engine, settings, me, preview, gamePath: ctx.url.pathname.slice('/play'.length) });
      if (result !== undefined) json(ctx.res, 200, result);
    } catch (error) {
      const status = Number.isInteger(error.status) ? error.status : 500;
      if (status >= 500) ctx.log('ranked_error', { path: ctx.url.pathname, error: error.stack || error.message });
      if (!ctx.res.headersSent) json(ctx.res, status, { ok: false, error: status >= 500 ? 'Server error' : error.message });
      else ctx.res.end();
    }
  },
});

const game = (ctx) => (ctx.preview ? ctx.engine.demoGame() : ctx.engine.game);
const gameArgs = (ctx) => ({ path: ctx.gamePath, url: ctx.url, me: ctx.me, game: game(ctx), sameSite: () => true, readBody: () => ctx.body(), json });
const demoVersions = { boardVersion: 'demo', gameVersion: 'demo', activityVersion: 'demo' };

export const playRoutes = [
  route('GET', '/play/api/me', 'user', async ({ db, user, me }) => ({
    email: user.email, player: me?.id ?? null, name: me?.name ?? user.name ?? null,
    googleWarning: (await googleWarnings(db, user.id)).length > 0,
  })),
  route('GET', '/play/api/board', 'player', async ({ engine, preview, req, res }) => {
    if (preview) return demoBoard();
    const snapshot = await engine.boardSnapshot();
    const gzip = String(req.headers['accept-encoding'] ?? '').split(',').some((part) => {
      const [encoding, quality] = part.trim().split(/\s*;\s*/);
      return encoding.toLowerCase() === 'gzip' && (!quality || Number(quality.replace(/^q=/i, '')) > 0);
    });
    res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
      Vary: 'Accept-Encoding', ...(gzip ? { 'Content-Encoding': 'gzip' } : {}) });
    res.end(gzip ? snapshot.gzip : snapshot.json);
  }),
  route('GET', '/play/api/players/:id/week', 'player', async ({ engine, preview, params, url }) => {
    if (preview) return demoItems(params.id);
    if (!scoringRoster().some((p) => p.id === params.id)) throw fail(404, 'No such player');
    const week = url.searchParams.get('week');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(week ?? '')) throw fail(400, 'Week must be a date');
    return readPlayerWeek(engine.store, params.id, week, engine.now());
  }),
  route('GET', '/play/api/sky', 'player', async ({ engine, preview, url }) => {
    const where = parseLocation(url.searchParams);
    if (where.error) throw fail(400, where.error);
    return preview ? { weather: 'clear', intensity: 0, at: new Date().toISOString(), source: 'none', location: null } : engine.sky.read(where.location);
  }),
  route('GET', '/play/api/world', 'player', async ({ db, settings, engine, preview, url }) => {
    const streetOnly = url.searchParams.get('district') === '1';
    if (preview) {
      const homes = new Map((await engine.demoGame().db.homes()).map(h => [h.player, estateStage(h.home)]));
      const addresses = demoBoard().players.map(({ id }, slot) => ({ id, slot, stage: homes.get(id) ?? 0 }));
      const district = { seed: 'demo', addresses };
      return streetOnly ? { district } : { district, weather: await readWorldWeather({ now: engine.now }) };
    }
    const street = readDistrict(db, { street: true });
    if (streetOnly) return { district: await street };
    const [district, weather] = await Promise.all([
      street,
      readWorldWeather({ office: settings['company.office'], regions: settings['company.regions'], sky: engine.sky, now: engine.now }),
    ]);
    return { district, weather };
  }),
  route('GET', '/play/api/live', 'player', async ({ engine, preview, req, res }) => {
    if (preview || !engine.live) { res.writeHead(204, { 'Cache-Control': 'no-store' }); res.end(); return undefined; }
    await engine.live.attach(req, res);
    return undefined;
  }),
  route('GET', '/play/api/versions', 'player', ({ engine, preview }) => (preview ? demoVersions : engine.versions())),
  route('GET', '/play/api/activity', 'player', ({ engine, preview }) => (preview
    ? { version: 'demo', updatedAt: new Date().toISOString(), counts: { detected: 0, judging: 0, delayed: 0 }, items: [] }
    : engine.activity())),
  ...['/play/api/game', '/play/api/game/events'].map((path) => route('GET', path, 'player', async (ctx) => { await handleGame(ctx.req, ctx.res, gameArgs(ctx)); })),
  route('POST', '/play/api/game/actions', 'player', async (ctx) => { await handleGame(ctx.req, ctx.res, gameArgs(ctx)); }),
  route('PUT', '/play/api/game/loadout', 'player', async (ctx) => { await handleGame(ctx.req, ctx.res, gameArgs(ctx)); }),
  route('GET', '/play/api/home/:id', 'player', async (ctx) => { await handleHome(ctx.req, ctx.res, { path: ctx.gamePath, me: ctx.me, game: game(ctx), json }); }),
  // Portraits: any signed-in user may read them (the dashboards show them too).
  route('GET', '/play/api/portraits/:file', 'user', async (ctx) => { await handlePortrait(ctx.req, ctx.res, { path: ctx.gamePath, game: ctx.engine.game, demo: ctx.preview, json }); }),
];
