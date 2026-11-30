// All callers share one job. Bursts buy one follow-up, with a floor on source-read frequency.
export function withKick(job, { log = () => {}, debounceMs = 2500, minGapMs = 20_000, now = Date.now,
  setTimeout: later = setTimeout, clearTimeout: cancel = clearTimeout } = {}) {
  let timer = null, pending = 0, active = null, closed = false, lastStarted = -Infinity, wake = null;
  const run = (kicked = false) => {
    if (closed) return Promise.resolve();
    if (active) return Promise.resolve({ ok: false, already_running: true });
    if (timer !== null) { cancel(timer); timer = null; }
    active = (async () => {
      let result;
      do {
        const gap = kicked ? Math.max(0, lastStarted + minGapMs - now()) : 0;
        if (gap) await new Promise((resolve) => {
          wake = resolve;
          timer = later(() => { timer = null; wake = null; resolve(); }, gap);
          timer.unref?.();
        });
        if (closed) break;
        const absorbed = pending; pending = 0;
        lastStarted = now();
        log('ranked_sync_pass_started', { trigger: kicked ? 'kick' : 'scheduled', kicks_absorbed: absorbed });
        result = await job.run();
        kicked = true;
      } while (pending && !closed);
      return result;
    })().finally(() => {
      active = null;
      // A kick can land between the loop's final check and promise cleanup.
      if (pending && !closed) return run(true);
    });
    return active;
  };
  return {
    run: () => run(),
    get running() { return active !== null; },
    get last() { return job.last; },
    wait: () => active ?? Promise.resolve(),
    kick(reason) {
      if (closed) return;
      pending++;
      log('ranked_sync_kick', { reason });
      if (active || timer !== null) return;
      timer = later(() => { timer = null; void run(true); }, debounceMs);
      timer.unref?.();
    },
    close() {
      closed = true; pending = 0;
      if (timer !== null) cancel(timer);
      timer = null; wake?.(); wake = null;
    },
  };
}
