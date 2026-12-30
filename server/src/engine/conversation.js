// A conversation: an exchange between a player and outside parties on one channel, the only outreach evidence the
// engine and the models read. Each channel's adapter builds it from its own wire format (Gmail threads:
// connectors/google/gmail.js), so nothing here knows about headers, encodings or quoting.
//
//   {
//     channel        'email' | 'linkedin'
//     ref            the channel's own reference for it (a Gmail thread id, a LinkedIn chat id)
//     title?         what it is about, when the channel says (an email subject)
//     participants   [{ role: 'player' | 'party', identity, name?, automated? }]
//                      identity   one email address or one LinkedIn profile; for someone writing through a relay, an
//                                 address of their own there (connectors/google/relays.js)
//                      automated  a machine, not a person (a booking tool, a no-reply address): never a party
//     messages       [{ sender: a participant's identity, to?, at: ISO time, text: the sender's own words, automated? }]
//                      to         the identities it was addressed to, on a channel that says so (email: To and Cc);
//                                 without it, a message is to everyone on the conversation
//                      automated  the channel marks this message as machine-sent (an auto-reply, a newsletter)
//   }
//
// Offered to the outreach pipeline (engine/outreach-pipeline.js), a conversation also says whose it is: player (the
// player id) and owner (that player's own identity on the channel).

// Stored evidence may predate a teammate linking their account. Match exact identities:
// owning one @gmail.com mailbox never makes the entire domain internal.
export function withTeammates(item, team) {
  const teammate = (p) => p.role === 'party' && team.has(p.identity);
  if (!item?.participants?.some(teammate)) return item;
  return { ...item, participants: item.participants.map((p) => teammate(p) ? { ...p, role: 'player' } : p) };
}

// A conversation can credit several people for one stage. The first of them is filed under the conversation's own refs,
// '<ref>:outreach' and '<ref>' for the reply; everyone else under '<ref>:<stage>:<party>'. conversationRef gives back
// the conversation's ref from any of them, and conversationRefSql(column) is the same in SQL.
export const stageRef = (ref, stage) => (stage === 'reply' ? ref : `${ref}:${stage}`);
export const personRef = (ref, stage, party) => `${ref}:${stage}:${party}`;
export const conversationRef = (ref) => String(ref ?? '').replace(/:(outreach|reply)(:.*)?$/s, '');
export const conversationRefSql = (column) => `regexp_replace(${column}, ':(outreach|reply)(:.*)?$', '')`;

const clip = (text, max) => { const s = String(text ?? ''); return s.length <= max ? s : `${s.slice(0, max)} [${s.length - max} more characters not shown]`; };
const MAX_PARTICIPANTS = 30, MAX_RECIPIENTS = 10;

// A long conversation keeps its start (who opened it, about what) and its end (where it stands).
export function conversationView(conversation, { head = 3, tail = 12, perMessage = 3_000 } = {}) {
  const participants = conversation.participants ?? [];
  const names = new Map(participants.map((p) => [p.identity, p.name ? `${p.name} <${p.identity}>` : p.identity]));
  const who = (identity) => clip(names.get(identity) ?? identity, 200);
  const numbered = (conversation.messages ?? []).map((m, index) => ({ n: index + 1, from: who(m.sender), ...(m.to?.length ? { to: m.to.slice(0, MAX_RECIPIENTS).map(who) } : {}), ...(m.at ? { at: m.at } : {}), text: clip(m.text, perMessage), ...(m.automated ? { automated: true } : {}) }));
  const omitted = Math.max(0, numbered.length - head - tail);
  return {
    channel: conversation.channel,
    participants: participants.slice(0, MAX_PARTICIPANTS).map((p) => ({ who: who(p.identity), role: p.role, ...(p.automated ? { automated: true } : {}) })),
    ...(participants.length > MAX_PARTICIPANTS ? { participantsOmitted: participants.length - MAX_PARTICIPANTS } : {}),
    messageCount: numbered.length,
    ...(omitted ? { messagesOmitted: `${omitted} messages in the middle are not shown` } : {}),
    messages: omitted ? [...numbered.slice(0, head), ...numbered.slice(-tail)] : numbered,
  };
}

// An event as the models read it: its conversation (or, for a claim, every conversation found for it) in view form.
export function evidenceView(event) {
  if (event?.conversation) return { ...event, conversation: conversationView(event.conversation) };
  if (Array.isArray(event?.conversations)) return { ...event, conversations: event.conversations.map((c) => conversationView(c)) };
  return event;
}
