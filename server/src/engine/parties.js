// Who is on the other side of an outreach event.
//
// An event's prospect key is the first outside party it found. That is a stable key for scoring, but it is often not
// who the conversation is with: an introducer, an accelerator relaying a connection, a booking tool. So the gate and
// the scorer get every outside party on the conversation, with what each did, and context is looked up for each of
// them (relevance.js): the models decide who the real counterparty is, with the facts for all of them in front of them.
import { prospectOf, isOwnAddress } from './counterparty-intake.js';

export const MAX_PARTIES = 6;
const clip = (text, max) => { const s = String(text ?? ''); return s.length <= max ? s : `${s.slice(0, max)} [${s.length - max} more characters not shown]`; };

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
      if (p.role === 'party' && !p.automated && p.identity) byIdentity.set(p.identity, add(partyKey(conversation.channel, p.identity), p.identity, p.name));
    }
    (conversation.messages ?? []).forEach((message, index) => {
      const party = byIdentity.get(message.sender);
      if (party) { party.wrote += 1; if (index === 0) party.started = true; }
    });
  } else if (Array.isArray(event.attendees)) {
    // A calendar event: the adapter marks attendees that are machines (booking tools, group calendars) as automated.
    const organizer = String(event.organizer?.email ?? '').toLowerCase();
    for (const attendee of event.attendees) {
      if (!attendee?.email || attendee.self || attendee.resource || attendee.automated) continue;
      const address = String(attendee.email).toLowerCase();
      if (!address.includes('@') || isOwnAddress(address)) continue;
      const party = add(prospectOf(address), address, attendee.displayName ?? '');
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
  return [...parties.values()].sort((a, b) => b.wrote - a.wrote).slice(0, MAX_PARTIES).map((party) => ({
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
