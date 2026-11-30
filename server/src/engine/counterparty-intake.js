// Deep module for inbound signal extraction, counterparty identity resolution, and email cross-checking.
import { PLAYERS } from './rules.js';

// The company's own email domains (set by loadEngine from access.allowedDomains and the players' sign-in addresses):
// a teammate writing from one is one of us, never the counterparty of a thread or a meeting.
export let OWN_DOMAINS = [];
export function setOwnDomains(list) { OWN_DOMAINS = [...new Set(list.map((d) => String(d).trim().toLowerCase()).filter(Boolean))]; }
export const isOwnAddress = (addr) => OWN_DOMAINS.some((d) => String(addr ?? '').toLowerCase().endsWith(`@${d}`));

export const FREE_MAIL = new Set([
  'gmail.com', 'googlemail.com', 'outlook.com', 'hotmail.com', 'live.com',
  'yahoo.com', 'icloud.com', 'me.com', 'proton.me', 'protonmail.com', 'aol.com',
]);

export const AUTOMATED_SENDER = /^(no-?reply|do-?not-?reply|mailer-daemon|postmaster|notifications?|bounce[s]?|auto-?reply|alerts?|support|billing|invoices?|receipts?|auto-?confirm|calendar-notification|gemini-notes)\b/i;

// E-signature services and signing platforms. Only their "it's signed" notices count, never
// requests, reminders, "viewed" notices or marketing.
export const SIGN_SENDERS = [
  'docusign.net', 'pandadoc.com', 'pandadoc.net', 'hellosign.com', 'dropboxsign.com',
  'echosign.com', 'adobesign.com', 'signnow.com', 'yousign.com', 'clerky.com', 'ycombinator.com',
];

// Bank notification domains: settled bank inflows come from kpi_v1.bank_transactions, never alert emails.
export const BANK_ALERT_DOMAINS = ['mercury.com', 'rho.co', 'brex.com'];

export const isSignedNotice = (subject) => /\b(completed|fully signed|final signed|executed|has been signed|you just signed|countersigned)\b/i.test(subject ?? '')
  && !/\b(reminder|viewed|trial|template|update about)\b/i.test(subject ?? '');

export const isSignPlatform = (addr) => SIGN_SENDERS.some((d) => addr.endsWith(`@${d}`) || addr.endsWith(`.${d}`))
  && /^(dse|safes|docs|sign|signature|documents?|hello|noreply|no-reply)\b/i.test(addr.split('@')[0]);

export const isBankAlertSender = (addr) => BANK_ALERT_DOMAINS.some((d) => addr.endsWith(`@${d}`) || addr.endsWith(`.${d}`));

export const addressOf = (headerValue) => {
  const match = /<([^>]+)>/.exec(headerValue ?? '');
  return (match ? match[1] : String(headerValue ?? '')).trim().toLowerCase();
};

export const addressesOf = (headerValue) => {
  if (!headerValue) return [];
  return String(headerValue).split(',').map((part) => addressOf(part)).filter((addr) => addr.includes('@'));
};

// A prospect is a company, so its email domain. Free mail has no company behind it: use the person.
export function prospectOf(email) {
  const domain = String(email ?? '').toLowerCase().split('@')[1] ?? '';
  return FREE_MAIL.has(domain) ? String(email).toLowerCase() : domain;
}

export const isExternalAddress = (addr) => addr.includes('@')
  && !isOwnAddress(addr)
  && !addr.endsWith('calendar.google.com')
  && !addr.endsWith('.luma-mail.com')
  && addr !== 'luma-mail.com'
  && !AUTOMATED_SENDER.test(addr.split('@')[0])
  && !isSignPlatform(addr)
  && !isBankAlertSender(addr);

const header = (message, name) => message.payload?.headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? '';

const isAutomated = (message, from) => AUTOMATED_SENDER.test(from.split('@')[0])
  || /^auto-/i.test(header(message, 'Auto-Submitted'))
  || /^(bulk|auto_reply|list)$/i.test(header(message, 'Precedence'))
  || Boolean(header(message, 'List-Id'));

export const isExternalHumanMessage = (message, from) => isExternalAddress(from) && !isAutomated(message, from);

const decode = (data) => Buffer.from(data ?? '', 'base64url').toString('utf8');
export function plainText(part) {
  if (!part) return '';
  if (['text/plain', 'text/html'].includes(part.mimeType) && part.body?.data) return decode(part.body.data);
  for (const child of part.parts ?? []) { const text = plainText(child); if (text) return text; }
  return '';
}

