// Deep module for counterparty identity: who is us, prospect keys, counterparty name resolution, and cross-checking
// which players' mailboxes saw a counterparty. Channel wire formats are read by their adapters, never here.
import { PLAYERS } from './rules.js';

// The company's own email domains (set by loadEngine from access.allowedDomains, company.otherDomains
// and the players' sign-in addresses):
// a teammate writing from one is one of us, never the counterparty of a thread or a meeting.
export let OWN_DOMAINS = [];
export function setOwnDomains(list) { OWN_DOMAINS = [...new Set(list.map((d) => String(d).trim().toLowerCase()).filter(Boolean))]; }
export const isOwnAddress = (addr) => OWN_DOMAINS.some((d) => String(addr ?? '').toLowerCase().endsWith(`@${d}`));

export const FREE_MAIL = new Set([
  'gmail.com', 'googlemail.com', 'outlook.com', 'hotmail.com', 'live.com',
  'yahoo.com', 'icloud.com', 'me.com', 'proton.me', 'protonmail.com', 'aol.com',
]);

// A prospect is a company, so its email domain. Free mail has no company behind it: use the person.
export function prospectOf(email) {
  const domain = String(email ?? '').toLowerCase().split('@')[1] ?? '';
  return FREE_MAIL.has(domain) ? String(email).toLowerCase() : domain;
}

