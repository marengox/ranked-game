// Who is on the other side of an outreach event.
//
// An event's prospect key is the first outside party it found. That is a stable key for scoring, but it is often not
// who the conversation is with: an introducer, an accelerator relaying a connection, a booking tool. So the gate and
// the scorer get every outside party on the conversation, with what each did, and context is looked up for each of
// them (relevance.js): the models decide who the real counterparty is, with the facts for all of them in front of them.
import { prospectOf, isOwnAddress } from './counterparty-intake.js';

export const MAX_PARTIES = 6;
const clip = (text, max) => { const s = String(text ?? ''); return s.length <= max ? s : `${s.slice(0, max)} [${s.length - max} more characters not shown]`; };

const cleanSpace = (text) => String(text ?? '').replace(/\s+/g, ' ').trim();
const stripTags = (text) => String(text ?? '').replace(/<[^>]+>/g, '\n');
const SKIP_PAREN = /^(virtual|online|phone|zoom|meet|google meet|call|in person|remote|tentative|optional|s\d+|w\d+|f\d+)$/i;

// Google Calendar appointment bookings often omit attendee.displayName and put the guest's name in
// "Booked by\n<Name>\n<email>" or in the trailing parenthetical of the title ("30 min with Zeno (Ajay Kumar)").
function calendarAttendeeName(event, address, outsideCount) {
  const desc = stripTags(event?.description);
  if (desc) {
    const lines = desc.split(/\r?\n/).map(cleanSpace).filter(Boolean);
    const at = lines.findIndex((line) => line.toLowerCase() === address);
    if (at >= 2 && /^booked by:?$/i.test(lines[at - 2])) return lines[at - 1];
    if (at >= 1 && /^booked by\b/i.test(lines[at - 1])) {
      const inline = cleanSpace(lines[at - 1].replace(/^booked by:?\s*/i, ''));
      if (inline) return inline;
    }
  }
  if (outsideCount !== 1) return '';
  const title = cleanSpace(event?.title);
  if (!title) return '';
  const parens = [...title.matchAll(/\(([^()]{2,80})\)/g)].map((m) => cleanSpace(m[1])).filter((s) => !SKIP_PAREN.test(s));
  const last = parens.at(-1);
  if (last && last.split(' ').length >= 2) return last;
  const split = /(?:<>|\bx\b)\s*([^()<>]{3,80})$/i.exec(title);
  if (split) {
    const candidate = cleanSpace(split[1]);
    if (candidate.split(' ').length >= 2) return candidate;
  }
  return '';
}

// The prospect key a party is grouped under: a company's email domain, a free-mail address, or a LinkedIn profile.
const partyKey = (channel, identity) => (channel === 'email' ? prospectOf(identity) : identity);

