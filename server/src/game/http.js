// The game's HTTP API, under /ranked/api/game (auth, same-site and body parsing come from server.js):
//   GET  api/game                -> { launchWeek, version, me, inventory, loadouts, appearances, portraits, locations, seen }; ETag, 304 on If-None-Match
//   GET  api/game/events?since=N -> { version, events }: the event log after version N (at most 500)
//   POST api/game/actions        { type, v, key, baseVersion, payload } -> { ok, version, duplicate, noop, event, game }
//   GET  api/home/<player>       -> { home, version, guestbook, earned, me, gameVersion }: anyone may read any home; ETag, 304
//   GET  api/portraits/<player>.png -> the player's portrait (image/png), any signed-in internal user (the Dashboard reads it); ETag, 304;
//                                  404 until the player's game has posted one; demo data serves a placeholder
//   PUT  api/game/loadout        { slot, item, baseVersion? } -> { ok, loadout, version, game }   (= the equip action)
// Home actions (home.set, guestbook.sign, guestbook.delete) also answer with `home`: the payload of the home they are about
// (yours for home.set and guestbook.delete, the host's for guestbook.sign), refusals included. A refusal of an invalid
// home carries `errors: [{ path, message }]`.
// Every refusal is { ok: false, error, code, game }: the caller's fresh state comes with it, so a client can show the
// truth at once (a stale version, an item it thought it owned). ?demo=1 (and no database) uses the in-memory game.
import { fail } from '../engine/store.js';
import { PLAYERS } from '../engine/rules.js';
import { CATALOG_TAG } from './index.js';
import { placeholderPng } from './portrait.js';

