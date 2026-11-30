// Posts to Slack with chat.postMessage (a bot token with the chat:write scope, the bot invited to the channel). Nothing
// here knows about Ranked: a message { text, blocks } goes in, { ts, channel } comes out. The token and channel come
// from the connector's company settings (config.js); a dry run logs the payloads instead of posting.
export const API = 'https://slack.com/api';

export class SlackError extends Error {
  // kind: 'transient' (network, 5xx, rate limit: try again next pass), 'message' (this payload is refused: try plain text),
  //       'config' (token, scope or channel: nothing will post until someone fixes it)
  constructor(message, { kind, code = null, retryAfter = null } = {}) { super(message); this.name = 'SlackError'; this.kind = kind; this.code = code; this.retryAfter = retryAfter; }
}
const MESSAGE_ERRORS = new Set(['invalid_blocks', 'invalid_blocks_format', 'invalid_arguments', 'msg_too_long', 'no_text', 'invalid_attachments']);
const TRANSIENT_ERRORS = new Set(['ratelimited', 'rate_limited', 'service_unavailable', 'internal_error', 'fatal_error', 'request_timeout']);

// minIntervalMs: Slack allows about one message a second per channel; stay just under it.
export function createPoster({ token, channel, dryRun = false, fetchFn = globalThis.fetch, log = () => {}, sleep = (ms) => new Promise((done) => setTimeout(done, ms)), now = () => Date.now(), minIntervalMs = 1100, timeoutMs = 10_000 }) {
  let last = -Infinity;
  async function post(message) {
    if (dryRun) { log('ranked_slack_dry_run', { channel: channel || null, text: message.text, blocks: message.blocks }); return { ts: null, channel: channel || null, dry: true }; }
    const wait = last + minIntervalMs - now();
    if (wait > 0) await sleep(wait);
    last = now();
    let response;
    try {
      response = await fetchFn(`${API}/chat.postMessage`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify({ channel, ...(message.client_msg_id ? { client_msg_id: message.client_msg_id } : {}), text: message.text, ...(message.blocks ? { blocks: message.blocks } : {}), unfurl_links: false, unfurl_media: false }),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) { throw new SlackError(`Slack request failed: ${error.message}`, { kind: 'transient' }); }
    if (response.status === 429) throw new SlackError('Slack rate limit', { kind: 'transient', code: 'ratelimited', retryAfter: Number(response.headers?.get?.('retry-after')) || null });
    if (response.status >= 500) throw new SlackError(`Slack answered ${response.status}`, { kind: 'transient', code: String(response.status) });
    let body;
    try { body = await response.json(); } catch { throw new SlackError(`Slack answered ${response.status} with no JSON`, { kind: 'transient' }); }
    if (!body?.ok) {
      const code = String(body?.error ?? 'unknown_error');
      throw new SlackError(`Slack refused the message: ${code}`, { kind: TRANSIENT_ERRORS.has(code) ? 'transient' : MESSAGE_ERRORS.has(code) ? 'message' : 'config', code });
    }
    return { ts: String(body.ts), channel: body.channel ?? channel, dry: false };
  }
  let tail = Promise.resolve();
  const serialized = (message) => {
    const run = tail.then(() => post(message));
    tail = run.catch(() => {});
    return run;
  };
  return { post: serialized, dryRun, channel };
}

// auth.test: is the token good, and which bot and workspace is it. Never throws: { ok, team, user, error }.
export async function slackAuth({ token, fetchFn = globalThis.fetch, timeoutMs = 10_000 }) {
  try {
    const response = await fetchFn(`${API}/auth.test`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/x-www-form-urlencoded' }, body: '',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (response.status === 429) return { ok: false, error: 'ratelimited' };
    if (response.status >= 500) return { ok: false, error: `slack_${response.status}` };
    const body = await response.json().catch(() => null);
    if (!body?.ok) return { ok: false, error: String(body?.error ?? 'unknown_error') };
    return { ok: true, team: body.team ?? null, user: body.user ?? null, error: null };
  } catch (error) {
    return { ok: false, error: `request failed: ${error.message}` };
  }
}
