// LinkedIn reads for the LinkedIn connector. LinkedIn has no open API for reading a member's posts, so there are two
// modes, both per-member OAuth (each player connects their own account):
//
// - 'posts': the Posts API, GET /rest/posts?q=author (Retrieve Posts by Author). Needs the r_member_social scope,
//   which LinkedIn restricts to approved apps ("available to approved users only"). Without that approval the member
//   can sign in but every read is 403, which shows as permission_blocked.
//   https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api
// - 'portability': Member Data Portability (3rd party), GET /rest/memberChangeLogs?q=memberAndApplication. Scope
//   r_dma_portability_3rd_party, granted to verified businesses after LinkedIn's review. Only members in the European
//   Economic Area can consent. LinkedIn records activity only from the moment of consent and keeps 28 days of it.
//   https://learn.microsoft.com/en-us/linkedin/dma/member-data-portability/shared/member-changelog-api
import { getJson, instant, malformed, object, problem, socialItem } from '../social/core.js';

export const API = 'https://api.linkedin.com';
export const PORTABILITY_VERSION = '202312'; // the changelog and snapshot endpoints document this version
const MAX_PAGES = 100;
const POSTS_LOOKBACK_MS = 2 * 24 * 3_600_000;
const CHANGELOG_COUNT = 50;
export const SCOPES = {
  posts: ['openid', 'profile', 'r_member_social'],
  portability: ['r_dma_portability_3rd_party'],
};
export const PERSON = /^urn:li:person:[A-Za-z0-9_-]+$/;
const POST_ID = /^urn:li:(share|ugcPost):\d+$/;
const permission = (mode) => (mode === 'posts'
  ? 'reading posts needs the r_member_social scope, which LinkedIn grants only to approved apps (w_member_social is not enough); the player may also need to reconnect'
  : 'Member Data Portability needs LinkedIn\'s approval of the app, an EEA member, and their consent; the player may need to reconnect');
const postUrl = (id) => `https://www.linkedin.com/feed/update/${encodeURIComponent(id)}/`;

// Who the token belongs to (the connection's externalId): a person URN.
export async function memberOf(fetch, accessToken, { mode, timeoutMs = 15_000 }) {
  const headers = { Authorization: `Bearer ${accessToken}` };
  if (mode === 'posts') {
    const body = await getJson(fetch, new URL('/v2/userinfo', API), { headers, timeoutMs, permissionHint: 'the sign-in scopes openid and profile are required' });
    if (typeof body?.sub !== 'string' || !/^[A-Za-z0-9_-]+$/.test(body.sub)) throw malformed();
    return { externalId: `urn:li:person:${body.sub}`, label: typeof body.name === 'string' ? body.name : null, email: typeof body.email === 'string' ? body.email : null, name: body.name ?? null };
  }
  const body = await getJson(fetch, new URL('/rest/memberAuthorizations?q=memberAndApplication', API), {
    headers: { ...headers, 'Linkedin-Version': PORTABILITY_VERSION, 'X-Restli-Protocol-Version': '2.0.0' }, timeoutMs, permissionHint: permission(mode) });
  const member = body?.elements?.[0]?.memberComplianceAuthorizationKey?.member;
  if (typeof member !== 'string' || !PERSON.test(member)) throw malformed();
  return { externalId: member, label: null, email: null, name: null };
}

// A post row of the Posts API.
export function postItem(row, account, activatedAt, until) {
  if (!object(row) || row.author !== account) return null;
  if (row.lifecycleState !== undefined && row.lifecycleState !== 'PUBLISHED') return null;
  if (typeof row.id !== 'string' || !POST_ID.test(row.id)) throw malformed();
  const at = instant(row.publishedAt ?? row.createdAt);
  if (at < activatedAt || at >= until) return null;
  const text = typeof row.commentary === 'string' ? row.commentary : '';
  const article = row.content?.article;
  const urls = typeof article?.source === 'string' ? [article.source] : [];
  if (!text.trim() && !article?.title) return null; // a bare reshare
  return socialItem('linkedin', account, row.id, at, text || article.title, postUrl(row.id), { urls, content: row.content ?? null });
}

// A changelog record of a post the member created (resourceName ugcPosts, method CREATE). activity is a ugcPost:
// specificContent['com.linkedin.ugc.ShareContent'].shareCommentary.text, media with originalUrl for articles,
// responseContext.parent on reshares. Comments, reactions, messages and deletions are ignored.
export function changelogItem(row, account, activatedAt, until) {
  if (!object(row) || row.resourceName !== 'ugcPosts' || row.method !== 'CREATE') return null;
  if (row.owner !== account || (row.actor !== undefined && row.actor !== account)) return null;
  const activity = object(row.activity) ? row.activity : null;
  if (!activity) return null;
  if (activity.author !== undefined && activity.author !== account) return null; // e.g. a post as a company page
  if (activity.lifecycleState !== undefined && activity.lifecycleState !== 'PUBLISHED') return null;
  let id = typeof activity.id === 'string' ? activity.id : null;
  if (!id && typeof row.resourceId === 'string') { try { id = decodeURIComponent(row.resourceId); } catch { id = null; } }
  if (!id || !POST_ID.test(id)) throw malformed();
  const at = instant(activity.firstPublishedAt ?? activity.created?.time ?? activity.createdAt ?? row.capturedAt);
  if (at < activatedAt || at >= until) return null;
  const share = activity.specificContent?.['com.linkedin.ugc.ShareContent'];
  const text = typeof share?.shareCommentary?.text === 'string' ? share.shareCommentary.text
    : typeof activity.commentary === 'string' ? activity.commentary : '';
  const media = Array.isArray(share?.media) ? share.media.filter(object) : [];
  const urls = media.map((m) => m.originalUrl).filter((u) => typeof u === 'string');
  const title = media.map((m) => m.title?.text).find((t) => typeof t === 'string' && t.trim());
  if (!text.trim() && !title) return null; // a bare reshare
  const content = media.length ? { media: media.map((m) => ({ type: share.shareMediaCategory ?? 'media', url: m.originalUrl ?? null, ...(m.title?.text ? { title: m.title.text } : {}) })) } : null;
  return socialItem('linkedin', account, id, at, text || title, postUrl(id), { urls, content });
}

