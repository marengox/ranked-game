// OAuth sign-in with Google and GitHub: the authorization-code flow with state and PKCE.
// `fetch` is injectable so tests never reach the providers.
import { createHash } from 'node:crypto';
import { randomToken } from '../core/crypto.js';

export class OAuthError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

async function readJson(response, what) {
  const body = await response.json().catch(() => null);
  // invalid_client: the provider does not accept this client ID and secret pair (a mistyped or rotated secret).
  if (body?.error === 'invalid_client') throw new OAuthError('client_rejected', `${what} failed (${response.status}): invalid_client${body.error_description ? ` (${body.error_description})` : ''}`);
  if (!response.ok || !body) throw new OAuthError('provider_error', `${what} failed (${response.status})${body?.error ? `: ${body.error}` : ''}`);
  return body;
}

export const PROVIDERS = Object.freeze({
  google: {
    label: 'Google',
    authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    scope: 'openid email profile',
    extraParams: { prompt: 'select_account' },
    consoleUrl: 'https://console.cloud.google.com/apis/credentials',
    async profile(accessToken, fetch) {
      const p = await readJson(await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { Authorization: `Bearer ${accessToken}` } }), 'Google profile');
      if (!p.sub || !p.email || p.email_verified !== true) throw new OAuthError('no_verified_email', 'Google account has no verified email');
      return { subject: String(p.sub), email: p.email, name: p.name ?? null, avatarUrl: p.picture ?? null };
    },
  },
  github: {
    label: 'GitHub',
    authorizeUrl: 'https://github.com/login/oauth/authorize',
    tokenUrl: 'https://github.com/login/oauth/access_token',
    scope: 'read:user user:email',
    extraParams: { allow_signup: 'false' },
    consoleUrl: 'https://github.com/settings/developers',
    async profile(accessToken, fetch) {
      const headers = { Authorization: `Bearer ${accessToken}`, Accept: 'application/vnd.github+json', 'User-Agent': 'ranked-game' };
      const user = await readJson(await fetch('https://api.github.com/user', { headers }), 'GitHub profile');
      const emails = await readJson(await fetch('https://api.github.com/user/emails', { headers }), 'GitHub emails');
      const primary = Array.isArray(emails) ? emails.find((e) => e.primary && e.verified) : null;
      if (!user.id || !primary) throw new OAuthError('no_verified_email', 'GitHub account has no verified primary email');
      return { subject: String(user.id), email: primary.email, name: user.name || user.login || null, avatarUrl: user.avatar_url ?? null };
    },
  },
});

export const callbackUrl = (appUrl, provider) => `${appUrl}/auth/callback/${provider}`;

export function startAuthorization(provider, { clientId, redirectUri }) {
  const def = PROVIDERS[provider];
  const state = randomToken(16);
  const verifier = randomToken(48);
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const url = new URL(def.authorizeUrl);
  const params = {
    client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope: def.scope, state,
    code_challenge: challenge, code_challenge_method: 'S256', ...def.extraParams,
  };
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return { url: url.toString(), state, verifier };
}

export async function completeAuthorization(provider, { clientId, clientSecret, redirectUri, code, verifier }, fetch) {
  const def = PROVIDERS[provider];
  const body = new URLSearchParams({
    client_id: clientId, client_secret: clientSecret, code, redirect_uri: redirectUri, grant_type: 'authorization_code', code_verifier: verifier,
  });
  const token = await readJson(await fetch(def.tokenUrl, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body,
  }), 'Token exchange');
  if (!token.access_token) throw new OAuthError('provider_error', token.error_description || token.error || 'No access token');
  return def.profile(token.access_token, fetch);
}
