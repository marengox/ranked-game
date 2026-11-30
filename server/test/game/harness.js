// The original game tests drove the internal app's handler (mounted at /ranked, identity in X-Forwarded-User). This
// harness serves the real /play/api routes (api/play.js) the same way, with an engine built from the test's own store,
// game and clock, so those tests run unchanged in spirit. Sign-in through sessions is covered by test/game/play-api.test.js.
import { PLAYERS } from '../../src/engine/rules.js';
import { readBoard } from '../../src/engine/view.js';
import { readVersions, readActivity } from '../../src/engine/processing.js';
import { createSky } from '../../src/engine/sky.js';
import { createGame, createDemoGame, PgGameStore } from '../../src/game/index.js';
import { demoBoard } from '../../src/demo/demo.js';
import { playRoutes } from '../../src/api/play.js';
import { readJson, sameOrigin } from '../../src/http/util.js';

export const LAUNCH_WEEK = '2026-11-13';
const compiled = playRoutes.map((route) => {
  const names = [];
  const pattern = route.path.replace(/:([a-z]+)/g, (_, name) => { names.push(name); return '([^/]+)'; });
  return { ...route, regex: new RegExp(`^${pattern}$`), names };
});
const json = (res, status, body) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(body)); };

export function createHandler({ store = null, game = undefined, sky = createSky({ fetchFn: null }), live = null, now = () => new Date(), prefix = '/ranked', log = () => {} } = {}) {
  const liveGame = game !== undefined ? game : store ? createGame({ db: new PgGameStore(store), board: () => readBoard(store, now()), launchWeek: LAUNCH_WEEK, now, log }) : null;
  let demo = null;
  const engine = {
    store, game: liveGame, sky, live, now, refresh: async () => {},
    versions: () => readVersions(store, { now, game: liveGame }), activity: () => readActivity(store, { now, game: liveGame }),
    demoGame: () => (demo ??= createDemoGame({ demoBoard, log })),
  };
  return async (req, res) => {
    const outer = new URL(req.url, 'http://localhost');
    if (!outer.pathname.startsWith(`${prefix}/api/`)) { json(res, 404, { ok: false, error: 'Not found' }); return; }
    const url = new URL(`/play${outer.pathname.slice(prefix.length)}${outer.search}`, 'http://localhost');
    const email = typeof req.headers['x-forwarded-user'] === 'string' ? req.headers['x-forwarded-user'].trim().toLowerCase() : '';
    if (!email && store) { req.resume(); json(res, 401, { ok: false, error: 'Authentication required' }); return; }
    const player = PLAYERS.find((p) => p.email === email);
    const method = req.method === 'HEAD' ? 'GET' : req.method;
    if (method !== 'GET' && !sameOrigin(req, 'http://localhost')) { req.resume(); json(res, 403, { ok: false, error: 'Cross-site request rejected' }); return; }
    let params = null;
    const route = compiled.find((r) => {
      if (r.method !== method) return false;
      const m = r.regex.exec(url.pathname);
      if (!m) return false;
      params = Object.fromEntries(r.names.map((n, i) => [n, decodeURIComponent(m[i + 1])]));
      return true;
    });
    if (!route) { req.resume(); json(res, compiled.some((r) => r.regex.test(url.pathname)) ? 405 : 404, { ok: false, error: compiled.some((r) => r.regex.test(url.pathname)) ? 'Method not allowed' : 'Not found' }); return; }
    let body;
    await route.handler({
      req, res, url, params, db: store?.pool ?? null, log, engine, demoOnly: !store, me: player ?? null,
      user: { id: player?.userId ?? -1, email, name: null, role: 'member' },
      body: async () => (body ??= await readJson(req)),
    });
  };
}