export async function pollPosts(fetch, checkpoint, until, touch, { accessToken, apiVersion, timeoutMs = 15_000 }) {
  if (!/^\d{4}(0[1-9]|1[0-2])$/.test(apiVersion ?? '')) {
    throw problem('configuration_blocked', 'Set the LinkedIn API version (YYYYMM) on Admin > Connectors > LinkedIn to a version LinkedIn still supports.');
  }
  const headers = { Authorization: `Bearer ${accessToken}`, 'Linkedin-Version': apiVersion, 'X-Restli-Protocol-Version': '2.0.0', 'X-RestLi-Method': 'FINDER' };
  const from = new Date(Math.max(Date.parse(checkpoint.activatedAt), checkpoint.through ? Date.parse(checkpoint.through) - POSTS_LOOKBACK_MS : 0)).toISOString();
  const items = [];
  let start = 0;
  for (let page = 0; page < MAX_PAGES; page++) {
    await touch();
    const url = new URL('/rest/posts', API);
    for (const [key, value] of Object.entries({ q: 'author', author: checkpoint.account, count: '100', sortBy: 'CREATED', start: String(start) })) url.searchParams.set(key, value);
    const body = await getJson(fetch, url, { headers, timeoutMs, permissionHint: permission('posts') });
    if (!object(body) || !Array.isArray(body.elements) || !object(body.paging) || !Array.isArray(body.paging.links ?? [])
      || body.paging.start !== start || !Number.isSafeInteger(body.paging.count) || body.paging.count < 1
      || body.elements.length > body.paging.count) throw malformed();
    let older = false;
    for (const row of body.elements) {
      const post = postItem(row, checkpoint.account, from, until);
      if (post) items.push(post);
      else if (object(row) && (row.publishedAt ?? row.createdAt) != null && instant(row.publishedAt ?? row.createdAt) < from) older = true;
    }
    // Sorted newest first: once a page reaches before the window, the rest is older still.
    if (older) return { items };
    const links = (body.paging.links ?? []).filter((link) => link.rel === 'next');
    if (links.length > 1) throw malformed();
    if (links.length) {
      let target;
      try { target = new URL(links[0].href, url); } catch { throw malformed(); }
      if (target.origin !== url.origin || target.pathname !== '/rest/posts' || !/^\d+$/.test(target.searchParams.get('start') ?? '')) throw malformed();
      const nextStart = Number(target.searchParams.get('start'));
      if (!Number.isSafeInteger(nextStart) || nextStart <= start) throw malformed();
      start = nextStart;
    } else {
      const { total } = body.paging;
      if (total !== undefined && (!Number.isSafeInteger(total) || total < 0)) throw malformed();
      if (total > start + body.elements.length && body.elements.length) start += body.paging.count;
      else return { items };
    }
  }
  throw problem('pagination_blocked', 'LinkedIn page safety limit reached; checkpoint unchanged.');
}

// The changelog from the last processedAt seen (sinceId) or activation. startTime is inclusive, so the last record
// comes back once more; posts are keyed by id, so that is harmless.
export async function pollChangelog(fetch, checkpoint, until, touch, { accessToken, timeoutMs = 15_000 }) {
  const headers = { Authorization: `Bearer ${accessToken}`, 'Linkedin-Version': PORTABILITY_VERSION, 'X-Restli-Protocol-Version': '2.0.0' };
  let startTime = Math.max(Date.parse(checkpoint.activatedAt), Number(checkpoint.sinceId ?? 0));
  const items = []; const seen = new Set();
  for (let page = 0; page < MAX_PAGES; page++) {
    await touch();
    const url = new URL('/rest/memberChangeLogs', API);
    url.searchParams.set('q', 'memberAndApplication');
    url.searchParams.set('startTime', String(startTime));
    url.searchParams.set('count', String(CHANGELOG_COUNT));
    const body = await getJson(fetch, url, { headers, timeoutMs, permissionHint: permission('portability') });
    if (!object(body) || !Array.isArray(body.elements)) throw malformed();
    let latest = startTime; let fresh = 0;
    for (const row of body.elements) {
      if (!object(row) || !Number.isSafeInteger(row.processedAt)) throw malformed();
      if (row.processedAt > latest) latest = row.processedAt;
      const key = row.id ?? row.activityId;
      if (seen.has(key)) continue;
      seen.add(key); fresh++;
      const post = changelogItem(row, checkpoint.account, checkpoint.activatedAt, until);
      if (post) items.push(post);
    }
    if (body.elements.length < CHANGELOG_COUNT || !fresh || latest === startTime) return { items, sinceId: String(latest) };
    startTime = latest;
  }
  throw problem('pagination_blocked', 'LinkedIn changelog page safety limit reached; checkpoint unchanged.');
}
