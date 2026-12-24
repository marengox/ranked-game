// Relays: services that carry people's messages from one shared address. On a relay the From address is the service and
// the person is only named in the body, so each person gets an identity of their own: "bookface+ana-lee@ycombinator.com",
// the shared address with the person's name as its tag. It reads as an address of the relay, so everything that groups
// mail by domain keeps working, and it is the same person in every chat, thread and mailbox. In a chat that shows only
// the writer's company, the company and the chat stand for the person: "bookface+contoso-123@ycombinator.com".
//
// It works on a conversation (engine/conversation.js), not on Gmail's format, so mail stored before relays were known is
// read the same way. A new relay is one entry in RELAYS:
//   address   the shared address everything comes from
//   reply     the per-chat address an answer goes to; group 1 is the chat
//   author    a line that names who wrote what follows; groups: who, chat
//   person    the person in that "who"; without a match it is a company
//   company   the company in that "who"
//   named     who the notification says it is from, for a mail without an author line
//   room      the name of the chat, when it has one
//   footer    the first line after the messages that is the relay's own
const RELAYS = [{
  address: 'bookface@ycombinator.com',
  reply: /^bf-m-(\d+)-[^@]*@inbound\.ycombinator\.com$/,
  // Ana Lee · Contoso (W26)·9:29 AM ( https://.../messages/123?...#message-456 )Hi Ada, ...
  // Contoso logoContoso (W26)·9:29 AM ( https://.../messages/123?...#message-456 )Hi Ada, ...
  author: /^([^\n]{2,200}?)\s*·\s*[^\n·(]{0,24}\d{1,2}:\d{2}\s*(?:[AP]M)?\s*\(\s*https?:\/\/\S+\/messages\/(\d+)\S*\s*\)/gm,
  person: /^([^·]+?)\s*·/,
  company: /^(?:(.+?) logo(?=\1))?(.+?)(?:\s*\([^()]*\))?$/,
  named: /^New messages? (?:with|from) ([^\n]{2,120})$/m,
  room: /^New messages? in ([^\n]{2,120})$/m,
  footer: /^[^\n]*(?:\bmessages_notification\b|View messages \()/m,
}];

const relayOf = (address) => RELAYS.find((r) => r.address === address);
const relayAnswering = (address) => RELAYS.find((r) => r.reply.test(address));
const personAt = (relay, tag) => relay.address.replace('@', `+${tag}@`);
const tagOf = (name) => name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60);

// The people in one relayed mail and what each wrote: [{ tag, name, chat, text }]. Empty when it names nobody.
function writersIn(relay, text) {
  const lines = [...text.matchAll(relay.author)];
  if (!lines.length) {
    const name = relay.named.exec(text)?.[1].trim();
    return name && tagOf(name) ? [{ tag: tagOf(name), name, chat: null, text }] : [];
  }
  const room = relay.room.exec(text)?.[1].trim();
  return lines.map((line, i) => {
    const [, who, chat] = line;
    const person = relay.person.exec(who)?.[1], company = relay.company.exec(who)?.[2] ?? who;
    const own = text.slice(line.index + line[0].length, lines[i + 1]?.index);
    const end = own.search(relay.footer);
    return { tag: (person && tagOf(person)) || tagOf(`${company} ${chat}`), name: person ?? (room ? `${company}, in ${room}` : company), chat, text: (end >= 0 ? own.slice(0, end) : own).trim() };
  });
}

// The conversation with each person behind a relay as their own party: a relayed mail becomes one message per person in
// it, and an answer to a chat's reply address goes to the people who wrote in that chat. A reply address nobody is known
// behind is named after the chat. Anything else, and a conversation already read this way, is returned as it is.
export function behindRelays(conversation) {
  const { participants = [], messages = [] } = conversation;
  if (!participants.some(({ identity }) => relayOf(identity) || relayAnswering(identity))) return conversation;
  const people = new Map(), writers = new Map(); // identity -> participant; chat -> identities, in the order they wrote
  const read = messages.flatMap((message) => {
    const relay = relayOf(message.sender);
    const found = relay && !message.automated ? writersIn(relay, String(message.text ?? '')) : [];
    // The chat is in the mail's links; without one, it is the only chat answered in this conversation.
    const answered = [...new Set(messages.flatMap((m) => m.to ?? []).map((to) => relay?.reply.exec(to)?.[1]).filter(Boolean))];
    if (!found.length) return [message];
    return found.map(({ tag, name, chat, text }) => {
      const sender = personAt(relay, tag);
      if (!people.has(sender)) people.set(sender, { role: 'party', identity: sender, name });
      const key = chat ?? (answered.length === 1 ? answered[0] : null);
      if (key) writers.set(key, [...new Set([...(writers.get(key) ?? []), sender])]);
      return { ...message, sender, text };
    });
  });
  const seen = new Set();
  const addressed = (to) => {
    const relay = relayAnswering(to);
    if (!relay) return [to];
    const chat = relay.reply.exec(to)[1];
    const inChat = writers.get(chat) ?? [];
    // Whoever had written by then; an answer read without what it answers goes to whoever writes later.
    const known = inChat.filter((identity) => seen.has(identity));
    if (inChat.length) return known.length ? known : inChat;
    const identity = personAt(relay, chat);
    if (!people.has(identity)) people.set(identity, { role: 'party', identity });
    return [identity];
  };
  const out = read.map((message) => {
    seen.add(message.sender);
    return message.to ? { ...message, to: [...new Set(message.to.flatMap(addressed))] } : message;
  });
  const on = new Set(out.flatMap((m) => [m.sender, ...(m.to ?? [])]));
  const rest = participants.filter(({ identity }) => !relayAnswering(identity) && (!relayOf(identity) || on.has(identity)));
  return { ...conversation, participants: [...rest, ...[...people.values()].filter(({ identity }) => on.has(identity))], messages: out };
}

// The shared address a relay's person writes through, or null for anyone else.
export function sharedAddressOf(identity) {
  const relay = RELAYS.find(({ address }) => { const [local, domain] = address.split('@'); return String(identity).startsWith(`${local}+`) && String(identity).endsWith(`@${domain}`); });
  return relay?.address ?? null;
}

// Whom a stage credited under a relay's shared address belongs to: the first person to write through that address in the
// conversation it was credited for. Null when nobody did.
export function firstBehind(conversation, shared) {
  return behindRelays(conversation ?? {}).messages?.find((m) => sharedAddressOf(m.sender) === shared)?.sender ?? null;
}
