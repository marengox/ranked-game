// The engine wired for one app instance: the Store, the game, the sky, live updates and the processing loop (source
// jobs, publication, grants). createApp() uses engineFor() to share one per database; index.js starts its background
// work. Judges are optional: without the providers module or an AI key, events wait unjudged.
import { Store } from './store.js';
import { launchDay, loadEngine, scoringRoster } from './config.js';
import { createBoardSnapshot } from './board-snapshot.js';
import { createProcessing, readVersions, readActivity } from './processing.js';
import { createLive } from './live.js';
import { createSky } from './sky.js';
import { createSourceHandlers, reconcileSources } from './sources.js';
import { createJudge } from './judge.js';
import { createEvaluator } from './relevance.js';
import { loadJudges } from './judge-runner.js';
import { readSettings } from '../core/settings.js';
import { judgeContext } from '../context/index.js';
import { createGame, createDemoGame, launchWeekFrom, PgGameStore } from '../game/index.js';
import { createPresence } from '../game/presence.js';
import { hallTables } from '../game/shared/halls.js';
import { createTableManager } from '../game/tables/index.js';
import { demoBoard } from '../demo/demo.js';
import { createJob, scheduleJob } from '../jobs/scheduler.js';
import { createConnectorHost } from '../connectors/host.js';

// Judge context (brief, customers, documents, pages, MCP): { context, contextText } for the evaluator. Never throws.
const judgeContextFields = (deps) => { const { context, contextText, tools } = judgeContext(deps); return { context, contextText, tools }; };

