// Gmail's wire format, read in one place: headers, address lists, MIME bodies, quoted history and automated mail.
// A thread becomes a conversation (engine/conversation.js) for the engine and the models, which never see Gmail's shape.
import { isOwnAddress, prospectOf } from '../../engine/counterparty-intake.js';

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

// A machine, not a person: booking and calendar tools, signing platforms, bank alerts, no-reply and support desks.
export const isAutomatedAddress = (addr) => AUTOMATED_SENDER.test(addr.split('@')[0])
  || addr.endsWith('calendar.google.com')
  || addr.endsWith('.luma-mail.com') || addr === 'luma-mail.com'
  || isSignPlatform(addr)
  || isBankAlertSender(addr);

export const isExternalAddress = (addr) => addr.includes('@') && !isOwnAddress(addr) && !isAutomatedAddress(addr);

export const addressOf = (headerValue) => {
  const match = /<([^>]+)>/.exec(headerValue ?? '');
  return (match ? match[1] : String(headerValue ?? '')).trim().toLowerCase();
};

export const addressesOf = (headerValue) => {
  if (!headerValue) return [];
  return String(headerValue).split(',').map((part) => addressOf(part)).filter((addr) => addr.includes('@'));
};

// "Ana Lee <ana@x.com>, \"Lee, Bo\" <bo@y.com>, c@z.com" -> [{ name, address }]
export function mailboxesOf(header) {
  const found = [];
  const text = Array.isArray(header) ? header.join(', ') : String(header ?? '');
  for (const m of text.matchAll(/(?:"([^"]*)"|([^<>,"]*))\s*<([^<>\s]+@[^<>\s]+)>|([^\s,<>"]+@[^\s,<>"]+)/g)) {
    found.push({ name: String(m[1] ?? m[2] ?? '').replace(/^'+|'+$/g, '').trim(), address: String(m[3] ?? m[4]).toLowerCase() });
  }
  return found;
}

const header = (message, name) => message.payload?.headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? '';

// Mailing lists, bulk mail and auto-replies say so in their headers, whoever sends them.
const isAutomatedMail = (message) => /^auto-/i.test(header(message, 'Auto-Submitted'))
  || /^(bulk|auto_reply|list)$/i.test(header(message, 'Precedence'))
  || Boolean(header(message, 'List-Id'));
const isAutomated = (message, from) => AUTOMATED_SENDER.test(from.split('@')[0]) || isAutomatedMail(message);

export const isExternalHumanMessage = (message, from) => isExternalAddress(from) && !isAutomated(message, from);

const decode = (data) => Buffer.from(data ?? '', 'base64url').toString('utf8');
export function plainText(part) {
  if (!part) return '';
  if (['text/plain', 'text/html'].includes(part.mimeType) && part.body?.data) return decode(part.body.data);
  for (const child of part.parts ?? []) { const text = plainText(child); if (text) return text; }
  return '';
}

// Mail bodies arrive as plain text or raw HTML, each carrying the whole quoted history. A conversation keeps each
// message's own words: no markup, no quoted replies.
const clip = (text, max) => { const s = String(text ?? ''); return s.length <= max ? s : `${s.slice(0, max)} [${s.length - max} more characters not shown]`; };
const stripHtml = (text) => (/<\/?(html|body|div|p|br|table|span|td|a)\b/i.test(text)
  ? text.replace(/<(style|script|head)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<(br|\/p|\/div|\/tr|\/li|\/h\d)\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&rsquo;|&lsquo;/g, "'")
  : text);
export function ownText(text) {
  let own = stripHtml(String(text ?? '')).replace(/\r/g, '').split('\n').filter((line) => !/^\s*>/.test(line)).join('\n');
  const quoted = own.search(/\n[ \t]*(On [^\n]{6,200}\n?[^\n]{0,80}wrote:|-{2,} ?Original Message|From: [^\n]+@[^\n]+\n(Sent|Date):)/);
  if (quoted > 0) own = own.slice(0, quoted);
  own = own.replace(/[ \t]+\n/g, '\n').replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  // Never empty: a message that is only a quote is shown by its start.
  return own || clip(stripHtml(String(text ?? '')).replace(/\s+/g, ' ').trim(), 300);
}

// Mail as the conversation builder reads it: { from, to, cc, at, text, automated } with raw header values.
const mailOf = (message) => ({
  from: header(message, 'From'), to: header(message, 'To'), cc: header(message, 'Cc'),
  at: Number(message.internalDate) ? new Date(Number(message.internalDate)).toISOString() : null,
  text: plainText(message.payload) || message.snippet || '',
  automated: isAutomatedMail(message),
});

