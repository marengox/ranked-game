// Optional enrichment (setting the secret enrich.exaApiKey turns it on; unset means no lookup).
// Who is the counterparty? Exa's search API turns a domain (or a company name) into a short business profile (what it
// does, its summary) that the relevance gate and the scorer read as untrusted evidence next to the event. It is a hint,
// never a ruling: a miss, an error or a missing key means no profile and the event is judged without one.
//
// - Only outreach from a mailbox, a calendar or a signed notice is looked up. A Customers-drive folder already says what it is.
// - A domain is exact (includeDomains). A name is not: it is only kept when the result clearly carries that name.
// - One lookup per counterparty, cached in sync_state: hits for 90 days, misses for 7.
const API = 'https://api.exa.ai/search';
import { OWN_DOMAINS } from '../../engine/counterparty-intake.js';
const LOOKED_UP = new Set(['signed', 'calendar', 'email', 'bank']);
const FREE_MAIL = new Set(['gmail.com', 'googlemail.com', 'outlook.com', 'hotmail.com', 'live.com', 'yahoo.com', 'icloud.com', 'me.com', 'proton.me', 'protonmail.com', 'aol.com', 'gmx.com', 'gmx.net', 'web.de', 'qq.com', '163.com']);
const DIRECTORY_HOSTS = new Set(['linkedin.com', 'crunchbase.com', 'pitchbook.com', 'x.com', 'twitter.com', 'facebook.com', 'instagram.com', 'wikipedia.org', 'youtube.com', 'github.com', 'ycombinator.com', 'bloomberg.com', 'glassdoor.com', 'zoominfo.com']);
const HIT_TTL_MS = 90 * 86_400_000, MISS_TTL_MS = 7 * 86_400_000;
// A rejected key (401/402/403) pauses lookups for 10 minutes; a slow or failing API for 2, so a bad spell cannot hold every event.
const PAUSE_MS = 10 * 60_000, TRANSIENT_PAUSE_MS = 2 * 60_000;
const NAME_MAX = 40;
const clip = (s, n) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length <= n ? t : t.slice(0, n - 1) + '…'; };
const compact = (s) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g, '');
const LEGAL = /\b(inc|llc|lp|llp|ltd|limited|corp|corporation|gmbh|plc|co)\b\.?/gi;

// What to look up for an outreach event: { domain } | { name } | null.
export function counterpartyOf(event) {
  if (event?.kind !== 'outreach' || !LOOKED_UP.has(event.source)) return null;
  const raw = String(event.counterparty ?? event.prospect ?? '').split('#')[0].trim();
  if (!raw || raw.includes('@')) return null; // a person on free mail is not a company
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(raw)) { const domain = raw.toLowerCase(); return OWN_DOMAINS.includes(domain) || FREE_MAIL.has(domain) ? null : { domain }; }
  const words = raw.replace(/\s*\([^)]*\)/g, ' ').replace(LEGAL, ' ').split(/\s+/).filter(Boolean);
  while (words.length > 1 && words.join(' ').length > NAME_MAX) words.pop();
  const name = words.join(' ');
  return name.length >= 3 && name.length <= NAME_MAX ? { name } : null;
}

const hostOf = (url) => {
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/^www\./, '');
    if (!host || DIRECTORY_HOSTS.has(host) || [...DIRECTORY_HOSTS].some((d) => host.endsWith(`.${d}`))) return null;
    return host;
  } catch { return null; }
};

const cleanTitle = (title) => String(title ?? '').split(/\s+[|\-–—:]\s+/)[0].trim();

// A name lookup is a guess. Keep the company only when its title, or its domain's first label, is the searched name
// (or the other way round), so "Ada Bain" never becomes "Bain & Company".
export function nameMatches(searched, brand) {
  const wanted = compact(String(searched).replace(LEGAL, ' '));
  const label = compact(String(brand?.domain ?? '').split('.')[0]);
  return [compact(String(brand?.title ?? '').replace(LEGAL, ' ')), label].some((c) => c.length >= 5 && wanted.length >= 4 && (wanted.includes(c) || c.includes(wanted)));
}

const NOTHING_KNOWN = /\bno (company )?(information|data)\b|\bnot provided\b|\binsufficient\b/i;
export const usable = (p) => !NOTHING_KNOWN.test(p.description) && p.description.length >= 20;