// connectors: extra source adapters ({ id, sources(ctx), reconcile(ctx) }) on top of the enabled connectors of the
// registry (connectors/host.js). judge: a judge to use instead of the configured AI providers (tests).
export function createEngine({ db, keys = null, log = () => {}, fetch = globalThis.fetch, now = () => new Date(), connectors = [], judge: givenJudge = null, appUrl = '' }) {
  const store = new Store(db, { now });
  let launchWeek = null, configKey, configVersion = 0, refreshing;
  const boardSnapshot = createBoardSnapshot(store, { now, configVersion: () => configVersion });
  store.boardSnapshot = boardSnapshot; // shared Store supplied to connector feeds
  const gameDb = new PgGameStore(store);
  const tables = createTableManager({ now });
  tables.setCatalog((place) => {
    if (typeof place !== 'string' || !place.startsWith('hall/')) return null;
    const list = hallTables(place.slice('hall/'.length));
    return list.length ? list.map((t) => ({
      id: t.tableId, game: t.game, label: t.label, maxSeats: t.maxSeats,
      meta: { space: t.space, level: t.level, seatKeys: t.seatKeys },
    })) : null;
  });
  const presence = createPresence({
    now, readHome: (owner) => gameDb.home(owner),
    isPlayer: async (id) => (await db.query('SELECT 1 FROM players WHERE active AND id = $1', [id])).rows.length > 0,
    onLeave: (playerId, place) => tables.onPlayerLeave(playerId, place),
  });
  const game = createGame({
    db: gameDb, board: async () => (await boardSnapshot()).board, now, log,
    launchWeek: () => launchWeek ?? launchWeekFrom(''), onHomeChanged: presence.homeChanged,
  });
  const sky = createSky({ fetchFn: fetch, fallback: async () => (await readSettings(db))['company.office'] });
  let demoGame = null;
  let processing = null, live = null, stops = [], judge = givenJudge, idle = null;

  // Connector sources live in one stable handlers object, rebuilt in place when connectors change.
  const handlers = {};
  let current = null;
  Object.defineProperty(handlers, 'reconcileKeys', { enumerable: false, value: () => current?.reconcileKeys() ?? [] });
  const request = (key, payload, options) => (processing ?? (idle ??= createProcessing({ store, game, handlers, now, log }))).request(key, payload, options);
  // A connector's wake (new awards landed) publishes at once: the LP update need not wait for the next poll.
  const wake = () => { processing?.publish().catch((error) => log('ranked_publication_failed', { error: error.message })); };
  const host = createConnectorHost({ db, keys, fetch, log, now, appUrl, store, judge: () => judge, wake,
    request: async (...args) => { if (!current) await reloadConnectors(); return request(...args); } });

  function rebuildHandlers() {
    current = createSourceHandlers({ store, judge, company: host.goals(), connectors: [...connectors, ...host.adapters()], now, log });
    for (const key of Object.keys(handlers)) delete handlers[key];
    Object.assign(handlers, current);
  }
  // Re-reads enabled connectors, their settings and secrets; rebuilds sources, jobs and feeds.
  async function reloadConnectors() {
    await host.reload().catch((error) => log('connectors_load_failed', { error: error.stack || error.message }));
    rebuildHandlers();
  }

  // Coalesce concurrent readers without hiding an admin edit behind a timer.
  function refresh() {
    return refreshing ??= loadEngine(db, { now: now() }).then(({ settings, seasons }) => {
      launchWeek = launchWeekFrom(settings['game.launchWeek']);
      const key = JSON.stringify([settings['rules.scoring'], settings['rules.tiers'], settings['company.timezone'], settings['company.weekClose'], scoringRoster(), seasons, launchDay()]);
      if (key !== configKey) { configKey = key; configVersion++; }
      return settings;
    }).finally(() => { refreshing = null; });
  }

  async function buildJudge() {
    const judges = await loadJudges({ db, keys, fetch, log });
    if (!judges) return null;
    const settings = await readSettings(db);
    const ai = await judges.runner.settings?.().catch(() => null);
    const evaluator = createEvaluator({ runner: judges.runner, prompts: judges.prompts, company: settings['company.name'] || 'the company', threshold: ai?.gate?.threshold ?? 0.5, enrich: host.enrich, history: (q) => store.prospectHistory(q), conversations: (q) => store.priorConversations(q), log, ...judgeContextFields({ db, keys, fetch, log }) });
    return createJudge({ runner: judges.runner, prompts: judges.prompts, evaluator });
  }

  const versions = () => readVersions(store, { now, game });
  const activity = () => readActivity(store, { now, game });

  return {
    store, game, presence, tables, sky, refresh, boardSnapshot, versions, activity, now, connectors: host, reloadConnectors, request,
    get handlers() { return handlers; },
    // Uses this judge from now on (tests use a fake runner; null goes back to unjudged events).
    useJudge(next) { judge = next; if (current) rebuildHandlers(); },
    get processing() { return processing; },
    get live() { return live; },
    demoGame: () => (demoGame ??= createDemoGame({ demoBoard, log })),
    // Background work: the processing loop, live updates, and a reconcile pass every intervalMs.
    async start({ intervalMs = 5 * 60_000 } = {}) {
      if (processing) return;
      await refresh();
      if (!judge) judge = await buildJudge().catch((error) => { log('ranked_judge_unavailable', { error: error.message }); return null; });
      await reloadConnectors();
      processing = createProcessing({ store, game, handlers, feed: host.feed, now, log });
      live = createLive({ versions: processing.versions, activity: processing.activity, log });
      const reconcile = createJob('ranked_reconcile', async () => { await refresh(); await reconcileSources(processing, handlers); return { ok: true }; }, log);
      processing.start();
      host.startJobs();
      stops.push(scheduleJob(reconcile, { initialMs: 60_000, intervalMs }));
    },
    close() {
      for (const stop of stops) stop();
      stops = [];
      host.close();
      presence.close();
      tables.close();
      live?.close();
      processing?.close();
    },
  };
}

// One engine per database, shared by every request of the app.
const engines = new WeakMap();
export function engineFor({ db, keys, log, fetch, config = null }) {
  if (!engines.has(db)) engines.set(db, createEngine({ db, keys, log, fetch, appUrl: config?.appUrl ?? '' }));
  return engines.get(db);
}