function buildConversation(ref, mails, owner) {
  const participants = new Map();
  const meet = (address, name) => {
    if (!participants.has(address)) {
      const us = address === owner || isOwnAddress(address);
      participants.set(address, { role: us ? 'player' : 'party', identity: address, ...(name ? { name } : {}), ...(isAutomatedAddress(address) ? { automated: true } : {}) });
    } else if (name && !participants.get(address).name) participants.get(address).name = name;
    return address;
  };
  const messages = [];
  for (const mail of mails) {
    const [from] = mailboxesOf(mail.from);
    const sender = from ? meet(from.address, from.name) : null;
    for (const { name, address } of [...mailboxesOf(mail.to), ...mailboxesOf(mail.cc)]) meet(address, name);
    if (!sender) continue;
    const automated = mail.automated || isAutomatedAddress(sender);
    messages.push({ sender, ...(mail.at ? { at: mail.at } : {}), text: ownText(mail.text), ...(automated ? { automated: true } : {}) });
  }
  return { channel: 'email', ref, participants: [...participants.values()], messages };
}

const byTime = (thread) => [...(thread.messages ?? [])].sort((a, b) => Number(a.internalDate) - Number(b.internalDate));

// The conversation of a Gmail thread, read from the mailbox of `owner` (a player): the owner and teammates are
// players, everyone else is a party; messages in time order, each with only its sender's own words.
export function conversationOf(thread, owner, { limit = Infinity } = {}) {
  return buildConversation(thread.id, byTime(thread).slice(0, limit).map(mailOf), String(owner ?? '').toLowerCase());
}

// Evidence rows stored before conversations carried Gmail-shaped messages ({ from, to, cc, date, subject, text }).
// They are rebuilt on read, so the engine only ever sees conversations.
export function withConversation(row, owner) {
  if (!row || row.conversation || !Array.isArray(row.messages)) return row;
  const { messages, ...rest } = row;
  const ref = String(row.ref ?? '').replace(/:outreach$/, '');
  const mails = messages.map((m) => ({ from: m?.from, to: m?.to, cc: m?.cc, at: m?.date ?? null, text: m?.text ?? '', automated: false }));
  return { ...rest, conversation: buildConversation(ref, mails, String(owner ?? '').toLowerCase()) };
}

// Outbound outreach counts once per thread when the mailbox owner initiated the thread to a real outside recipient.
export function outreachInThread(thread, owner) {
  const messages = byTime(thread);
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
    conversation: conversationOf(thread, owner, { limit: 3 }),
  };
}

// Any real reply counts once per thread:
// 1. Outbound thread started by owner where a real outside person answered, OR
// 2. Inbound / warm-intro thread from a real outside person where owner replied.
export function replyInThread(thread, owner) {
  const messages = byTime(thread);
  if (messages.length < 2) return null;
  const row = (prospect, at) => ({ prospect, perThread: true, at: new Date(Number(at)).toISOString(), ref: thread.id, title: header(messages[0], 'Subject'), conversation: conversationOf(thread, owner) });
  const firstFrom = addressOf(header(messages[0], 'From'));
  if (firstFrom === owner) {
    for (const message of messages.slice(1)) {
      const from = addressOf(header(message, 'From'));
      if (isExternalHumanMessage(message, from)) return row(prospectOf(from), message.internalDate);
    }
    return null;
  }
  const externalMessages = messages.filter((m) => isExternalHumanMessage(m, addressOf(header(m, 'From'))));
  if (!externalMessages.length) return null;
  const ownerReply = messages.slice(1).find((m) => addressOf(header(m, 'From')) === owner && !isAutomated(m, owner));
  if (!ownerReply) return null;
  return row(prospectOf(addressOf(header(externalMessages[0], 'From'))), ownerReply.internalDate);
}

// A signing platform's "it's signed" notice: a stage the channel itself states, not a conversation.
export function signedNotice(message) {
  const subject = header(message, 'Subject');
  return {
    ref: `gmail:${message.id}`,
    source: 'signed',
    at: new Date(Number(message.internalDate)).toISOString(),
    sender: addressOf(header(message, 'From')),
    subject,
    snippet: message.snippet ?? '',
    body: plainText(message.payload) || message.snippet || '',
  };
}
export const isSignedNoticeMessage = (message) => {
  const sender = addressOf(header(message, 'From'));
  return SIGN_SENDERS.some((domain) => sender.endsWith(`@${domain}`) || sender.endsWith(`.${domain}`)) && isSignedNotice(header(message, 'Subject'));
};

// Single extraction path shared by cached and uncached Gmail reads.
export function extractThreadEvidence(thread, owner) {
  const sent = outreachInThread(thread, owner);
  const reply = replyInThread(thread, owner);
  const signed = (thread.messages ?? []).filter(isSignedNoticeMessage).map(signedNotice);
  return { outreach: sent ? [sent] : [], replies: reply ? [reply] : [], signed };
}
