// Gmail's wire format, read in one place: headers, address lists, MIME bodies, quoted history and automated mail.
// A thread becomes a conversation (engine/conversation.js) for the engine and the models, which never see Gmail's shape.
import { feedString, messageObservation } from './customer-feed.js';
import { isOwnAddress } from '../../engine/counterparty-intake.js';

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

export const addressOf = (headerValue) => {
  const match = /<([^>]+)>/.exec(headerValue ?? '');
  return (match ? match[1] : String(headerValue ?? '')).trim().toLowerCase();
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

// Mailing lists, bulk mail, auto-replies and Google Calendar appointment-scheduling notices (which Google sends From
// the calendar owner's own address without Auto-Submitted/Precedence headers).
const isCalendarBookingNotice = (subject, text) => /^Appointment (booked|canceled|cancelled|updated):/i.test(String(subject ?? '').trim())
  && /Powered by Google Calendar appointment scheduling/i.test(text);
const isAutomatedMail = (message, subject, text) => /^auto-/i.test(header(message, 'Auto-Submitted'))
  || /^(bulk|auto_reply|list)$/i.test(header(message, 'Precedence'))
  || Boolean(header(message, 'List-Id'))
  || isCalendarBookingNotice(subject, text);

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
function withoutHistory(text, includeLeadingQuote = true) {
  let own = stripHtml(String(text ?? '')).replace(/\r/g, '').split('\n').filter((line) => !/^\s*>/.test(line)).join('\n');
  const quoted = own.search(/\n[ \t]*(On [^\n]{6,200}\n?[^\n]{0,80}wrote:|-{2,} ?Original Message|From: [^\n]+@[^\n]+\n(Sent|Date):)/);
  if (quoted > 0 || (quoted === 0 && !includeLeadingQuote)) own = own.slice(0, quoted);
  own = own.replace(/[ \t]+\n/g, '\n').replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  return own;
}

export function ownText(text) {
  const own = withoutHistory(text);
  // Never empty: a message that is only a quote is shown by its start.
  return own || clip(stripHtml(String(text ?? '')).replace(/\s+/g, ' ').trim(), 300);
}

// Mail as the conversation builder reads it: { from, to, cc, subject, at, text, automated } with raw header values.
const mailOf = (message) => {
  const subject = header(message, 'Subject');
  const text = plainText(message.payload) || message.snippet || '';
  return {
    from: header(message, 'From'), to: header(message, 'To'), cc: header(message, 'Cc'), subject,
    at: Number(message.internalDate) ? new Date(Number(message.internalDate)).toISOString() : null,
    text,
    automated: isAutomatedMail(message, subject, text),
  };
};

// Unlike scoring, never fall back to quoted words when there is no new text.
export function feedText(text) {
  const body = String(text ?? '').split(/<blockquote\b|<div\b[^>]*class=["'][^"']*gmail_quote\b|^-{2,}\s*Forwarded message/im, 1)[0];
  return withoutHistory(`\n${body}`, false).slice(0, 4000).toWellFormed();
}

export function gmailObservations(thread, owner) {
  return (thread.messages ?? []).map((message) => {
    const mail = mailOf(message);
    const from = addressOf(mail.from);
    const draft = message.labelIds?.includes('DRAFT');
    const sent = message.labelIds?.includes('SENT');
    const outbound = draft || sent || from === owner;
    return messageObservation({
      provider_message_id: message.id, thread_id: thread.id,
      internet_message_id: header(message, 'Message-ID'), source_time: mail.at,
      direction: outbound ? 'outbound' : 'inbound',
      send_state: draft ? 'draft' : sent ? 'sent' : outbound ? null : 'received',
      source_ref: `https://mail.google.com/mail/?authuser=${encodeURIComponent(owner)}#all/${encodeURIComponent(feedString(thread.id))}`,
      content: { from, to: mailboxesOf([mail.to, mail.cc]).map((m) => m.address), subject: mail.subject, text: feedText(mail.text) },
    });
  });
}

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
    const to = [...new Set([...mailboxesOf(mail.to), ...mailboxesOf(mail.cc)].map(({ name, address }) => meet(address, name)))];
    if (!sender) continue;
    const automated = mail.automated || isAutomatedAddress(sender);
    messages.push({ sender, to, ...(mail.at ? { at: mail.at } : {}), text: ownText(mail.text), ...(automated ? { automated: true } : {}) });
  }
  const title = mails[0]?.subject;
  return { channel: 'email', ref, ...(title ? { title } : {}), participants: [...participants.values()], messages };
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
  if (!row || row.conversation || row.participants || !Array.isArray(row.messages)) return row;
  const { messages, ...rest } = row;
  const ref = String(row.ref ?? '').replace(/:outreach$/, '');
  const mails = messages.map((m) => ({ from: m?.from, to: m?.to, cc: m?.cc, subject: m?.subject, at: m?.date ?? null, text: m?.text ?? '', automated: false }));
  return { ...rest, conversation: buildConversation(ref, mails, String(owner ?? '').toLowerCase()) };
}

// A thread the outreach pipeline reads: the owner wrote in it and a real outside person is on it. Whether that is
// outreach or a reply is the pipeline's call (engine/outreach-pipeline.js), made from the conversation.
export function exchangeOf(thread, owner) {
  const conversation = conversationOf(thread, owner);
  const wrote = conversation.messages.some((m) => m.sender === owner && !m.automated);
  const outside = conversation.participants.some((p) => p.role === 'party' && !p.automated);
  if (!wrote || !outside) return null;
  return { ...conversation, owner, at: conversation.messages.at(-1)?.at ?? null };
}

// The signed document a notice is about, so that copies of one notice in several mailboxes, and later notices about
// the same document, count once: the envelope or document id the platform prints, else the email's Message-ID (one
// sent email keeps it in every recipient's mailbox), else the Gmail message itself.
const STATED_DOCUMENT = /\b(?:envelope|document|agreement|signature request)\s*(?:id|#|number)\s*[:#]?\s*([a-z0-9][a-z0-9-]{7,})/i;
export function documentOf(message, body = '') {
  const stated = STATED_DOCUMENT.exec(`${message.snippet ?? ''}\n${body}`)?.[1];
  if (stated) return `document:${stated.toLowerCase()}`;
  const sent = header(message, 'Message-ID').trim().replace(/^<|>$/g, '').toLowerCase();
  return sent ? `message:${sent}` : `gmail:${message.id}`;
}

// A signing platform's "it's signed" notice: a stage the channel itself states, not a conversation.
export function signedNotice(message) {
  const subject = header(message, 'Subject');
  const body = plainText(message.payload) || message.snippet || '';
  return {
    ref: `gmail:${message.id}`,
    document: documentOf(message, body),
    at: new Date(Number(message.internalDate)).toISOString(),
    sender: addressOf(header(message, 'From')),
    subject,
    snippet: message.snippet ?? '',
    body,
  };
}
export const isSignedNoticeMessage = (message) => {
  const sender = addressOf(header(message, 'From'));
  return SIGN_SENDERS.some((domain) => sender.endsWith(`@${domain}`) || sender.endsWith(`.${domain}`)) && isSignedNotice(header(message, 'Subject'));
};

// What the mailbox cache keeps of a thread: its conversation, when it is an exchange, and any signed-document notices.
export function extractThreadEvidence(thread, owner) {
  const conversation = exchangeOf(thread, owner);
  const signed = (thread.messages ?? []).filter(isSignedNoticeMessage).map(signedNotice);
  return { conversations: conversation ? [conversation] : [], signed };
}
