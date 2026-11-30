// Google HTTP access for the connector. One seam, get(subject, scope, url), whatever the credentials:
// - per-user OAuth (the default): subject is a connected player's mailbox; tokenFor(subject, scope) returns that
//   player's access token (the framework refreshes it). Scopes were granted at connect time.
// - service account with domain-wide delegation (advanced): an RS256 JWT is exchanged for a token acting as the
//   subject, cached per subject + scope until a minute before expiry.
// Errors never carry Google's free-form message (it may quote mailbox content or a query); only status, a safe
// endpoint name, a known reason and Retry-After.
import { createSign } from 'node:crypto';

export const TOKEN_URL = 'https://oauth2.googleapis.com/token';
export const GMAIL_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
export const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.readonly';
export const MEET_SCOPE = 'https://www.googleapis.com/auth/meetings.space.readonly';
export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.metadata.readonly';
export const EVENT_FIELDS = 'nextPageToken,nextSyncToken,items(id,iCalUID,status,summary,description,location,start,end,organizer,attendees,attendeesOmitted,hangoutLink,conferenceData,htmlLink,updated,recurringEventId,originalStartTime,visibility,eventType)';
const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const SAFE_REASONS = new Set(['rateLimitExceeded', 'userRateLimitExceeded', 'quotaExceeded', 'dailyLimitExceeded', 'backendError', 'internalError', 'notFound', 'forbidden', 'authError', 'insufficientPermissions', 'accessNotConfigured']);

export function buildJwt(account, subject, scope, now = new Date()) {
  if (!account?.client_email || !account?.private_key || !subject || !scope) throw new Error('Google requires a service account, a subject and a scope');
  const iat = Math.floor(now.getTime() / 1000);
  const unsigned = `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode({ iss: account.client_email, sub: subject, scope, aud: TOKEN_URL, iat, exp: iat + 600 })}`;
  const signature = createSign('RSA-SHA256').update(unsigned).end().sign(account.private_key, 'base64url');
  return `${unsigned}.${signature}`;
}

// The service account JSON key as entered by the admin: { client_email, private_key, ... }.
export function parseServiceAccount(text) {
  let account;
  try { account = typeof text === 'string' ? JSON.parse(text) : text; } catch { throw new Error('The service account key is not valid JSON'); }
  if (!account || typeof account.client_email !== 'string' || typeof account.private_key !== 'string') throw new Error('The service account key needs client_email and private_key');
  return account;
}

function endpointOf(url) {
  const path = new URL(url).pathname;
  if (url.startsWith('https://gmail.googleapis.com/')) {
    return 'gmail.' + (path.includes('/threads/') ? 'threads.get' : path.includes('/messages/') ? 'messages.get'
      : path.endsWith('/messages') ? 'messages.list' : path.endsWith('/history') ? 'history.list' : path.endsWith('/profile') ? 'profile.get' : 'request');
  }
  if (url.startsWith('https://meet.googleapis.com/')) return 'meet.request';
  if (path.startsWith('/calendar/')) return 'calendar.request';
  if (path.startsWith('/drive/')) return 'drive.request';
  return 'google.request';
}

// tokenFor: async (subject, scope) -> access token (OAuth mode). account: service account key (delegation mode).
export class GoogleClient {
  constructor({ fetch = globalThis.fetch, now = () => new Date(), account = null, tokenFor = null, onUnauthorized = null, calendarScope = CALENDAR_SCOPE } = {}) {
    if (!account && !tokenFor) throw new Error('Google needs per-user OAuth or a service account');
    Object.assign(this, { fetch, now, account, tokenFor, onUnauthorized, calendarScope });
    this.mode = tokenFor ? 'oauth' : 'service_account';
    this.tokens = new Map(); this.pending = new Map();
  }
  async token(subject, scope) {
    if (this.tokenFor) return this.tokenFor(subject, scope);
    const key = `${subject}\u0000${scope}`;
    const cached = this.tokens.get(key);
    if (cached && cached.expiresAt > this.now().getTime() + 60_000) return cached.token;
    if (this.pending.has(key)) return this.pending.get(key);
    const request = this.exchange(subject, scope, key);
    this.pending.set(key, request);
    try { return await request; } finally { this.pending.delete(key); }
  }
  async exchange(subject, scope, key) {
    const response = await this.fetch(TOKEN_URL, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: buildJwt(this.account, subject, scope, this.now()) }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) throw Object.assign(new Error(`Google token exchange failed (HTTP ${response.status}); check domain-wide delegation for ${scope}`), { status: response.status, endpoint: 'oauth.token' });
    const data = await response.json();
    if (typeof data.access_token !== 'string' || !(Number(data.expires_in) > 0)) throw new Error('Google returned an invalid access token response');
    this.tokens.set(key, { token: data.access_token, expiresAt: this.now().getTime() + Number(data.expires_in) * 1000 });
    return data.access_token;
  }
  async request(subject, scope, url, init = {}) {
    const { timeoutMs = 20_000, ...rest } = init;
    const response = await this.fetch(url, { ...rest, headers: { ...rest.headers, Authorization: `Bearer ${await this.token(subject, scope)}` }, signal: AbortSignal.timeout(timeoutMs) });
    if (!response.ok) {
      if (response.status === 401) { this.tokens.delete(`${subject}\u0000${scope}`); await this.onUnauthorized?.(subject); }
      let body; try { body = await response.json(); } catch { /* not JSON */ }
      const errors = Array.isArray(body?.error?.errors) ? body.error.errors : [];
      const reason = errors.map((e) => e?.reason).find((r) => SAFE_REASONS.has(r)) || 'unknown';
      const endpoint = endpointOf(url);
      const retry = response.headers?.get?.('retry-after');
      const delay = retry && /^\d+(?:\.\d+)?$/.test(retry) ? Number(retry) * 1000 : Date.parse(retry) - this.now().getTime();
      const error = new Error(`Google API request failed (HTTP ${response.status}; ${endpoint}; ${reason})`);
      // detail.status/message name a configuration problem on watch calls (a topic in the wrong project); callers
      // decide whether to show it. It is not part of the message.
      Object.assign(error, { status: response.status, reason, endpoint, retryAfterMs: Number.isFinite(delay) ? Math.max(0, delay) : 0, detail: body?.error ?? null });
      throw error;
    }
    return response.status === 204 ? null : response.json();
  }
  get(subject, scope, url) { return this.request(subject, scope, url); }
  post(subject, scope, url, body) {
    return this.request(subject, scope, url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  }
  // One page of a member's primary calendar: the full window (or incremental with a sync token).
  listEvents(subject, { syncToken, pageToken, timeMin, timeMax } = {}) {
    const params = new URLSearchParams({ singleEvents: 'true', showDeleted: 'true', maxResults: '250', fields: EVENT_FIELDS });
    if (syncToken) params.set('syncToken', syncToken);
    else { params.set('timeMin', timeMin); params.set('timeMax', timeMax); }
    if (pageToken) params.set('pageToken', pageToken);
    return this.get(subject, this.calendarScope, `https://www.googleapis.com/calendar/v3/calendars/primary/events?${params}`);
  }
}
