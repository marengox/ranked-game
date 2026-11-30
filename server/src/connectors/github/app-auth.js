// GitHub App authentication: a short-lived JWT signed with the App's private key, exchanged for an installation
// token (cached until a minute before it expires). The installation is the configured id, or the App's installation
// on the watched organization (or user account).
import { createSign } from 'node:crypto';

const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');

export function appJwt(appId, privateKey, nowMs = Date.now()) {
  const iat = Math.floor(nowMs / 1000) - 60;
  const data = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iat, exp: iat + 540, iss: String(appId) })}`;
  const signature = createSign('RSA-SHA256').update(data).sign(privateKey).toString('base64url');
  return `${data}.${signature}`;
}

async function call(fetch, url, init, what) {
  let response;
  try {
    response = await fetch(url, { ...init, signal: AbortSignal.timeout(30_000) });
  } catch (cause) {
    throw Object.assign(new Error(`${what} failed (${cause.name || 'network'})`), { transient: true });
  }
  const body = await response.json().catch(() => null);
  if (!response.ok) throw Object.assign(new Error(`${what} failed (HTTP ${response.status})${body?.message ? `: ${body.message}` : ''}`), { status: response.status, transient: response.status === 429 || response.status >= 500 });
  return body;
}

export function createAppTokens({ appId, privateKey, installationId = '', org = '', apiUrl, fetch, now = () => new Date() }) {
  let cached = null;
  const headers = (jwt) => ({ Accept: 'application/vnd.github+json', Authorization: `Bearer ${jwt}`, 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'ranked-game' });
  async function installation(jwt) {
    if (installationId) return installationId;
    if (!org) throw new Error('Set the organization (or the installation id) to find the GitHub App installation');
    try {
      return (await call(fetch, `${apiUrl}/orgs/${encodeURIComponent(org)}/installation`, { headers: headers(jwt) }, 'Finding the App installation')).id;
    } catch (error) {
      if (error.status !== 404) throw error;
      try {
        return (await call(fetch, `${apiUrl}/users/${encodeURIComponent(org)}/installation`, { headers: headers(jwt) }, 'Finding the App installation')).id;
      } catch (inner) {
        if (inner.status === 404) throw new Error(`The GitHub App is not installed on ${org}`);
        throw inner;
      }
    }
  }
  return async function token() {
    const at = +now();
    if (cached && cached.expires - 60_000 > at) return cached.token;
    const jwt = appJwt(appId, privateKey, at);
    const id = await installation(jwt);
    const body = await call(fetch, `${apiUrl}/app/installations/${encodeURIComponent(id)}/access_tokens`, { method: 'POST', headers: headers(jwt) }, 'Getting an installation token');
    cached = { token: body.token, expires: Date.parse(body.expires_at) || at + 50 * 60_000, installation: id };
    return cached.token;
  };
}
