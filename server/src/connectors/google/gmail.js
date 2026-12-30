// Gmail's wire format, read in one place: headers, address lists, MIME bodies, quoted history and automated mail.
// A thread becomes a conversation (engine/conversation.js) for the engine and the models, which never see Gmail's shape.
import { isOwnAddress } from '../../engine/counterparty-intake.js';
import { behindRelays } from './relays.js';

// Addresses nobody writes from, wherever the word is in them (hello+noreply@, messages-noreply@).
const MACHINE_SENDER = /^(mailer-daemon|postmaster|notifications?|bounces?|auto-?reply|auto-?confirm|calendar-notification|gemini-notes)\b|note-?taker\b|(^|[-_.+])(no|do[-_.]?not)[-_.]?reply(?![a-z])/i;
// Desks a company shares: a machine or a person can be writing.
const SHARED_DESK = /^(alerts?|support|billing|invoices?|receipts?)\b/i;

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

export const isGoogleCalendarAddress = (addr) => addr.endsWith('@calendar.google.com') || addr.endsWith('.calendar.google.com');

// A machine, not a person: booking and calendar tools, signing platforms, bank alerts and no-reply addresses. In mail a
// shared desk (support@, billing@) is not one: the address alone doesn't hide the person who answers there.
export const isMachineAddress = (addr) => MACHINE_SENDER.test(addr.split('@')[0])
  || isGoogleCalendarAddress(addr)
  || addr.endsWith('.luma-mail.com') || addr === 'luma-mail.com'
  || isSignPlatform(addr)
  || isBankAlertSender(addr);
// On a calendar invite a shared desk is not a person who came to the meeting.
export const isAutomatedAddress = (addr) => isMachineAddress(addr) || SHARED_DESK.test(addr.split('@')[0]);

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

// Bulk mail, auto-replies and Google Calendar appointment-scheduling notices (which Google sends From the calendar
// owner's own address without Auto-Submitted/Precedence headers).
export const isCalendarBookingNotice = (subject, text) => /^Appointment (booked|canceled|cancelled|updated):/i.test(String(subject ?? '').trim())
  && /(Powered by Google Calendar appointment scheduling|Join with Google Meet|meet\.google\.com\/|Test your setup any time before your appointment|Booked by\b)/i.test(String(text ?? ''));
// Mail through a list or group. People write there too, and at a shared desk, so mail from either is only a machine's when
// it is a newsletter: those carry the one-click unsubscribe that Gmail asks of bulk senders.
const isListMail = (message) => Boolean(header(message, 'List-Id')) || /^list$/i.test(header(message, 'Precedence'));
const isAutomatedMail = (message, subject, text) => /^auto-/i.test(header(message, 'Auto-Submitted'))
  || /^(bulk|junk|auto_reply)$/i.test(header(message, 'Precedence'))
  || (Boolean(header(message, 'List-Unsubscribe-Post')) && (isListMail(message) || SHARED_DESK.test(addressOf(header(message, 'From')))))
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
export function ownText(text) {
  let own = stripHtml(String(text ?? '')).replace(/\r/g, '').split('\n').filter((line) => !/^\s*>/.test(line)).join('\n');
  const quoted = own.search(/\n[ \t]*(On [^\n]{6,200}\n?[^\n]{0,80}wrote:|-{2,} ?Original Message|From: [^\n]+@[^\n]+\n(Sent|Date):)/);
  if (quoted > 0) own = own.slice(0, quoted);
  own = own.replace(/[ \t]+\n/g, '\n').replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  // Never empty: a message that is only a quote is shown by its start.
  return own || clip(stripHtml(String(text ?? '')).replace(/\s+/g, ' ').trim(), 300);
}

// Gmail returns a thread with its drafts, and every edit of a draft is another message. Only mail that went out, or came
// in, is anyone's words. Mail in the owner's name that Gmail labels but not as sent has not gone out from here either.
const isUnsent = ({ labelIds: labels = [], ...message }, owner) => labels.includes('DRAFT')
  || (labels.length > 0 && !labels.includes('SENT') && addressOf(header(message, 'From')) === owner);
const mailIn = (thread, owner) => (thread.messages ?? []).filter((message) => !isUnsent(message, owner));

// Mail as the conversation builder reads it: { from, to, cc, subject, at, text, automated, sent, list } with raw header
// values. sent: it left from this mailbox, whatever address it is from. list: it came through a list or group. A group
// that rewrites From to its own address ("Ana Lee via Founders <founders@...>") names who wrote in X-Original-From.
const mailOf = (message) => {
  const subject = header(message, 'Subject');
  const text = plainText(message.payload) || message.snippet || '';
  return {
    from: (isListMail(message) && header(message, 'X-Original-From')) || header(message, 'From'), to: header(message, 'To'), cc: header(message, 'Cc'), subject,
    at: Number(message.internalDate) ? new Date(Number(message.internalDate)).toISOString() : null,
    text,
    automated: isAutomatedMail(message, subject, text),
    sent: (message.labelIds ?? []).includes('SENT'), list: isListMail(message),
  };
};