const toProfile = (result, searched, how, fallbackDomain = null) => {
  const resultDomain = hostOf(result.url) ?? fallbackDomain;
  const title = cleanTitle(result.title) || resultDomain || searched;
  const description = clip(result.summary || result.text || '', 400);
  return {
    source: 'exa',
    lookedUpBy: how,
    searched,
    matched: clip(title, 80),
    domain: resultDomain ?? null,
    description,
    ...(result.url ? { url: result.url } : {}),
  };
};

export function createExa({ apiKey, fetch: request = globalThis.fetch, timeout = 30_000, retries = 3, sleep = (ms) => new Promise((done) => setTimeout(done, ms)) }) {
  return async function lookup({ domain, name }, attempt = 0) {
    const body = domain
      ? {
          query: domain,
          type: 'auto',
          numResults: 3,
          includeDomains: [domain],
          contents: {
            summary: { query: 'What does this company or organization do and what industries does it serve?' },
            text: { maxCharacters: 500 },
          },
        }
      : {
          query: `${name} company`,
          type: 'auto',
          category: 'company',
          numResults: 5,
          contents: {
            summary: { query: 'What does this company or organization do and what industries does it serve?' },
            text: { maxCharacters: 500 },
          },
        };
    let response;
    try {
      response = await request(API, {
        method: 'POST',
        headers: { 'x-api-key': apiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeout),
      });
    } catch (cause) { throw Object.assign(new Error(`exa: request failed (${cause.name || 'network'})`), { transient: true }); }
    if (response.status === 400 || response.status === 404) return null;
    if (response.status === 429 && attempt < retries) {
      await sleep(Math.min(20_000, (Number(response.headers?.get?.('retry-after')) || 2 ** (attempt + 1)) * 1000));
      return lookup({ domain, name }, attempt + 1);
    }
    if (!response.ok) throw Object.assign(new Error(`exa: HTTP ${response.status}`), { fatal: [401, 402, 403].includes(response.status), transient: response.status === 429 || response.status >= 500 });
    const data = await response.json().catch(() => null);
    const results = Array.isArray(data?.results) ? data.results : [];
    for (const item of results) {
      if (!item || (!item.title && !item.summary && !item.text)) continue;
      const itemDomain = hostOf(item.url) ?? (domain || null);
      if (name && !nameMatches(name, { title: cleanTitle(item.title), domain: itemDomain })) continue;
      const profile = toProfile(item, domain ?? name, domain ? 'domain' : 'name', domain || null);
      if (usable(profile)) return profile;
    }
    return null;
  };
}

// store: getState/setState. lookup: createExa(...). Returns async (event) => profile | null; it never throws.
export function createEnricher({ store, lookup, now = () => Date.now(), log = () => {}, concurrency = 4 }) {
  const inflight = new Map();
  let running = 0; const queue = [];
  const slot = async () => { if (running >= concurrency) await new Promise((go) => queue.push(go)); running += 1; };
  const free = () => { running -= 1; queue.shift()?.(); };
  let pausedUntil = 0;
  return async function enrich(event) {
    const who = counterpartyOf(event);
    if (!who) return null;
    const key = `counterparty_profile:${who.domain ? 'domain' : 'name'}:${who.domain ?? compact(who.name)}`;
    try {
      const cached = await store.getState(key);
      if (cached) {
        const { profile, at } = JSON.parse(cached);
        if (now() - at < (profile ? HIT_TTL_MS : MISS_TTL_MS)) return profile;
      }
      if (now() < pausedUntil) return null;
      if (!inflight.has(key)) {
        inflight.set(key, (async () => {
          try {
            await slot();
            let profile; try { profile = await lookup(who); } finally { free(); }
            await store.setState(key, JSON.stringify({ profile, at: now() }));
            return profile;
          } catch (error) {
            if (error.fatal || error.transient) { pausedUntil = now() + (error.fatal ? PAUSE_MS : TRANSIENT_PAUSE_MS); log('ranked_enrich_paused', { error: error.message }); }
            else log('ranked_enrich_failed', { error: error.message });
            return null;
          } finally { inflight.delete(key); }
        })());
      }
      return await inflight.get(key);
    } catch (error) { log('ranked_enrich_failed', { error: error.message }); return null; }
  };
}