// Canonical corporate/legal suffixes shared across Ranked and KPI finance.
const foldAccents = (s) => String(s ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
export const LEGAL_SUFFIX = /\b(inc|incorporated|ltd|limited|llc|llp|lp|plc|gmbh|ag|sa|spa|srl|bv|corp|corporation|co(?!-)|company|group|holdings|partners|ventures|capital|fund\s+(?:[ivx]+|\d+)|fund)\b/gi;
const DOTTED_LEGAL_SUFFIX = /(?:^|\s)(?:l\.?p\.?|l\.?l\.?c\.?|l\.?l\.?p\.?|s\.?p\.?a\.?|s\.?r\.?l\.?|s\.?a\.?|inc\.?|ltd\.?|corp\.?|co\.(?!-)|gmbh|plc|ag)(?=$|\s|,)/gi;
const STRICT_LEGAL_SUFFIX = /\b(inc|incorporated|ltd|limited|llc|llp|lp|plc|gmbh|ag|sa|spa|srl|bv|corp|corporation|co(?!-)|company|fund\s+(?:[ivx]+|\d+)|fund)\b/gi;
const TRUST_TAIL = /\b(?:the\s+)?(?:(?:revocable|irrevocable|living|family|marital|charitable)\s+trust\b.*|trust\s+(?:uad|under|dated|agreement|ttee|trustee)\b.*)$/i;
const CARE_OF_TAIL = /\b(?:c\/o|f\/b\/o|fbo)\b.*$/i;
const TRUSTEE_WORDS = /\b(?:ttee|trustee|uad(?:\s+\d{1,4}[\/-]\d{1,2}(?:[\/-]\d{2,4})?)?|dba|d\/b\/a)\b/gi;

// Strip wire/trust boilerplate and single-letter middle initials from personal or trust names while keeping corporate words intact.
export function stripTrustAndInitials(name) {
  let text = foldAccents(name).trim();
  if (!text) return '';
  if (text.includes('@') || /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(text)) return text;
  text = text
    .replace(TRUST_TAIL, ' ')
    .replace(CARE_OF_TAIL, ' ')
    .replace(TRUSTEE_WORDS, ' ')
    .replace(/\s*\+\s*/g, ' & ')
    .replace(/\s*&\s*/g, ' & ')
    .replace(DOTTED_LEGAL_SUFFIX, ' ')
    .replace(/[.,]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const tokens = text.split(' ').filter(Boolean);
  if (tokens.length >= 3) {
    const filtered = tokens.filter((tok, i) => !(i > 0 && i < tokens.length - 1 && /^[a-z]$/i.test(tok) && /^[a-z][a-z-]{1,}$/i.test(tokens[i - 1]) && /^[a-z][a-z-]{1,}$/i.test(tokens[i + 1])));
    if (filtered.length >= 2) return filtered.join(' ');
  }
  return tokens.join(' ');
}

// Canonical counterparty key: one company however signed notices, Drive folders and the judge spell it.
export function prospectKey(name) {
  const cleaned = stripTrustAndInitials(name).toLowerCase();
  if (!cleaned || cleaned.includes('@') || /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(cleaned)) return cleaned;
  return cleaned.replace(STRICT_LEGAL_SUFFIX, ' ').replace(/\s+/g, ' ').trim();
}

export const normaliseEntityWords = (name) => ` ${foldAccents(stripTrustAndInitials(name)).toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/\b(inc|incorporated|ltd|limited|llc|llp|lp|plc|gmbh|ag|sa|spa|srl|bv|corp|corporation|co|company|group|holdings)\b/g, ' ').replace(/\s+/g, ' ').trim()} `;
const compactAlphaNum = (s) => foldAccents(stripTrustAndInitials(s)).toLowerCase().replace(STRICT_LEGAL_SUFFIX, ' ').replace(/[^a-z0-9]/g, '');

// True when two counterparty strings refer to the same person or organization (handles trust names, initials, legal suffixes, diacritics, swapped/extra surnames, and common short first-name forms).
export function counterpartyMatches(a, b) {
  const ka = prospectKey(a);
  const kb = prospectKey(b);
  if (!ka || !kb) return false;
  if (ka === kb) return true;
  if (ka.includes('@') || kb.includes('@')) return ka === kb;
  if (compactAlphaNum(a).length >= 5 && compactAlphaNum(a) === compactAlphaNum(b)) return true;
  const wa = ka.split(/[\s-]+/).filter((w) => w.length >= 2);
  const wb = kb.split(/[\s-]+/).filter((w) => w.length >= 2);
  if (wa.length >= 2 && wb.length >= 2 && wa.at(-1) === wb.at(-1) && wa.at(-1).length >= 4) {
    const fa = wa[0], fb = wb[0];
    if (fa === fb) return true;
    const prefix = Math.min(fa.length, fb.length) >= 4 ? 4 : Math.min(fa.length, fb.length) >= 3 ? 3 : 0;
    if (prefix && fa.slice(0, prefix) === fb.slice(0, prefix)) return true;
  }
  if (wa.length >= 2 && wb.length >= 2) {
    const [shorter, longer] = wa.length <= wb.length ? [wa, new Set(wb)] : [wb, new Set(wa)];
    const strong = shorter.filter((w) => w.length >= 4);
    if (strong.length >= 2 && strong.every((w) => longer.has(w))) return true;
  }
  const na = normaliseEntityWords(a).trim();
  const nb = normaliseEntityWords(b).trim();
  if (na.length >= 5 && nb.length >= 5 && (na === nb || na.includes(nb) || nb.includes(na))) return true;
  return false;
}

// Qualification needs a stricter identity than attribution. Ignore spacing in normalized names
// (including on the first import), but never assume one customer is another just because it contains its name.
export const qualificationKey = (prospect) => prospect.replaceAll(' ', '');

export function qualificationResolver(aliases, qualifications) {
  const canonical = new Map();
  for (const part of String(aliases ?? '').split(';')) {
    const [name, list] = part.split('=');
    const key = prospectKey(name);
    if (!key || !list) continue;
    for (const alias of [key, ...list.split('|').map(prospectKey)].filter(Boolean)) {
      canonical.set(qualificationKey(alias), key);
    }
  }
  const current = (name) => {
    const key = prospectKey(name);
    return canonical.get(qualificationKey(key)) ?? key;
  };
  // Reconcile both the saved prospect and its original signal with today's aliases. Keep the old reservation
  // (and ledger ref) even when the canonical name changes. Rows arrive earliest first.
  const reserved = new Map();
  for (const { prospect, counterparty } of qualifications) {
    for (const name of [prospect, counterparty].filter(Boolean)) {
      const key = qualificationKey(current(name));
      if (key && !reserved.has(key)) reserved.set(key, prospect);
    }
  }
  return (name) => {
    const key = current(name);
    return reserved.get(qualificationKey(key)) ?? key;
  };
}

// Resolve a candidate's prospect key against already-known prospects (counted deals/signals) and configured aliases.
export function resolveCounterparty(candidateName, { knownProspects = [], aliases = '' } = {}) {
  const key = prospectKey(candidateName);
  if (!key) return '';
  for (const part of String(aliases ?? '').split(';')) {
    const [canonical, list] = part.split('=');
    if (!canonical?.trim() || !list) continue;
    const names = [canonical.trim(), ...list.split('|').map((s) => s.trim()).filter(Boolean)];
    if (names.some((n) => counterpartyMatches(n, candidateName))) return prospectKey(canonical.trim());
  }
  const exact = knownProspects.find((p) => prospectKey(p) === key);
  if (exact) return exact;
  const matched = knownProspects.find((p) => counterpartyMatches(p, candidateName));
  return matched ?? key;
}

function textMentionsCounterparty(text, { key, raw, email, domain }) {
  const hay = String(text ?? '').toLowerCase();
  if (!hay) return false;
  if (email && hay.includes(email)) return true;
  if (domain && hay.includes(domain)) return true;
  if (key && key.length >= 4 && hay.includes(key)) return true;
  const words = key.split(' ').filter((w) => w.length >= 3);
  if (words.length >= 2 && words.every((w) => hay.includes(w))) return true;
  if (raw && raw.length >= 4 && hay.includes(raw.toLowerCase())) return true;
  return false;
}

// Cross-check Gmail caches, signals, and prior email-derived outreach to find EVERY player whose inbox
// received email involving the counterparty. Returns players in canonical PLAYERS order, or [] if none.
export function findMatchingEmailPlayers({
  prospect,
  counterparty = null,
  mailboxes = [],
  signals = [],
  outreachRows = [],
  since = null,
} = {}) {
  const name = counterparty || prospect;
  const key = prospectKey(name);
  if (!key) return [];
  const raw = String(name ?? '').trim();
  const email = key.includes('@') ? key : null;
  const domain = !email && /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(key) ? key : null;
  const cutoff = since ? Date.parse(since) : null;
  const within = (at) => !cutoff || !at || Date.parse(at) >= cutoff;
  const matched = new Set();

  // 1. Cached/live Gmail messages in each player's mailbox ({ player, outreach, replies, signed }).
  for (const box of mailboxes) {
    if (!box?.player) continue;
    const rows = [
      ...(Array.isArray(box.outreach) ? box.outreach : Object.values(box.outreach ?? {})),
      ...(Array.isArray(box.replies) ? box.replies : Object.values(box.replies ?? {})),
      ...(Array.isArray(box.signed) ? box.signed : Object.values(box.signed ?? {})),
      ...(Array.isArray(box.conversations) ? box.conversations : Object.values(box.conversations ?? {})),
    ];
    for (const row of rows) {
      if (!within(row.at)) continue;
      if (row.prospect && (counterpartyMatches(row.prospect, name) || counterpartyMatches(row.prospect, prospect))) {
        matched.add(box.player);
        break;
      }
      const conversation = row.conversation ?? (row.participants ? row : null);
      const messageText = [
        row.title, row.subject, row.snippet, row.body, row.sender,
        ...(conversation?.participants ?? []).flatMap((p) => [p.name, p.identity]),
        ...(conversation?.messages ?? []).map((m) => m.text),
      ].filter(Boolean).join('\n');
      if (textMentionsCounterparty(messageText, { key, raw, email, domain })) {
        matched.add(box.player);
        break;
      }
    }
  }

  // 2. Stored signals from Gmail (e.g. e-sign notices in multiple players' mailboxes).
  for (const sig of signals) {
    if (!sig?.player || sig.source === 'drive' || sig.source === 'bank') continue;
    if (!within(sig.occurred_at ?? sig.at)) continue;
    if (sig.counterparty && counterpartyMatches(sig.counterparty, name)) {
      matched.add(sig.player);
      continue;
    }
    const sigText = [sig.subject, sig.sender, sig.evidence?.snippet, sig.evidence?.body].filter(Boolean).join('\n');
    if (textMentionsCounterparty(sigText, { key, raw, email, domain })) matched.add(sig.player);
  }

  // 3. Prior counted/pending email-based outreach rows with player attribution.
  for (const row of outreachRows) {
    if (!row?.player || !['email', 'signed'].includes(row.source)) continue;
    if (!within(row.occurred_at ?? row.at)) continue;
    if (counterpartyMatches(row.prospect, name) || counterpartyMatches(row.prospect, prospect)) {
      matched.add(row.player);
    }
  }

  return PLAYERS.map((p) => p.id).filter((id) => matched.has(id));
}