// Every outside party of an outreach event: [{ party, people, role }], the ones who wrote first.
//   party   the prospect key of that party: a company's email domain, a free-mail address, a profile, or a signer's name
//   people  who they are on the conversation ("Name <identity>")
//   role    what they did: started the conversation, wrote, were only addressed; or how they answered a calendar invite
// Code, posts and customer folders have no parties.
export function partiesOf(event) {
  if (event?.kind !== 'outreach' || event.source === 'drive') return [];
  const parties = new Map();
  const add = (key, identity, name) => {
    const party = parties.get(key) ?? { party: key, people: new Map(), wrote: 0, started: false, status: null };
    if (!party.people.get(identity)) party.people.set(identity, name || '');
    parties.set(key, party);
    return party;
  };
  const conversation = event.conversation ?? null;
  if (conversation) {
    const byIdentity = new Map();
    for (const p of conversation.participants ?? []) {
      if (p.role === 'party' && !p.automated && p.identity && !isOwnAddress(p.identity)) byIdentity.set(p.identity, add(partyKey(conversation.channel, p.identity), p.identity, p.name));
    }
    (conversation.messages ?? []).forEach((message, index) => {
      const party = byIdentity.get(message.sender);
      if (party) { party.wrote += 1; if (index === 0) party.started = true; }
    });
  } else if (Array.isArray(event.attendees)) {
    // A calendar event: the adapter marks attendees that are machines (booking tools, group calendars) as automated.
    const organizer = String(event.organizer?.email ?? '').toLowerCase();
    const outside = event.attendees.filter((attendee) => {
      if (!attendee?.email || attendee.self || attendee.resource || attendee.automated) return false;
      const address = String(attendee.email).toLowerCase();
      return address.includes('@') && !isOwnAddress(address);
    });
    for (const attendee of outside) {
      const address = String(attendee.email).toLowerCase();
      const name = cleanSpace(attendee.displayName) || calendarAttendeeName(event, address, outside.length);
      const party = add(prospectOf(address), address, name);
      party.status ??= attendee.responseStatus ?? null;
      if (address === organizer) party.started = true;
    }
  }
  if (!parties.size) {
    const key = String(event.prospect ?? '').split('#')[0].trim();
    return key ? [{ party: key, ...(event.counterparty ? { name: clip(event.counterparty, 120) } : {}), people: [], role: event.source === 'signed' ? 'named in the signed notice' : 'the recorded counterparty' }] : [];
  }
  const count = conversation?.messages?.length ?? 0;
  const role = (party) => (conversation
    ? `${party.started ? 'started the conversation, ' : ''}${party.wrote ? `wrote ${party.wrote} of ${count} messages` : 'only addressed, never wrote'}`
    : `${party.started ? 'organizer, ' : 'invited, '}${party.status ?? 'no response'}`);
  const listed = [...parties.values()].sort((a, b) => b.wrote - a.wrote).slice(0, MAX_PARTIES);
  // The person the event is about is always listed, also on a thread many others wrote in (someone new on it).
  const own = conversation && event.party ? parties.get(partyKey(conversation.channel, event.party)) : null;
  if (own && !listed.includes(own)) listed[listed.length - 1] = own;
  return listed.map((party) => ({
    party: party.party,
    people: [...party.people].slice(0, 3).map(([identity, name]) => clip(name ? `${name} <${identity}>` : identity, 120)),
    role: role(party),
  }));
}

// What players call an outreach row's party when its prospect key is not readable: a LinkedIn profile's key is a
// provider id, so the row is labelled with the person's name from the conversation. Email, calendar, signed and
// folder rows keep their prospect (a domain or an address) and get no label; nor does a party without a name.
const READABLE_SOURCES = new Set(['email', 'calendar', 'signed', 'drive', 'claim']);
export function partyLabel({ source, party, conversation } = {}) {
  if (!conversation || !party || READABLE_SOURCES.has(source) || conversation.channel === 'email') return null;
  const identity = String(party).toLowerCase();
  const person = (conversation.participants ?? []).find((p) => p.role === 'party' && String(p.identity ?? '').toLowerCase() === identity);
  const name = String(person?.name ?? '').replace(/\s+/g, ' ').trim();
  return name ? name.slice(0, 200) : null;
}

// Clean person names from a party's people list ("Sharmila Bokka <sharmila@gmail.com>" -> "Sharmila Bokka"), for
// cross-channel history lookup (e.g. matching a LinkedIn contact to a Calendar meeting booked with a personal email).
export function partyNames(party) {
  const names = new Set();
  if (party?.name) names.add(cleanSpace(party.name));
  for (const person of party?.people ?? []) {
    const m = /^([^<>]+?)\s*<[^<>]+>$/.exec(String(person ?? ''));
    if (m) {
      const name = cleanSpace(m[1]);
      if (name) names.add(name);
    }
  }
  return [...names];
}

// What the funnel already counted for a party, for the models: how many of each stage and the weightiest few.
const STAGE_ORDER = ['deal', 'qualified', 'meeting', 'reply', 'outreach'];
export function scoredSummary(rows) {
  if (!rows?.length) return null;
  const counts = {};
  for (const row of rows) counts[row.stage] = (counts[row.stage] ?? 0) + 1;
  const recent = [...rows].sort((a, b) => STAGE_ORDER.indexOf(a.stage) - STAGE_ORDER.indexOf(b.stage) || new Date(b.at) - new Date(a.at)).slice(0, 4)
    .map((row) => ({
      stage: row.stage,
      on: new Date(row.at).toISOString().slice(0, 10),
      ...(row.title ? { title: clip(row.title, 100) } : {}),
      ...(row.player ? { by: row.player } : {}),
      ...(row.source ? { source: row.source } : {}),
      ...(row.category ? { category: row.category } : {}),
      ...(row.rationale ? { rationale: clip(row.rationale, 240) } : {}),
    }));
  return { counts, recent };
}
