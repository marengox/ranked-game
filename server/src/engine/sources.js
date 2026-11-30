// Source handlers for the durable processing seam (processing.js). A source is a key prefix ('github', 'gmail',
// 'raid', ...) and an async handler(payload, { key }) that reads its system, records what it found through the Store,
// and returns {} when done or { retryAt } / { waitingCount } / { failed } to be retried later.
//
// The engine owns the 'raid' source (goals). Connectors (connectors/*, phase 4) add theirs with connector.sources(ctx)
// -> { [prefix]: handler } and say what a full reconcile pass requests with connector.reconcile(ctx) -> [[key, payload]].
import { PLAYERS } from './rules.js';
import { retryResult } from './judge-work.js';
import { runRaid } from './raids.js';

// ctx: { store, judge, company, now, log }. connectors: [{ id, sources?(ctx), reconcile?(ctx) }].
export function createSourceHandlers({ store, judge = null, company = null, connectors = [], now = () => new Date(), log = () => {} }) {
  const ctx = { store, judge, company, now, log, players: () => PLAYERS };
  const handlers = {
    raid: async () => retryResult([await runRaid({ store, company, judge, now: now(), log })], [], now),
  };
  for (const connector of connectors) {
    for (const [prefix, handler] of Object.entries(connector.sources?.(ctx) ?? {})) {
      if (handlers[prefix]) throw new Error(`Source ${prefix} is registered twice`);
      handlers[prefix] = handler;
    }
  }
  Object.defineProperty(handlers, 'reconcileKeys', {
    enumerable: false,
    value: () => [['raid:scan', {}], ...connectors.flatMap((c) => c.reconcile?.(ctx) ?? [])],
  });
  return handlers;
}

// Requests every source's full pass (the periodic reconcile job).
export async function reconcileSources(processing, handlers) {
  const keys = handlers.reconcileKeys ? handlers.reconcileKeys() : Object.keys(handlers).map((prefix) => [`${prefix}:scan`, {}]);
  await Promise.all(keys.filter(([key]) => handlers[key.split(':')[0]]).map(([key, payload]) => processing.request(key, payload)));
}
