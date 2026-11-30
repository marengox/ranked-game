// X API v2 reads for the X connector: resolve a handle to a user id, and read a user's own posts.
// Every call uses the company's app bearer token. X's read API is paid (pay-per-use credits or a paid tier); a 402
// or 403 puts the source in permission_blocked with the reason shown on the admin page.
import { getJson, instant, malformed, object, problem, socialItem, contentAlias } from '../social/core.js';

export const API = 'https://api.x.com';
const MAX_PAGES = 100;
// The user timeline returns at most the latest 3200 posts; a saturated window cannot prove completeness.
const HISTORY_LIMIT = 3200;
// Each pass rereads this far behind the last checkpoint so replies in a recent self-thread find their root.
export const LOOKBACK_MS = 7 * 24 * 3_600_000;
export const HANDLE = /^@?([A-Za-z0-9_]{1,15})$/;
const PERMISSION = 'the X app needs paid read access to user timelines (check the bearer token and the account\'s plan or credits)';

export const normalizeHandle = (value) => {
  const m = HANDLE.exec(String(value ?? '').trim());
  return m ? m[1].toLowerCase() : null;
};

// GET /2/users/by/username/:username -> the numeric user id.
export async function resolveHandle(fetch, handle, { token, timeoutMs }) {
  const body = await getJson(fetch, new URL(`/2/users/by/username/${encodeURIComponent(handle)}`, API),
    { headers: { Authorization: `Bearer ${token}` }, timeoutMs, permissionHint: PERMISSION });
  if (!object(body?.data)) {
    if (Array.isArray(body?.errors) && body.errors.length) throw problem('identity_unknown', `X has no account @${handle}; ask the player to fix their handle.`);
    throw malformed();
  }
  if (typeof body.data.id !== 'string' || !/^\d{1,19}$/.test(body.data.id)) throw malformed();
  return body.data.id;
}

const stripUrls = (text) => text.replace(/https?:\/\/\S+/g, '').replace(/\s+/g, ' ').trim();

function xItem(row, account, activatedAt, until, ownConversations, mediaByKey, tweetsById) {
  if (!object(row) || row.author_id !== account) return null;
  if (row.referenced_tweets?.some((r) => r.type === 'retweeted')) return null;
  if (row.referenced_tweets?.some((r) => r.type === 'replied_to') && !ownConversations.has(row.conversation_id)) return null;
  if (typeof row.id !== 'string' || !/^\d{1,19}$/.test(row.id) || typeof row.text !== 'string') throw malformed();
  if (row.conversation_id !== undefined && (typeof row.conversation_id !== 'string' || !/^\d{1,19}$/.test(row.conversation_id))) throw malformed();
  const at = instant(row.created_at);
  let text = typeof row.note_tweet?.text === 'string' && row.note_tweet.text.trim() ? row.note_tweet.text : row.text;
  if (at < activatedAt || at >= until || !text.trim()) return null;
  for (const entity of row.entities?.urls ?? []) {
    if (typeof entity.url === 'string' && typeof (entity.unwound_url ?? entity.expanded_url) === 'string') {
      text = text.split(entity.url).join(entity.unwound_url ?? entity.expanded_url);
    }
  }
  const quotedRef = row.referenced_tweets?.find((r) => r.type === 'quoted');
  if (quotedRef && !stripUrls(text)) return null; // a bare quote repost without commentary
  const media = (row.attachments?.media_keys ?? []).map((k) => mediaByKey.get(k)).filter(Boolean);
  const quotedTweet = quotedRef ? (tweetsById.get(quotedRef.id) ?? { id: quotedRef.id }) : null;
  const content = media.length || quotedTweet ? { ...(media.length ? { media } : {}), ...(quotedTweet ? { quotedTweet } : {}) } : null;
  return socialItem('x', account, row.id, at, text, `https://x.com/i/web/status/${row.id}`, { thread: row.conversation_id ?? row.id, content });
}

