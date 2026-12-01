// Shared invalidation stream. No score/evidence payload, no dedicated DB connection per viewer.
export function createLive({ versions, activity, log = () => {}, pollMs = 1000, heartbeatMs = 20_000,
  maxClients = Number(process.env.LIVE_MAX_CLIENTS) || 2048, minBroadcastMs = 1000, now = Date.now, setInterval: every = setInterval, clearInterval: cancel = clearInterval } = {}) {
  const clients = new Set();
  let joining = 0, lastBroadcast = -Infinity, snapshot = null;
  function readTuple() {
    snapshot ??= Promise.resolve().then(versions).finally(() => { snapshot = null; });
    return snapshot;
  }
  let closed = false, timer = null, active = null, previous = null, lastHeartbeat = now();
  function remove(res) { clients.delete(res); if (!clients.size && timer) { cancel(timer); timer = null; } }
  function write(res, text) {
    if (res.destroyed || res.writableEnded) { remove(res); return; }
    // Slow viewers reconnect and receive the latest tuple; don't buffer an unbounded history.
    try { if (!res.write(text)) { remove(res); res.end(); } }
    catch { remove(res); res.destroy(); }
  }
  function poll() {
    if (closed) return Promise.resolve();
    active ??= (async () => {
      try {
        const tuple = await readTuple();
        if (closed) return;
        const encoded = JSON.stringify(tuple);
        if (encoded !== previous && now() - lastBroadcast >= minBroadcastMs) {
          lastBroadcast = now();
          previous = encoded;
          for (const res of clients) write(res, 'event: invalidate\ndata: ' + encoded + '\n\n');
        }
        if (now() - lastHeartbeat >= heartbeatMs) {
          lastHeartbeat = now();
          for (const res of clients) write(res, ': heartbeat\n\n');
        }
      } catch (error) { log('ranked_live_failed', { error: error.message }); }
    })().finally(() => { active = null; });
    return active;
  }
  return {
    versions, activity, poll,
    get size() { return clients.size; },
    async attach(req, res) {
      if (closed || clients.size + joining >= maxClients) { res.writeHead(503, { 'Retry-After': '5' }); res.end(); return; }
      joining++;
      let tuple;
      try { tuple = await readTuple(); } finally { joining--; } // errors happen before sending 200
      if (closed || res.destroyed) { res.end(); return; }
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
      res.flushHeaders?.();
      clients.add(res);
      res.once('close', () => remove(res));
      res.once('error', () => remove(res));
      write(res, 'retry: 2000\nevent: invalidate\ndata: ' + JSON.stringify(tuple) + '\n\n');
      if (clients.size && !timer) { timer = every(() => void poll(), pollMs); timer.unref?.(); }
    },
    close() {
      closed = true;
      if (timer) cancel(timer); timer = null;
      for (const res of clients) res.end();
      clients.clear();
    },
    wait: () => active ?? Promise.resolve(),
  };
}
