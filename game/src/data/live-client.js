// One visible-page connection and one retry timer. Versions are acknowledged only after their
// consumer succeeds, so a transient refresh error is retried without losing an invalidation.
export function createLiveClient({
  enabled = true, fetchFn = (...args) => fetch(...args), EventSource: Source = globalThis.EventSource,
  page = globalThis, document: doc = globalThis.document,
  setTimeout: later = globalThis.setTimeout, clearTimeout: cancel = globalThis.clearTimeout,
  jitterMs = page.window === page ? 400 : 0, pollMs = 20000, reconnectMs = 60000, requestMs = 12000,
  onBoard = async () => {}, onGame = async () => {}, onWorld, onActivity = async () => {}, onStatus = () => {},
} = {}) {
  if (!enabled) return { stop() {} };
  const consumers = { boardVersion: onBoard, gameVersion: onGame, activityVersion: onActivity };
  const required = Object.keys(consumers);
  if (onWorld) consumers.worldVersion = onWorld;
  const seen = {}, pending = {};
  let source = null, timer = null, jitterTimer = null, retrySource = false, retryTicks = 0;
  let stopped = false, suspended = false, generation = 0, checking = null, applying = null, abort = null;
  const visible = () => !stopped && !suspended && doc?.visibilityState !== 'hidden';
  const status = (state) => { if (visible()) onStatus(state); };
  const close = () => { source?.close(); source = null; };
  const clearTimer = () => { if (timer !== null) cancel(timer); timer = null; };
  function schedule() {
    clearTimer();
    if (visible()) timer = later(tick, pollMs);
  }
  async function apply() {
    if (applying || !visible()) return applying;
    // An empty drain would leave an already-resolved promise installed until
    // finally runs, swallowing a fresh change in the same delivery batch.
    if (!Object.keys(pending).some(key => pending[key] !== seen[key])) return;
    applying = (async () => {
      // Drain every newly pending key, including keys absent from the in-flight batch.
      // Attempt each version only once per drain: an unchanged failure waits for the next
      // scheduled check, even when another key arrives while its consumer is running.
      const attempted = new Map();
      while (visible()) {
        const batch = Object.entries(consumers)
          .map(([key, consume]) => [key, consume, pending[key]])
          .filter(([key, , version]) => version && version !== seen[key] && !attempted.get(key)?.has(version));
        if (!batch.length) break;
        await Promise.all(batch.map(async ([key, consume, version]) => {
          if (!attempted.has(key)) attempted.set(key, new Set());
          attempted.get(key).add(version);
          try { await consume(version); seen[key] = version; }
          catch { status('unavailable'); }
        }));
      }
    })().finally(() => { applying = null; });
    return applying;
  }
  function accept(tuple, jitter = false) {
    if (!tuple || !required.every((key) => typeof tuple[key] === 'string' && tuple[key].length > 0)) {
      status('unavailable'); return;
    }
    for (const key of required) pending[key] = tuple[key];
    if (onWorld && typeof tuple.worldVersion === 'string') pending.worldVersion = tuple.worldVersion;
    status(source ? 'live' : 'polling');
    if (jitter && jitterMs > 0) {
      if (jitterTimer === null) jitterTimer = later(() => { jitterTimer = null; void apply(); }, Math.random() * jitterMs);
      return;
    }
    return apply();
  }
  function connect() {
    if (!visible() || source || typeof Source !== 'function') return;
    try {
      const current = new Source('api/live');
      source = current;
      current.addEventListener('invalidate', (event) => {
        if (source !== current || !visible()) return;
        try { accept(JSON.parse(event.data), true); } catch { status('unavailable'); }
      });
      current.onopen = () => { if (source === current) { retrySource = false; status('live'); } };
      current.onerror = () => {
        if (source !== current) return;
        close(); retrySource = true; retryTicks = 0; status('unavailable');
        // Never let native EventSource retries race our fallback/reconnect loop (including 401).
        schedule();
      };
    } catch { retrySource = true; status('unavailable'); }
  }
  async function check() {
    if (!visible() || checking) return checking;
    const epoch = generation;
    abort = new AbortController();
    const controller = abort;
    const deadline = later(() => controller.abort(), requestMs);
    checking = (async () => {
      try {
        const response = await fetchFn('api/versions', { headers: { Accept: 'application/json' }, cache: 'no-store', signal: controller.signal });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const tuple = await response.json();
        if (epoch === generation && visible()) await accept(tuple);
      } catch { if (epoch === generation) status('unavailable'); }
      finally { cancel(deadline); if (abort === controller) abort = null; }
    })().finally(() => { checking = null; if (epoch !== generation && visible()) void check(); });
    return checking;
  }
  async function tick() {
    timer = null;
    if (!visible()) return;
    if (retrySource && ++retryTicks >= Math.ceil(reconnectMs / pollMs)) { retryTicks = 0; connect(); }
    await check();
    schedule();
  }
  function pause() {
    if (jitterTimer !== null) cancel(jitterTimer);
    jitterTimer = null;
    generation++; close(); clearTimer(); abort?.abort();
  }
  function resume() {
    if (!visible()) return;
    connect(); void check(); schedule();
  }
  const onVisibility = () => { if (visible()) resume(); else pause(); };
  const onFocus = () => { if (visible()) { void check(); if (timer === null) schedule(); } };
  const onHide = () => { suspended = true; pause(); };
  const onShow = () => { suspended = false; resume(); };
  doc?.addEventListener?.('visibilitychange', onVisibility);
  page.addEventListener?.('focus', onFocus);
  page.addEventListener?.('pagehide', onHide);
  page.addEventListener?.('pageshow', onShow);
  page.addEventListener?.('unload', onHide);
  resume();
  return {
    stop() {
      stopped = true; pause();
      doc?.removeEventListener?.('visibilitychange', onVisibility);
      for (const [event, fn] of [['focus', onFocus], ['pagehide', onHide], ['pageshow', onShow], ['unload', onHide]]) page.removeEventListener?.(event, fn);
    },
  };
}

// Share a reload across manual tools refreshes and live invalidations.
export function singleFlight(fn) {
  let running = null;
  return (...args) => {
    running ??= Promise.resolve().then(() => fn(...args)).finally(() => { running = null; });
    return running;
  };
}