// Replies count as original thread content only when the same read also shows our own root post.
export function xThreadItems(rows, account, activatedAt, until, mediaByKey = new Map(), tweetsById = new Map()) {
  const roots = new Set(rows.filter((r) => r?.author_id === account && r.id === r.conversation_id
    && !r.referenced_tweets?.some((ref) => ref.type !== 'quoted')).map((r) => r.id));
  const posts = rows.map((r) => xItem(r, account, activatedAt, until, roots, mediaByKey, tweetsById)).filter(Boolean);
  const threads = new Map();
  for (const post of posts) {
    const thread = post.aliases.find((a) => a.startsWith('thread:x:'));
    if (!threads.has(thread)) threads.set(thread, []);
    threads.get(thread).push(post);
  }
  for (const group of threads.values()) {
    group.sort((a, b) => a.eventAt.localeCompare(b.eventAt) || a.key.localeCompare(b.key));
    const alias = contentAlias(group.map((p) => p.text).join('\n\n'));
    for (const post of group) post.aliases.push(alias);
  }
  return posts;
}

const xTime = (ms) => new Date(Math.floor(ms / 1000) * 1000).toISOString().replace('.000Z', 'Z');

// GET /2/users/:id/tweets for (checkpoint.through - LOOKBACK, until], never before activation. Follows every page.
export async function pollX(fetch, checkpoint, until, touch, { token, timeoutMs }) {
  const headers = { Authorization: `Bearer ${token}` };
  const from = Math.max(Date.parse(checkpoint.activatedAt), checkpoint.through ? Date.parse(checkpoint.through) - LOOKBACK_MS : 0);
  const rows = []; const mediaByKey = new Map(); const tweetsById = new Map(); const visited = new Set();
  let next = '';
  for (let page = 0; page < MAX_PAGES; page++) {
    if (visited.has(next)) throw problem('pagination_blocked', 'X pagination loop; checkpoint unchanged.');
    visited.add(next);
    await touch();
    const url = new URL(`/2/users/${checkpoint.account}/tweets`, API);
    url.searchParams.set('max_results', '100');
    url.searchParams.set('exclude', 'retweets');
    url.searchParams.set('tweet.fields', 'id,text,author_id,created_at,conversation_id,referenced_tweets,attachments,entities,note_tweet');
    url.searchParams.set('expansions', 'attachments.media_keys,referenced_tweets.id');
    url.searchParams.set('media.fields', 'type,url,preview_image_url,alt_text');
    url.searchParams.set('start_time', xTime(Math.min(from, Date.parse(until) - 1000)));
    url.searchParams.set('end_time', xTime(Date.parse(until)));
    if (next) url.searchParams.set('pagination_token', next);
    const body = await getJson(fetch, url, { headers, timeoutMs, permissionHint: PERMISSION });
    if (!object(body)) throw malformed();
    const fatal = Array.isArray(body.errors) ? body.errors.filter((e) => !object(e) || e.section !== 'includes')
      : (body.errors && Object.keys(body.errors).length ? [body.errors] : []);
    if (fatal.length) throw malformed();
    if (!object(body.meta) || !Number.isInteger(body.meta.result_count) || !Array.isArray(body.data ?? [])
      || body.meta.result_count !== (body.data ?? []).length) throw malformed();
    for (const m of body.includes?.media ?? []) {
      if (object(m) && typeof m.media_key === 'string') {
        mediaByKey.set(m.media_key, { type: m.type ?? 'media', url: m.url ?? m.preview_image_url ?? null, ...(m.alt_text ? { altText: m.alt_text } : {}) });
      }
    }
    for (const t of body.includes?.tweets ?? []) {
      if (object(t) && typeof t.id === 'string' && typeof t.text === 'string') tweetsById.set(t.id, { id: t.id, text: t.text });
    }
    rows.push(...(body.data ?? []));
    if (rows.length >= HISTORY_LIMIT) throw problem('history_blocked', 'X timeline history window saturated; completeness cannot be proven. Checkpoint unchanged.');
    const token2 = body.meta.next_token;
    if (token2 !== undefined && (typeof token2 !== 'string' || !token2)) throw malformed();
    if (!token2) {
      const items = xThreadItems(rows, checkpoint.account, checkpoint.activatedAt, until, mediaByKey, tweetsById);
      let sinceId = checkpoint.sinceId ?? null;
      for (const post of items) if (!sinceId || BigInt(post.id) > BigInt(sinceId)) sinceId = post.id;
      return { items, sinceId };
    }
    next = token2;
  }
  throw problem('pagination_blocked', 'X page safety limit reached; checkpoint unchanged.');
}
