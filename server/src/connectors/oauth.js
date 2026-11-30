// Per-user OAuth2 for connectors (authorization code + PKCE): the authorize URL, the code exchange and token refresh.
// Tokens are normalised to { access_token, refresh_token, expires_at (ms), token_type, scope }.
import { createHash } from 'node:crypto';
import { randomToken } from '../core/crypto.js';

export class ConnectError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

// The OAuth client of a connector: user.client(ctx), else its clientId setting and clientSecret secret.
export async function oauthClient(connector, ctx) {
  const custom = connector.user?.client ? await connector.user.client(ctx) : null;
  const clientId = custom?.clientId ?? ctx.settings.clientId ?? '';
  const clientSecret = custom?.clientSecret ?? ctx.secrets.clientSecret ?? '';
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

export async function oauthScopes(connector, ctx) {
  const user = connector.user;
  const scopes = typeof user?.scopesFor === 'function' ? await user.scopesFor(ctx) : typeof user?.scopes === 'function' ? await user.scopes(ctx) : user?.scopes;
  return Array.isArray(scopes) ? scopes : [];
}

export function authorizeUrl(user, { clientId, redirectUri, scopes }) {
  const state = randomToken(16);
  const verifier = randomToken(48);
  const url = new URL(user.authorizeUrl);
  const params = {
    client_id: clientId, redirect_uri: redirectUri, response_type: 'code', state,
    ...(scopes.length ? { scope: scopes.join(user.scopeSeparator ?? ' ') } : {}),
    ...(user.pkce === false ? {} : { code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' }),
    ...(user.extraParams ?? {}),
  };
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
  return { url: url.toString(), state, verifier };
}

function normalise(body, previous = {}, now = Date.now()) {
  if (!body?.access_token) throw new ConnectError('provider_error', body?.error_description || body?.error || 'No access token');
  const expiresIn = Number(body.expires_in);
  return {
    access_token: body.access_token,
    refresh_token: body.refresh_token ?? previous.refresh_token ?? null,
    expires_at: Number.isFinite(expiresIn) && expiresIn > 0 ? now + expiresIn * 1000 : null,
    token_type: body.token_type ?? 'bearer',
    scope: body.scope ?? previous.scope ?? null,
  };
}

// Client credentials go in the POST body (user.tokenAuth 'body', the default) or in a Basic header ('basic').
async function tokenRequest(user, { client_id, client_secret, ...params }, fetch, what) {
  let response;
  const basic = user.tokenAuth === 'basic';
  try {
    response = await fetch(user.tokenUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json',
        ...(basic ? { Authorization: `Basic ${Buffer.from(`${encodeURIComponent(client_id)}:${encodeURIComponent(client_secret)}`).toString('base64')}` } : {}),
      },
      body: new URLSearchParams(basic ? params : { client_id, client_secret, ...params }),
      signal: AbortSignal.timeout(30_000),
    });
  } catch (cause) {
    throw Object.assign(new ConnectError('provider_unreachable', `${what} failed: ${cause.message}`), { transient: true });
  }
  const body = await response.json().catch(() => null);
  if (!response.ok || !body || body.error) {
    throw Object.assign(new ConnectError('provider_error', `${what} failed (${response.status}${body?.error ? `: ${body.error}` : ''})`), { transient: response.status >= 500 || response.status === 429 });
  }
  return body;
}

export async function exchangeCode(user, { clientId, clientSecret, redirectUri, code, verifier }, fetch, now = Date.now()) {
  const body = await tokenRequest(user, {
    client_id: clientId, client_secret: clientSecret, code, redirect_uri: redirectUri, grant_type: 'authorization_code',
    ...(user.pkce === false ? {} : { code_verifier: verifier }),
  }, fetch, 'Token exchange');
  return normalise(body, {}, now);
}

export async function refreshTokens(user, { clientId, clientSecret }, tokens, fetch, now = Date.now()) {
  if (!tokens.refresh_token) throw new ConnectError('expired', 'The connection expired and cannot be refreshed: connect again');
  const body = await tokenRequest(user, { client_id: clientId, client_secret: clientSecret, refresh_token: tokens.refresh_token, grant_type: 'refresh_token' }, fetch, 'Token refresh');
  return normalise(body, tokens, now);
}

// Scopes the provider granted: its 'scope' answer (space or comma separated), else what was asked.
export const grantedScopes = (tokens, asked) => (tokens.scope ? String(tokens.scope).split(/[\s,]+/).filter(Boolean) : asked);
