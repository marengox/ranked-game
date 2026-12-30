// Push endpoints, mounted by the framework at /hooks/google/gmail and /hooks/google/calendar. Both only request work
// (ctx.request) and answer at once; the pass itself reads Google like a poll would. Every request is verified:
// - Gmail (Pub/Sub push): a Google-signed OIDC bearer token whose audience is the hook URL and whose email is the
//   push subscription's service account. The notification names a connected mailbox and a history id; it is a hint
//   only, never the consumed cursor.
// - Calendar: the channel token we set when creating the channel, and a channel id we know.
import { createPublicKey, timingSafeEqual, verify } from 'node:crypto';

const fail = (status, message) => Object.assign(new Error(message), { status });
export const same = (a, b) => {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

// Only Google's RS256 keys are trusted, never a URL or key carried in the token.
export function createOidcVerifier({ fetch = globalThis.fetch, now = Date.now } = {}) {
  let cached = null, expires = 0, pending = null;
  async function keys() {
    if (cached && now() < expires) return cached;
    if (!pending) pending = (async () => {
      const response = await fetch('https://www.googleapis.com/oauth2/v3/certs', { signal: AbortSignal.timeout(10_000) });
      if (!response.ok) throw fail(503, 'Google certificates unavailable');
      const data = await response.json();
      if (!Array.isArray(data.keys)) throw fail(503, 'Invalid Google certificates');
      const seconds = Number(/max-age=(\d+)/i.exec(response.headers?.get('cache-control') || '')?.[1] || 3600);
      cached = data.keys; expires = now() + Math.min(seconds, 86400) * 1000;
      return cached;
    })().finally(() => { pending = null; });
    return pending;
  }
  return async (authorization, { audience, serviceAccount }) => {
    if (!audience || !serviceAccount) throw fail(503, 'Gmail push is not configured');
    const token = /^Bearer ([A-Za-z0-9_.-]+)$/i.exec(authorization || '')?.[1];
    if (!token) throw fail(401, 'Bearer token required');
    const parts = token.split('.');
    let header, payload;
    try {
      if (parts.length !== 3) throw new Error();
      header = JSON.parse(Buffer.from(parts[0], 'base64url')); payload = JSON.parse(Buffer.from(parts[1], 'base64url'));
    } catch { throw fail(401, 'Invalid bearer token'); }
    if (header.alg !== 'RS256' || typeof header.kid !== 'string') throw fail(401, 'Invalid token algorithm');
    const key = (await keys()).find((k) => k.kid === header.kid && k.kty === 'RSA' && (!k.alg || k.alg === 'RS256'));
    let valid = false;
    try { valid = Boolean(key && verify('RSA-SHA256', Buffer.from(parts[0] + '.' + parts[1]), createPublicKey({ key, format: 'jwk' }), Buffer.from(parts[2], 'base64url'))); } catch { /* invalid */ }
    const seconds = now() / 1000;
    if (!valid || !['accounts.google.com', 'https://accounts.google.com'].includes(payload.iss) ||
        payload.aud !== audience || payload.email !== serviceAccount || payload.email_verified !== true ||
        !Number.isFinite(payload.exp) || payload.exp <= seconds ||
        (payload.nbf !== undefined && (!Number.isFinite(payload.nbf) || payload.nbf > seconds))) throw fail(401, 'Invalid bearer token');
    return payload;
  };
}

// Push and reconciliation must coalesce onto the same durable job. Delegation has one mailbox per player.
export function gmailJob({ id: player, connectionId }) {
  return connectionId == null ? [`gmail:${player}`, { player }] : [`gmail:account:${connectionId}`, { player, connectionId }];
}

export function gmailMessage(body, players) {
  try {
    const encoded = body.message?.data;
    if (typeof encoded !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) throw new Error();
    const data = JSON.parse(Buffer.from(encoded, 'base64').toString('utf8'));
    // Gmail's push examples use a JSON number; retain string ids without precision loss too.
    if (Number.isSafeInteger(data.historyId) && data.historyId > 0) data.historyId = String(data.historyId);
    if (typeof data.emailAddress === 'string') data.emailAddress = data.emailAddress.toLowerCase();
    if (typeof data.emailAddress !== 'string' || !players.some((p) => p.email === data.emailAddress) ||
        typeof data.historyId !== 'string' || !/^\d+$/.test(data.historyId)) throw new Error();
    return data;
  } catch { throw fail(400, 'Invalid Gmail notification'); }
}

export function calendarNotification(headers, config, known) {
  if (!config.calendarToken || !same(headers['x-goog-channel-token'], config.calendarToken) || !known) throw fail(401, 'Unknown Calendar channel');
  return headers['x-goog-resource-state'];
}

// config: { gmailEnabled, calendarEnabled, audience, serviceAccount, calendarToken }. enqueue: ctx.request.
// Returns async (req, raw, path) -> { status, body? }.
export function createPush({ config, store, enqueue, watches = null, attendance = false, verifyOidc = createOidcVerifier(), players = [], log = () => {} }) {
  return async (req, raw, path) => {
    const piece = { gmail: 'gmail', calendar: 'calendar' }[path];
    if (!piece) return { status: 404 };
    if (req.method !== 'POST') return { status: 405 };
    if (!config[piece + 'Enabled'] || !store || !enqueue) return { status: 503 };
    try {
      if (piece === 'gmail') {
        await verifyOidc(req.headers.authorization, config);
        let body;
        try { body = JSON.parse(Buffer.isBuffer(raw) ? raw.toString('utf8') : typeof raw === 'string' ? raw : JSON.stringify(raw ?? null)); } catch { throw fail(400, 'Invalid JSON'); }
        const data = gmailMessage(body, players);
        const box = players.find((p) => p.email === data.emailAddress);
        const delivery = body.message?.messageId;
        await enqueue(...gmailJob(box), { receipt: typeof delivery === 'string' ? 'gmail:' + delivery : null });
        // Best-effort high-water hint for sequential deliveries; consumption never relies on it.
        const key = 'gmail_history:' + data.emailAddress;
        const previous = JSON.parse(await store.getState(key) || '{}');
        if (!previous.historyId || BigInt(data.historyId) > BigInt(previous.historyId)) {
          await store.setState(key, JSON.stringify({ historyId: data.historyId }));
        }
        return { status: 204 };
      }
      const id = req.headers['x-goog-channel-id'];
      const state = calendarNotification(req.headers, config, typeof id === 'string' && Boolean(await watches?.hasChannel(id)));
      if (state === 'exists') {
        const owner = await watches.playerOfChannel?.(id);
        const targets = players.filter((p) => p.primary !== false && (!owner || owner === p.id)).map((p) => p.id);
        const delivery = req.headers['x-goog-message-number'];
        for (const player of targets) await enqueue('calendar:' + player, { player },
          { receipt: typeof delivery === 'string' ? `calendar:${id}:${delivery}:${player}` : null });
        if (attendance) await enqueue('attendance:scan', {},
          { receipt: typeof delivery === 'string' ? `attendance:${id}:${delivery}` : null });
        void watches.refreshTimers?.().catch((error) => log('ranked_calendar_timers_failed', { error: error.message }));
      }
      return { status: 200 };
    } catch (error) {
      const status = error.status || 500;
      if (status >= 500) log('ranked_webhook_failed', { piece, error: error.message });
      return { status };
    }
  };
}