export const isGamePath = (path) => path === '/api/game' || path.startsWith('/api/game/');
export const isPortraitPath = (path) => path.startsWith('/api/portraits/');
export const isHomePath = (path) => path === '/api/home' || path.startsWith('/api/home/');
// Read live: players come from the database (engine/config.js).
const PLAYER_IDS = { has: (id) => PLAYERS.some((p) => p.id === id) };
// The owner of the home an action is about, when it is one of the home actions.
const homeOf = (request, meId) => {
  if (request.type === 'guestbook.sign') return PLAYER_IDS.has(request.payload?.host) ? request.payload.host : null;
  return ['home.set', 'guestbook.delete'].includes(request.type) ? meId : null;
};
const etagOf = (game, version, me) => `"g${version}-${game.launchWeek}-${CATALOG_TAG}-${me ?? 'anyone'}"`;
const matches = (header, tag) => typeof header === 'string' && header.split(',').map((t) => t.trim().replace(/^W\//, '')).includes(tag);

// GET api/home/<player>: the home, its version, the guestbook (newest first) and the trophies the owner has earned.
// Earned trophies that were never placed are placed first, so every visitor sees them.
export async function handleHome(req, res, { path, me, game, json }) {
  if (!game) { req.resume(); json(res, 503, { ok: false, error: 'The game is not available' }); return; }
  const match = /^\/api\/home\/([a-z][a-z0-9_-]*)$/.exec(path);
  if (!match || !PLAYER_IDS.has(match[1])) { req.resume(); json(res, 404, { ok: false, error: 'No such home' }); return; }
  if (req.method !== 'GET' && req.method !== 'HEAD') { req.resume(); json(res, 405, { ok: false, error: 'Method not allowed' }); return; }
  const owner = match[1], meId = me?.id ?? null;
  await game.ensureFresh();
  await game.settle(owner);
  const tag = `"h${await game.version()}-${CATALOG_TAG}-${owner}-${meId ?? 'anyone'}"`;
  if (matches(req.headers['if-none-match'], tag)) { res.writeHead(304, { ETag: tag, 'Cache-Control': 'no-store' }); res.end(); return; }
  res.setHeader('ETag', tag);
  json(res, 200, await game.home(owner, meId));
}

// GET api/portraits/<player>.png: the picture the player's game posted ('portrait' action). Revalidated on every request
// (Cache-Control: private, no-cache, with an ETag), so a new look shows at once and an unchanged one costs a 304.
export async function handlePortrait(req, res, { path, game, demo, json }) {
  req.resume();
  const match = /^\/api\/portraits\/([a-z][a-z0-9_-]*)\.png$/.exec(path);
  if (!match || !PLAYER_IDS.has(match[1])) { json(res, 404, { ok: false, error: 'No such portrait' }); return; }
  if (req.method !== 'GET' && req.method !== 'HEAD') { json(res, 405, { ok: false, error: 'Method not allowed' }); return; }
  let tag, body;
  if (demo || !game) { tag = '"p-placeholder"'; body = placeholderPng(); } else {
    const portrait = await game.portrait(match[1]);
    if (!portrait) { json(res, 404, { ok: false, error: 'No portrait yet' }); return; }
    tag = `"p${portrait.sha}"`; body = portrait.png;
  }
  const headers = { ETag: tag, 'Cache-Control': 'private, no-cache' };
  if (matches(req.headers['if-none-match'], tag)) { res.writeHead(304, headers); res.end(); return; }
  res.writeHead(200, { ...headers, 'Content-Type': 'image/png', 'Content-Length': body.length });
  res.end(req.method === 'HEAD' ? undefined : body);
}

export async function handleGame(req, res, { path, url, me, game, sameSite, readBody, json }) {
  if (!game) { req.resume(); json(res, 503, { ok: false, error: 'The game is not available' }); return; }
  const meId = me?.id ?? null;
  if (req.method === 'GET' || req.method === 'HEAD') {
    if (path === '/api/game') {
      await game.ensureFresh();
      const version = await game.version();
      const tag = etagOf(game, version, meId);
      if (matches(req.headers['if-none-match'], tag)) { res.writeHead(304, { ETag: tag, 'Cache-Control': 'no-store' }); res.end(); return; }
      const body = await game.state(meId);
      res.setHeader('ETag', etagOf(game, body.version, meId));
      json(res, 200, body); return;
    }
    if (path === '/api/game/events') {
      const since = Number(url.searchParams.get('since') ?? 0);
      if (!Number.isInteger(since) || since < 0) throw fail(400, 'since must be a version number');
      // A portrait event carries its picture (so the log can be replayed); it is not sent here.
      const events = (await game.db.events({ since, limit: 500 })).map((e) => (e.type === 'portrait' ? { ...e, payload: { ...e.payload, png: undefined } } : e));
      json(res, 200, { version: await game.version(), events }); return;
    }
    json(res, 404, { ok: false, error: 'Not found' }); return;
  }
  const action = path === '/api/game/actions' && req.method === 'POST' ? 'actions' : path === '/api/game/loadout' && req.method === 'PUT' ? 'loadout' : null;
  if (!action) { req.resume(); json(res, path === '/api/game/actions' || path === '/api/game/loadout' ? 405 : 404, { ok: false, error: path === '/api/game/actions' || path === '/api/game/loadout' ? 'Method not allowed' : 'Not found' }); return; }
  if (!sameSite(req)) { req.resume(); throw fail(403, 'Cross-site request rejected'); }
  if (!meId) { req.resume(); throw fail(403, 'Only players can change the game'); }
  const body = await readBody(req);
  const request = action === 'loadout'
    ? { type: 'equip', v: 1, key: typeof body.key === 'string' ? body.key : null, baseVersion: body.baseVersion ?? null, payload: { slot: body.slot, item: body.item ?? null } }
    : { type: body.type, v: body.v ?? 1, key: body.key ?? null, baseVersion: body.baseVersion ?? null, payload: body.payload };
  let result;
  try { result = await game.act(meId, request); } catch (error) {
    if (!Number.isInteger(error.status) || error.status >= 500) throw error;
    const owner = homeOf(request, meId);
    json(res, error.status, {
      ok: false, error: error.message, code: error.code ?? null, ...(error.errors ? { errors: error.errors } : {}),
      game: await game.state(meId), ...(owner ? { home: await game.home(owner, meId) } : {}),
    }); return;
  }
  const state = await game.state(meId);
  const event = result.event ? { version: result.event.version, type: result.event.type, at: result.event.at } : null;
  if (action === 'loadout') { json(res, 200, { ok: true, loadout: state.loadouts[meId], version: state.version, game: state }); return; }
  const owner = homeOf(request, meId);
  json(res, 200, { ok: true, version: state.version, duplicate: Boolean(result.duplicate), noop: Boolean(result.noop), event, game: state, ...(owner ? { home: await game.home(owner, meId) } : {}) });
}