function buildConversation(ref, mails, owner, siblings = []) {
  const participants = new Map();
  // An address outside our domains that the owner sends from is still the owner.
  const aliases = new Set(mails.filter((mail) => mail.sent).map((mail) => mailboxesOf(mail.from)[0]?.address).filter((address) => address && !isOwnAddress(address)));
  const meet = (raw, name) => {
    const address = aliases.has(raw) ? owner : raw;
    if (!participants.has(address)) {
      const us = address === owner || isOwnAddress(address);
      participants.set(address, { role: us ? 'player' : 'party', identity: address, ...(name ? { name } : {}), ...(isMachineAddress(address) ? { automated: true } : {}) });
    } else if (name && !participants.get(address).name) participants.get(address).name = name;
    return address;
  };
  const messages = [];
  for (const mail of mails) {
    const [from] = mailboxesOf(mail.from);
    const recipients = [...mailboxesOf(mail.to), ...mailboxesOf(mail.cc)];
    // What left from this mailbox is the owner's, also under another of our addresses. Except what one of those sends only
    // to itself: that is a website form handing in an enquiry (contact@ to contact@), not the owner writing to anyone.
    const form = from && isOwnAddress(from.address) && recipients.length > 0 && recipients.every(({ address }) => address === from.address);
    // The player's other verified mailbox may have copied this one and directed replies here.
    // Normalize its author like a sent alias, but keep the receiving mailbox for history and holds.
    const authored = from && !form && (mail.sent || siblings.includes(from.address));
    const sender = from ? meet(authored ? owner : from.address, from.name) : null;
    const to = [...new Set(recipients.map(({ name, address }) => meet(address, name)))];
    if (!sender) continue;
    // List mail in the owner's name that they didn't send themselves is a newsletter.
    const automated = mail.automated || isMachineAddress(sender) || (mail.list && !mail.sent && sender === owner);
    messages.push({ sender, to, ...(mail.at ? { at: mail.at } : {}), text: ownText(mail.text), ...(automated ? { automated: true } : {}) });
  }
  const title = mails[0]?.subject;
  return behindRelays({ channel: 'email', ref, ...(title ? { title } : {}), participants: [...participants.values()], messages });
}

const byTime = (thread, owner) => mailIn(thread, owner).sort((a, b) => Number(a.internalDate) - Number(b.internalDate));

// The conversation of a Gmail thread, read from the mailbox of `owner` (a player): the owner and teammates are
// players, everyone else is a party; messages in time order, each with only its sender's own words. Drafts are left out.
export function conversationOf(thread, owner, { limit = Infinity, siblings } = {}) {
  const address = String(owner ?? '').toLowerCase();
  return buildConversation(thread.id, byTime(thread, address).slice(0, limit).map(mailOf), address, siblings);
}

// Evidence rows stored before conversations carried Gmail-shaped messages ({ from, to, cc, date, subject, text }).
// They are rebuilt on read, so the engine only ever sees conversations, and those stored before relays were known get the
// people behind them.
export function withConversation(row, owner) {
  if (row?.participants) return behindRelays(row);
  if (!row || row.conversation || !Array.isArray(row.messages)) return row;
  const { messages, ...rest } = row;
  const ref = String(row.ref ?? '').replace(/:outreach$/, '');
  const mails = messages.map((m) => ({ from: m?.from, to: m?.to, cc: m?.cc, subject: m?.subject, at: m?.date ?? null, text: m?.text ?? '', automated: false }));
  return { ...rest, conversation: buildConversation(ref, mails, String(owner ?? '').toLowerCase()) };
}

// A thread the outreach pipeline reads: the owner wrote in it and a real outside person is on it. Whether that is
// outreach or a reply is the pipeline's call (engine/outreach-pipeline.js), made from the conversation.
export function exchangeOf(thread, owner, siblings) {
  const conversation = conversationOf(thread, owner, { siblings });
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
export function extractThreadEvidence(thread, owner, player, siblings) {
  const conversation = exchangeOf(thread, owner, siblings);
  // The grant can be removed without erasing evidence of who read this thread.
  if (conversation && player) conversation.player = player;
  const signed = mailIn(thread, owner).filter(isSignedNoticeMessage).map(signedNotice);
  return { conversations: conversation ? [conversation] : [], signed };
}
