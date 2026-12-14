// Unipile's LinkedIn chat format, read in one place: a chat, its attendees and its messages become a conversation
// (engine/conversation.js) with channel 'linkedin', so the engine and the models never see Unipile's shape.
//
// Identities are LinkedIn provider ids (the member id Unipile gives as attendee provider_id and message sender_id, like
// ACoAAAcDMMQB...), lowercased as the pipeline compares identities. They are one LinkedIn profile each and never match
// an email address, so a person reached on both channels is two parties.

import { feedString, messageObservation } from '../google/customer-feed.js';
import { feedText } from '../google/gmail.js';

const MAX_TEXT = 3_000;
const clip = (text) => { const s = String(text ?? '').trim(); return s.length <= MAX_TEXT ? s : `${s.slice(0, MAX_TEXT)} [${s.length - MAX_TEXT} more characters not shown]`; };
const iso = (at) => { const ms = Date.parse(at ?? ''); return Number.isFinite(ms) ? new Date(ms).toISOString() : null; };
const yes = (v) => v === true || v === 1;
export const identityOf = (providerId) => (providerId ? String(providerId).trim().toLowerCase() : null);

// LinkedIn's own notices in a chat, not something a person wrote: a declined InMail always, and an accepted one only
// when it has no text. Unipile stamps every message of an accepted InMail thread INMAIL_ACCEPT, people's own words
// included, so going by the type alone dropped whole InMail conversations.
const isSystemMessage = (m) => m.message_type === 'INMAIL_DECLINE' || (m.message_type === 'INMAIL_ACCEPT' && !String(m.text ?? '').trim());
// Ads in the LinkedIn inbox: never a person.
const AUTOMATED_CHATS = new Set(['sponsored']);

export function chatObservations(chat, attendees, messages, owner) {
  if (AUTOMATED_CHATS.has(chat.content_type)) return [];
  const me = identityOf(owner);
  const members = new Set([me, ...(attendees ?? []).map((a) => identityOf(a.provider_id))]);
  const nativeId = feedString(chat.provider_id);
  const ref = nativeId ? `https://www.linkedin.com/messaging/thread/${encodeURIComponent(nativeId)}/` : `Unipile chat ${feedString(chat.id)}`;
  const observations = [];
  for (const m of messages) {
    if (yes(m.is_event) || yes(m.hidden) || yes(m.deleted) || isSystemMessage(m)) continue;
    const from = yes(m.is_sender) ? me : identityOf(m.sender_id);
    const outbound = yes(m.is_sender) || Boolean(from && from === me);
    observations.push(messageObservation({
      provider_message_id: m.id, thread_id: chat.id, internet_message_id: null, source_time: iso(m.timestamp),
      direction: outbound ? 'outbound' : from ? 'inbound' : null, send_state: outbound ? 'sent' : from ? 'received' : null,
      source_ref: ref,
      content: { from, to: [...members].filter((id) => id !== from), subject: chat.subject ?? chat.name ?? '', text: feedText(m.text) },
    }));
  }
  return observations;
}

// The conversation of one chat read from the account of `owner` (the player's LinkedIn provider id). The account's
// own messages (is_sender) and attendee (is_self) are the owner; teammates (other players' LinkedIn ids) are players;
// everyone else is a party. Events (reactions, calls), hidden and deleted messages are not anyone's words.
export function conversationOf(chat, attendees, messages, { owner: account, teammates = [] }) {
  const owner = identityOf(account);
  const team = new Set(teammates.map(identityOf).filter(Boolean));
  const machine = AUTOMATED_CHATS.has(chat?.content_type);
  const participants = new Map();
  const meet = (id, name) => {
    const identity = identityOf(id);
    if (!identity) return null;
    if (!participants.has(identity)) {
      const us = identity === owner || team.has(identity);
      participants.set(identity, { role: us ? 'player' : 'party', identity, ...(name ? { name } : {}), ...(machine && !us ? { automated: true } : {}) });
    } else if (name && !participants.get(identity).name) participants.get(identity).name = name;
    return identity;
  };
  meet(owner);
  for (const a of attendees ?? []) meet(yes(a.is_self) ? owner : a.provider_id, String(a.name ?? '').trim() || null);
  const ordered = [...(messages ?? [])].filter((m) => !yes(m.is_event) && !yes(m.hidden) && !yes(m.deleted) && iso(m.timestamp))
    .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
  const out = [];
  for (const m of ordered) {
    const sender = meet(yes(m.is_sender) ? owner : m.sender_id);
    if (!sender) continue;
    const automated = machine || isSystemMessage(m);
    out.push({ sender, at: iso(m.timestamp), text: clip(m.text), ...(automated ? { automated: true } : {}) });
  }
  const title = String(chat?.subject ?? chat?.name ?? '').trim();
  return { channel: 'linkedin', ref: String(chat.id), ...(title ? { title } : {}), participants: [...participants.values()], messages: out };
}

// A chat the outreach pipeline reads: the owner wrote in it and a real outside person is on it (as Gmail's exchangeOf).
// Whether that is outreach or a reply is the pipeline's call.
export function exchangeOf(chat, attendees, messages, options) {
  const owner = identityOf(options.owner);
  const conversation = conversationOf(chat, attendees, messages, options);
  const wrote = conversation.messages.some((m) => m.sender === owner && !m.automated);
  const outside = conversation.participants.some((p) => p.role === 'party' && !p.automated);
  if (!wrote || !outside) return null;
  return { ...conversation, owner, at: conversation.messages.at(-1)?.at ?? null };
}