const serializeMessages = (messages) => messages.map((m) => ({
  from: header(m, 'From'), to: header(m, 'To'), cc: header(m, 'Cc'),
  ...(Number(m.internalDate) ? { date: new Date(Number(m.internalDate)).toISOString() } : {}),
  subject: header(m, 'Subject'), text: plainText(m.payload) || m.snippet || '',
}));

// Outbound outreach counts once per thread when the mailbox owner initiated the thread to a real outside recipient.
export function outreachInThread(thread, owner) {
  const messages = [...(thread.messages ?? [])].sort((a, b) => Number(a.internalDate) - Number(b.internalDate));
  if (!messages.length) return null;
  const first = messages[0];
  if (addressOf(header(first, 'From')) !== owner || isAutomated(first, owner)) return null;
  const recipients = [...addressesOf(header(first, 'To')), ...addressesOf(header(first, 'Cc'))].filter(isExternalAddress);
  if (!recipients.length) return null;
  return {
    prospect: prospectOf(recipients[0]),
    perThread: true,
    at: new Date(Number(first.internalDate)).toISOString(),
    ref: `${thread.id}:outreach`,
    title: header(first, 'Subject'),
    messages: serializeMessages(messages.slice(0, 3)),
  };
}

// Any real reply counts once per thread:
// 1. Outbound thread started by owner where a real outside person answered, OR
// 2. Inbound / warm-intro thread from a real outside person where owner replied.
export function replyInThread(thread, owner) {
  const messages = [...(thread.messages ?? [])].sort((a, b) => Number(a.internalDate) - Number(b.internalDate));
  if (messages.length < 2) return null;
  const firstFrom = addressOf(header(messages[0], 'From'));
  if (firstFrom === owner) {
    for (const message of messages.slice(1)) {
      const from = addressOf(header(message, 'From'));
      if (!isExternalHumanMessage(message, from)) continue;
      return {
        prospect: prospectOf(from),
        perThread: true,
        at: new Date(Number(message.internalDate)).toISOString(),
        ref: thread.id,
        title: header(messages[0], 'Subject'),
        messages: serializeMessages(messages),
      };
    }
    return null;
  }
  const externalMessages = messages.filter((m) => isExternalHumanMessage(m, addressOf(header(m, 'From'))));
  if (!externalMessages.length) return null;
  const ownerReply = messages.slice(1).find((m) => addressOf(header(m, 'From')) === owner && !isAutomated(m, owner));
  if (!ownerReply) return null;
  const firstExternal = addressOf(header(externalMessages[0], 'From'));
  return {
    prospect: prospectOf(firstExternal),
    perThread: true,
    at: new Date(Number(ownerReply.internalDate)).toISOString(),
    ref: thread.id,
    title: header(messages[0], 'Subject'),
    messages: serializeMessages(messages),
  };
}

// Single extraction path shared by cached and uncached Gmail reads.
export function extractThreadEvidence(thread, owner) {
  const sent = outreachInThread(thread, owner);
  const reply = replyInThread(thread, owner);
  const signed = (thread.messages ?? []).filter((message) => {
    const sender = addressOf(header(message, 'From'));
    return SIGN_SENDERS.some((domain) => sender.endsWith(`@${domain}`) || sender.endsWith(`.${domain}`))
      && isSignedNotice(header(message, 'Subject'));
  }).map((message) => ({
    ref: `gmail:${message.id}`,
    source: 'signed',
    at: new Date(Number(message.internalDate)).toISOString(),
    sender: addressOf(header(message, 'From')),
    subject: header(message, 'Subject'),
    snippet: message.snippet ?? '',
    body: plainText(message.payload) || message.snippet || '',
  }));
  return { outreach: sent ? [sent] : [], replies: reply ? [reply] : [], signed };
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

// Canonical counterparty key used for deduplication and cooldown across signed notices, Drive folders, and bank inflows.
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
    ];
    for (const row of rows) {
      if (!within(row.at)) continue;
      if (row.prospect && (counterpartyMatches(row.prospect, name) || counterpartyMatches(row.prospect, prospect))) {
        matched.add(box.player);
        break;
      }
      const messageText = [
        row.title, row.subject, row.snippet, row.body, row.sender,
        ...(row.messages ?? []).flatMap((m) => [m.from, m.to, m.cc, m.subject, m.text]),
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
    if (!row?.player || !['gmail', 'signed'].includes(row.source)) continue;
    if (!within(row.occurred_at ?? row.at)) continue;
    if (counterpartyMatches(row.prospect, name) || counterpartyMatches(row.prospect, prospect)) {
      matched.add(row.player);
    }
  }

  return PLAYERS.map((p) => p.id).filter((id) => matched.has(id));
}
