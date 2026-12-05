// The connector host: one per engine. It builds a context for each enabled connector, turns them into source
// adapters for engine/sources.js, schedules their jobs, composes their feeds, picks the enrich function, and answers
// their webhooks. reload() rebuilds everything after an admin change.
import { readSettings } from '../core/settings.js';
import { createJob, scheduleJob } from '../jobs/scheduler.js';
import { enabledConnectors, loadConnectors } from './registry.js';
import { buildContext } from './context.js';
import { recordSuccess, recordError } from './status.js';

export function createConnectorHost({ db, keys, fetch = globalThis.fetch, log = () => {}, now = () => new Date(), appUrl = '', store = null, judge = () => null, request = null, wake = () => {} }) {
  let contexts = new Map(); // id -> ctx (enabled connectors only)
  let feeds = [];
  let stops = [];
  let jobsRunning = false;
  let loaded = false;

  const options = (connector, settings) => ({ connector, db, keys, fetch, log, now, appUrl, store, judge, request, wake, settings });

  // Runs connector work and records the result on the connector's status.
  async function tracked(id, source, work) {
    try {
      const result = await work();
      if (!result?.failed && !result?.error) await recordSuccess(db, id, now()).catch(() => {});
      return result;
    } catch (error) {
      if (!error.transient) await recordError(db, id, source, error.message, now()).catch(() => {});
      throw error;
    }
  }

  function stopJobs() {
    for (const stop of stops) stop();
    stops = [];
  }

  function scheduleJobs() {
    stopJobs();
    for (const [id, ctx] of contexts) {
      for (const job of ctx.connector.jobs ?? []) {
        const minutes = Math.max(1, Number(job.everyMinutes) || 60);
        const runner = createJob(`connector_${id}_${job.name}`, () => tracked(id, `job:${job.name}`, () => job.run(ctx)), log);
        stops.push(scheduleJob(runner, { initialMs: 90_000, intervalMs: minutes * 60_000 }));
      }
    }
  }

  async function reload() {
    const settings = await readSettings(db);
    const enabled = await enabledConnectors(db, { settings });
    const next = new Map();
    for (const connector of enabled) {
      try { next.set(connector.id, await buildContext(options(connector, settings))); } catch (error) {
        log('connector_context_failed', { connector: connector.id, error: error.message });
      }
    }
    for (const feed of feeds) { try { feed.close?.(); } catch { /* closing */ } }
    contexts = next;
    feeds = [];
    for (const ctx of contexts.values()) {
      if (typeof ctx.connector.feed !== 'function') continue;
      try {
        const feed = ctx.connector.feed(ctx);
        if (feed) feeds.push(feed);
      } catch (error) { log('connector_feed_failed', { connector: ctx.id, error: error.message }); }
    }
    loaded = true;
    if (jobsRunning) scheduleJobs();
    return [...contexts.keys()];
  }

  const ensure = async () => { if (!loaded) await reload(); };

  // Adapters for createSourceHandlers: { id, sources(), reconcile() }, handlers wrapped with status tracking.
  function adapters() {
    return [...contexts.values()].map((ctx) => ({
      id: ctx.id,
      sources: () => Object.fromEntries(Object.entries(ctx.connector.sources?.(ctx) ?? {}).map(([prefix, handler]) =>
        [prefix, (payload, info) => tracked(ctx.id, prefix, () => handler(payload, info))])),
      reconcile: () => ctx.connector.reconcile?.(ctx) ?? [],
    }));
  }

  // One feed for createProcessing: calls every connector feed in order. Stable across reloads.
  const all = (method) => async (...args) => { for (const feed of feeds) if (feed[method]) await feed[method](...args); };
  const feed = {
    async needsSeed() {
      for (const f of feeds) if (f.seed && (!f.needsSeed || await f.needsSeed())) return true;
      return false;
    },
    async seed(args) { for (const f of feeds) if (f.seed && (!f.needsSeed || await f.needsSeed())) await f.seed(args); },
    materialize: all('materialize'),
    drain: all('drain'),
    close() { for (const f of feeds) f.close?.(); },
    wait: () => Promise.all(feeds.map((f) => f.wait?.())),
  };

  // The first enabled connector's enrich function, read at call time.
  const enrich = async (event) => {
    for (const ctx of contexts.values()) {
      const fn = ctx.connector.enrich?.(ctx);
      if (fn) return fn(event);
    }
    return null;
  };
  // The first enabled connector's goals provider ({ goals(month), numbers(month) }) for the raid pass, or null:
  // goals are then typed under Admin > Seasons & goals.
  const goals = () => {
    for (const ctx of contexts.values()) {
      const provider = ctx.connector.goals?.(ctx);
      if (provider) return provider;
    }
    return null;
  };
  const hasEnrich = () => [...contexts.values()].some((ctx) => typeof ctx.connector.enrich === 'function' && ctx.connector.enrich(ctx));

  async function webhook(id, req, body, path = '') {
    await ensure();
    const ctx = contexts.get(id);
    if (!ctx?.connector.webhook) return null;
    return tracked(id, path ? `webhook:${path}` : 'webhook', () => ctx.connector.webhook.handle(ctx, req, body, { path }));
  }

  // A context for any connector, enabled or not (admin test, actions, setup flow).
  async function contextFor(connector) {
    await ensure();
    return contexts.get(connector.id) ?? buildContext(options(connector, null));
  }

  return {
    reload, ensure, adapters, feed, enrich, hasEnrich, goals, webhook, contextFor, tracked,
    context: (id) => contexts.get(id) ?? null,
    enabledIds: () => [...contexts.keys()],
    all: loadConnectors,
    startJobs() { jobsRunning = true; scheduleJobs(); },
    close() { jobsRunning = false; stopJobs(); feed.close(); },
  };
}
