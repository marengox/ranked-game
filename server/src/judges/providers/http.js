// One JSON POST to a provider, with a timeout and retries with exponential backoff on network errors, timeouts,
// 429 and 5xx. The provider's classify() turns a failed response into an AiError; errors marked retryable are
// retried until the attempts run out.
import { aiError } from '../errors.js';

export const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const retryAfterMs = (headers) => {
  const raw = headers?.get?.('retry-after');
  if (!raw) return null;
  const seconds = Number(raw);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const at = Date.parse(raw);
  return Number.isFinite(at) ? Math.max(0, at - Date.now()) : null;
};

export async function postJson({ provider, url, headers, body, fetch, sleep = defaultSleep, retries = 3, timeoutMs = 120_000, classify }) {
  for (let attempt = 0; ; attempt++) {
    const backoff = (hint) => Math.min(30_000, hint ?? 1000 * 2 ** attempt);
    let response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (cause) {
      if (attempt < retries) {
        await sleep(backoff());
        continue;
      }
      const timedOut = cause?.name === 'TimeoutError' || cause?.name === 'AbortError';
      throw aiError.unavailable(provider, timedOut ? `no answer within ${Math.round(timeoutMs / 1000)} s` : `could not connect (${cause?.cause?.code || cause?.name || 'network error'})`);
    }
    const data = await response.json().catch(() => null);
    if (response.ok) {
      if (!data || typeof data !== 'object') throw aiError.invalidOutput(provider, 'response is not JSON');
      return data;
    }
    const wait = retryAfterMs(response.headers);
    const { error, retry } = classify(response.status, data, wait);
    if (retry && attempt < retries) {
      await sleep(backoff(wait));
      continue;
    }
    throw error;
  }
}
