// Who is on the other side of an outreach event, and the thread as the models read it.
//
// A thread's prospect key (outreach.js) is the first outside sender. That is a stable key for scoring, but it is often
// not who the conversation is with: an introducer, an accelerator relaying a connection, a booking tool. So the gate and
// the scorer get every outside party on the thread, with what each did, and context is looked up for each of them
// (relevance.js): the models decide who the real counterparty is, with the facts for all of them in front of them.
import { prospectOf, isExternalAddress } from './counterparty-intake.js';

export const MAX_PARTIES = 6;
const clip = (text, max) => { const s = String(text ?? ''); return s.length <= max ? s : `${s.slice(0, max)} [${s.length - max} more characters not shown]`; };

// "Ana Lee <ana@x.com>, \"Lee, Bo\" <bo@y.com>, c@z.com" -> [{ name, address }]
export function mailboxesOf(header) {
  const found = [];
  const text = Array.isArray(header) ? header.join(', ') : String(header ?? '');
  for (const m of text.matchAll(/(?:"([^"]*)"|([^<>,"]*))\s*<([^<>\s]+@[^<>\s]+)>|([^\s,<>"]+@[^\s,<>"]+)/g)) {
    found.push({ name: String(m[1] ?? m[2] ?? '').replace(/^'+|'+$/g, '').trim(), address: String(m[3] ?? m[4]).toLowerCase() });
  }
  return found;
}

// Every outside party of an outreach event: [{ party, people, role }], the ones who wrote first.
//   party   the prospect key of that party: a company's email domain, a free-mail address, or a signer's name
//   people  who they are on the thread ("Name <address>")
//   role    what they did: started the thread, wrote, were only addressed; or how they answered a calendar invite
// Code, posts and customer folders have no parties.
export function partiesOf(event) {
  if (event?.kind !== 'outreach' || event.source === 'drive') return [];
  const parties = new Map();
  const add = (address, name) => {
    if (!isExternalAddress(address)) return null;
    const key = prospectOf(address);
    const party = parties.get(key) ?? { party: key, people: new Map(), wrote: 0, started: false, status: null };
    if (!party.people.get(address)) party.people.set(address, name || '');
    parties.set(key, party);
    return party;
  };
  const messages = Array.isArray(event.messages) ? event.messages : null;
  if (messages) {
    messages.forEach((message, index) => {
      for (const { name, address } of mailboxesOf(message.from)) { const party = add(address, name); if (party) { party.wrote += 1; if (index === 0) party.started = true; } }
      for (const { name, address } of [...mailboxesOf(message.to), ...mailboxesOf(message.cc)]) add(address, name);
    });
  } else if (Array.isArray(event.attendees)) {
    const organizer = String(event.organizer?.email ?? '').toLowerCase();
    for (const attendee of event.attendees) {
      if (!attendee?.email || attendee.self || attendee.resource) continue;
      const address = String(attendee.email).toLowerCase(), party = add(address, attendee.displayName ?? '');
      if (party) { party.status ??= attendee.responseStatus ?? null; if (address === organizer) party.started = true; }
    }
  }
  if (!parties.size) {
    const key = String(event.prospect ?? '').split('#')[0].trim();
    return key ? [{ party: key, ...(event.counterparty ? { name: clip(event.counterparty, 120) } : {}), people: [], role: event.source === 'signed' ? 'named in the signed notice' : 'the recorded counterparty' }] : [];
  }
  const role = (party) => (messages
    ? `${party.started ? 'started the thread, ' : ''}${party.wrote ? `wrote ${party.wrote} of ${messages.length} messages` : 'only addressed, never wrote'}`
    : `${party.started ? 'organizer, ' : 'invited, '}${party.status ?? 'no response'}`);
  return [...parties.values()].sort((a, b) => b.wrote - a.wrote).slice(0, MAX_PARTIES).map((party) => ({
    party: party.party,
    people: [...party.people].slice(0, 3).map(([address, name]) => clip(name ? `${name} <${address}>` : address, 120)),
    role: role(party),
  }));
}

// Mail bodies arrive as plain text or raw HTML, each carrying the whole quoted history. The models read each message's
// own words: no markup, no quoted replies.
const stripHtml = (text) => (/<\/?(html|body|div|p|br|table|span|td|a)\b/i.test(text)
  ? text.replace(/<(style|script|head)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<(br|\/p|\/div|\/tr|\/li|\/h\d)\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&rsquo;|&lsquo;/g, "'")
  : text);
export function ownText(text) {
  let own = stripHtml(String(text ?? '')).replace(/\r/g, '').split('\n').filter((line) => !/^\s*>/.test(line)).join('\n');
  const quoted = own.search(/\n[ \t]*(On [^\n]{6,200}\n?[^\n]{0,80}wrote:|-{2,} ?Original Message|From: [^\n]+@[^\n]+\n(Sent|Date):)/);
  if (quoted > 0) own = own.slice(0, quoted);
  own = own.replace(/[ \t]+\n/g, '\n').replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  return own || clip(stripHtml(String(text ?? '')).replace(/\s+/g, ' ').trim(), 300);
}
// A long thread keeps its start (who opened it, about what) and its end (where it stands).
export function threadView(messages, { head = 3, tail = 12, perMessage = 3_000 } = {}) {
  const numbered = messages.map((m, index) => ({ n: index + 1, from: clip(m.from, 200), to: clip(m.to, 400), ...(m.cc ? { cc: clip(m.cc, 400) } : {}), ...(m.date ? { date: m.date } : {}), subject: clip(m.subject, 300), text: clip(ownText(m.text), perMessage) }));
  return numbered.length <= head + tail ? { messages: numbered, omitted: 0 } : { messages: [...numbered.slice(0, head), ...numbered.slice(-tail)], omitted: numbered.length - head - tail };
}
export function outreachView(event) {
  if (!Array.isArray(event?.messages)) return event;
  const { messages, ...rest } = event, view = threadView(messages);
  return { ...rest, messageCount: messages.length, ...(view.omitted ? { messagesOmitted: `${view.omitted} messages in the middle are not shown` } : {}), messages: view.messages };
}

// What the funnel already counted for a party, for the models: how many of each stage and the weightiest few.
const STAGE_ORDER = ['deal', 'qualified', 'meeting', 'reply', 'outreach'];
export function scoredSummary(rows) {
  if (!rows?.length) return null;
  const counts = {};
  for (const row of rows) counts[row.stage] = (counts[row.stage] ?? 0) + 1;
  const recent = [...rows].sort((a, b) => STAGE_ORDER.indexOf(a.stage) - STAGE_ORDER.indexOf(b.stage) || new Date(b.at) - new Date(a.at)).slice(0, 4)
    .map((row) => ({ stage: row.stage, on: new Date(row.at).toISOString().slice(0, 10), ...(row.title ? { title: clip(row.title, 100) } : {}), ...(row.player ? { by: row.player } : {}) }));
  return { counts, recent };
}
