// In-process jobs: a single-flight job and a timer that runs it. The engine's durable work queue is processing_jobs
// (engine/processing.js); these timers only wake it (reconcile passes, raid checks). A Postgres-backed general job
// queue (migrations 040-049) can replace scheduleJob without changing the jobs themselves.

// A single-flight job: a second run while one is active returns { ok: false, already_running: true }; errors never escape.
export function createJob(name, task, log = () => {}) {
  let active = null, last = null;
  return {
    name,
    get running() { return active !== null; },
    // The last finished run ({ at, result }). In memory: empty after a restart.
    get last() { return last; },
    run() {
      if (active) return Promise.resolve({ ok: false, already_running: true, error: `${name} already running` });
      active = Promise.resolve().then(task).catch((error) => {
        log(`${name}_failed`, { error: error.message });
        return { ok: false, error: error.message };
      }).then((result) => { last = { at: new Date().toISOString(), result }; return result; }).finally(() => { active = null; });
      return active;
    },
    wait() { return active ?? Promise.resolve(); },
  };
}

// Runs a job after initialMs (when onBoot) and then every intervalMs. Returns stop().
export function scheduleJob(job, { initialMs, intervalMs, onBoot = true }) {
  const timers = [];
  if (onBoot) timers.push(setTimeout(() => void job.run(), initialMs));
  timers.push(setInterval(() => void job.run(), intervalMs));
  for (const timer of timers) timer.unref?.();
  return () => { for (const timer of timers) { clearTimeout(timer); clearInterval(timer); } };
}
