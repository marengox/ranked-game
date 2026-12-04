// Unipile's REST API under the company's own API URL (its "DSN"), authenticated with the company API key. Every call
// goes through ctx.fetch so tests use a fake Unipile.

const TIMEOUT_MS = 30_000;

export class UnipileError extends Error {
  constructor(status, message, { transient = status === 0 || status === 429 || status >= 500 } = {}) {
    super(message);
    this.status = status;
    this.transient = transient;
  }
}

// https://api8.unipile.com:13851 (no trailing slash), or null when unset.
export const apiUrlOf = (ctx) => (ctx.settings.apiUrl ? String(ctx.settings.apiUrl).trim().replace(/\/+$/, '') : null);
export const configured = (ctx) => Boolean(apiUrlOf(ctx) && ctx.secrets.apiKey);

export async function unipile(ctx, method, path, body = undefined) {
  const base = apiUrlOf(ctx);
  if (!base || !ctx.secrets.apiKey) throw new UnipileError(0, 'Set the Unipile API URL and API key', { transient: false });
  let response;
  try {
    response = await ctx.fetch(`${base}${path}`, {
      method,
      headers: { 'X-API-KEY': ctx.secrets.apiKey, Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (cause) {
    throw new UnipileError(0, `Unipile is unreachable: ${cause.message}`);
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const why = data?.detail || data?.title;
    const hint = response.status === 401 || response.status === 403 ? ': check the API key' : '';
    throw new UnipileError(response.status, `Unipile answered ${response.status}${why ? ` (${why})` : ''}${hint}`);
  }
  return data;
}
