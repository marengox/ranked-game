// Refreshes URL sources on their schedule (each has refreshHours, default 24). Runs in the app process.
import { dueUrlSources, refreshSource } from './store.js';

export function startContextScheduler({ db, keys, fetch = globalThis.fetch, log = () => {}, intervalMs = 15 * 60_000, firstRunMs = 30_000 }) {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      for (const id of await dueUrlSources(db)) {
        const result = await refreshSource(db, keys, id, { fetch });
        log(result?.ok ? 'context_refreshed' : 'context_refresh_failed', { source: id, ...(result?.error ? { error: result.error } : {}) });
      }
    } catch (error) {
      log('context_scheduler_failed', { error: error.message });
    } finally {
      running = false;
    }
  };
  const timer = setInterval(tick, intervalMs);
  const first = setTimeout(tick, firstRunMs);
  timer.unref?.();
  first.unref?.();
  return { tick, stop: () => { clearInterval(timer); clearTimeout(first); } };
}
