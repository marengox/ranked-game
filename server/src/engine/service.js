// The engine wired for one app instance: the Store, the game, the sky, live updates and the processing loop (source
// jobs, publication, grants). createApp() uses engineFor() to share one per database; index.js starts its background
// work. Judges are optional: without the providers module or an AI key, events wait unjudged.
import { Store } from './store.js';
import { loadEngine } from './config.js';
import { readBoard } from './view.js';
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
import { demoBoard } from '../demo/demo.js';
import { createJob, scheduleJob } from '../jobs/scheduler.js';

// Judge context (brief, customers, documents, pages, MCP): { context, contextText } for the evaluator. Never throws.
const judgeContextFields = (deps) => { const { context, contextText } = judgeContext(deps); return { context, contextText }; };

export function createEngine({ db, keys = null, log = () => {}, fetch = globalThis.fetch, now = () => new Date(), connectors = [] }) {
  const store = new Store(db, { now });
  let launchWeek = null;
  const game = createGame({ db: new PgGameStore(store), board: () => readBoard(store, now()), now, log, launchWeek: () => launchWeek ?? launchWeekFrom('') });
  const sky = createSky({ fetchFn: fetch, fallback: async () => (await readSettings(db))['company.office'] });
  let demoGame = null;
  let processing = null, live = null, stops = [], judge = null;

  // Refreshes players, rules and the calendar from Postgres; cheap enough to run before every engine read.
  async function refresh() {
    const { settings } = await loadEngine(db);
    launchWeek = launchWeekFrom(settings['game.launchWeek']);
    return settings;
  }

  async function buildJudge() {
    const judges = await loadJudges({ db, keys, fetch, log });
    if (!judges) return null;
    const settings = await readSettings(db);
    const ai = await judges.runner.settings?.().catch(() => null);
    const evaluator = createEvaluator({ runner: judges.runner, prompts: judges.prompts, company: settings['company.name'] || 'the company', threshold: ai?.gate?.threshold ?? 0.5, history: (q) => store.prospectHistory(q), log, ...judgeContextFields({ db, keys, fetch, log }) });
    return createJudge({ runner: judges.runner, prompts: judges.prompts, evaluator });
  }

  const versions = () => readVersions(store, { now, game });
  const activity = () => readActivity(store, { now, game });

  return {
    store, game, sky, refresh, versions, activity, now,
    get processing() { return processing; },
    get live() { return live; },
    demoGame: () => (demoGame ??= createDemoGame({ demoBoard, log })),
    // Background work: the processing loop, live updates, and a reconcile pass every intervalMs.
    async start({ intervalMs = 5 * 60_000 } = {}) {
      if (processing) return;
      await refresh();
      judge = await buildJudge().catch((error) => { log('ranked_judge_unavailable', { error: error.message }); return null; });
      const handlers = createSourceHandlers({ store, judge, connectors, now, log });
      processing = createProcessing({ store, game, handlers, now, log });
      live = createLive({ versions: processing.versions, activity: processing.activity, log });
      const reconcile = createJob('ranked_reconcile', async () => { await refresh(); await reconcileSources(processing, handlers); return { ok: true }; }, log);
      processing.start();
      stops.push(scheduleJob(reconcile, { initialMs: 60_000, intervalMs }));
    },
    close() {
      for (const stop of stops) stop();
      stops = [];
      live?.close();
      processing?.close();
    },
  };
}

// One engine per database, shared by every request of the app.
const engines = new WeakMap();
export function engineFor({ db, keys, log, fetch }) {
  if (!engines.has(db)) engines.set(db, createEngine({ db, keys, log, fetch }));
  return engines.get(db);
}
