// The outreach pipeline: every channel's outreach evidence comes in through offer(), and nothing else writes outreach
// points. An item is a conversation (engine/conversation.js) read from one player's account, plus who it was read for:
//
//   { ...conversation, player: player id, owner: that player's own identity on the channel }
//
// An item a full read found (a first read, or a full read again) also carries fullReadAt, the instant that read
// started (engine/ingestion.js); the stages it reached before then are history and count on their own day
// (engine/weeks.js readAsHistory). Whether a candidate came from a full read is decided by its first sighting.
//
// The pipeline works out outreach and reply from the messages, for each person on them. An adapter states a stage only
// when the channel itself says so, and then the item carries what the channel gave as evidence:
//
//   { channel: 'calendar', ref, player, stage: 'meeting', at: when it ended, participants, title, attendees, ...,
//     attendance?: 'verified' (Google Meet saw this player in it) | 'accepted' (no Meet link, and they accepted) }
//   { channel: 'calendar', ref, player, stage: 'meeting', at, title, internal: true, attendance: 'verified' | 'accepted' }
//   { channel: 'email', ref, player, stage: 'deal', document: signed-document id, at, sender, subject, snippet, body }
//   { channel: 'drive', ref, player, stage: 'qualified', counterparty, at, subject, reason }
//
// Each stage counts once under its key and is never reassigned: outreach and reply once per party (one email address or
// one LinkedIn profile, never linked across channels) for each teammate, who earns them in their own exchange, read from
// their own account (Store.recordExchange); meeting once per calendar event
// (so follow-up meetings with the same person count), and every other teammate whose attendance the channel states gets
// its full points too (Store.creditAttendees); qualified once per counterparty across folders and notices; deal
// once per signed document with a counterparty.
//
// offer(items) -> { counted, rejected, waiting }: each candidate is classified by the judge, then settled with its
// ledger award in one transaction. An item is idempotent per (channel, ref): a pending candidate is replaced, a settled
// one is left as it is, except that an outreach or reply the judge turned down is judged again, once, when someone writes
// in the conversation (conversationStages). offer([]) retries whatever is still waiting. The pipeline knows nothing about LP: the ledger is
// the seam, and wake() hints that new awards landed.
import { PLAYERS, outreachOwner } from './rules.js';
import { asJudge } from './judge.js';
import { eventVerdict, modelCall, parallel, withClaim } from './judge-work.js';
import { conversationRef, personRef, stageRef, withTeammates } from './conversation.js';
import { isOwnAddress, prospectOf, resolveCounterparty, findMatchingEmailPlayers, qualificationKey, qualificationResolver } from './counterparty-intake.js';
import { historyStart } from './weeks.js';
import { partyLabel } from './parties.js';
import { sharedAddressOf } from '../connectors/google/relays.js';

const iso = (at) => new Date(at).toISOString();
const earliest = (a, b) => new Date(a.at) - new Date(b.at);
const playerName = (id) => PLAYERS.find((p) => p.id === id)?.name ?? (id ? id.charAt(0).toUpperCase() + id.slice(1) : null);
// A party's prospect key: a company's email domain or a free-mail address; on other channels the identity itself.
const prospectKeyOf = (channel, identity) => (channel === 'email' ? prospectOf(identity) : identity);
// Where an item's candidates are filed: the channel, or 'signed' for a signed-document notice.
const sourceOf = (item) => (item.document ? 'signed' : item.channel);
const core = ({ channel, ref, participants = [], messages = [] }) => ({ channel, ref, participants, messages });
// Queue every way of qualifying the same counterparty together, so the earliest accepted signal wins.
function keyOf(event) {
  if (event.stage === 'qualified') return qualificationKey(event.prospect);
  if (event.stage === 'deal') return `${event.prospect}#${event.document ?? event.ref}`;
  if (event.stage === 'meeting') return `${event.party ?? event.prospect}#${event.ref}`;
  return event.party;
}
const keyed = (event) => ({ ...event, key: keyOf(event) });
// When a person last wrote in a conversation, whoever it was: machines, auto-replies and bulk mail are nobody.
function lastWritten({ participants = [], messages = [] }) {
  const machines = new Set(participants.filter((p) => p.automated).map((p) => p.identity));
  const times = messages.filter((m) => m.at && !m.automated && !machines.has(m.sender)).map((m) => Date.parse(m.at));
  return times.length ? iso(Math.max(...times)) : null;
}

// The first messages of a conversation, with only the people on them. A message without a recipient list (a LinkedIn
// chat message) is addressed to everyone in the conversation.
function opening(conversation, count) {
  const messages = conversation.messages.slice(0, count);
  const everyone = conversation.participants.map((p) => p.identity);
  const seen = new Set(messages.flatMap((m) => [m.sender, ...(m.to ?? everyone)]));
  return { ...conversation, participants: conversation.participants.filter((p) => seen.has(p.identity)), messages };
}

// Another address of someone who wrote, which their mail asks to answer to (a reply-to address, a help desk's ticket), is
// not another person: it carries the same name, or reads like theirs at the same domain.
const words = (text) => new Set(String(text ?? '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((word) => word.length > 1));
function sameWriter(a, b) {
  const name = (p) => String(p.name ?? '').trim().toLowerCase();
  if (name(a) && name(a) === name(b)) return true;
  const [[local, domain], [other, home]] = [a, b].map((p) => p.identity.split('@'));
  return Boolean(domain) && domain === home && [...words(local)].some((word) => words(other).has(word));
}

// The stages a conversation reached, one per person: outreach with each outside person the player's opening message was
// addressed to (when the player opened it, or was the first to write to anyone outside), and a reply with each outside
// person who wrote and had an exchange with the player: they wrote after the player did, or the player answered them.
// Someone who was only copied in and never wrote has no reply. Machines and our own addresses are never credited.
// Colleagues on a conversation: whom a colleague had already written to on it is not the player's outreach, and an answer
// to a colleague is not a reply to a player who never wrote to that person.
// Someone new: when the player writes to an outside person who was on no earlier message, not even copied in, that message
// is an outreach with them (from newcomersSince on, migration 111). A message to everyone on the conversation adds nobody.
// A conversation older than the game's history (messages before `since`, the history start) carries on: the player's
// first message to anyone outside from `since` on is the opening message for whoever has no outreach since, and their
// first answer after it the reply (a follow-up on an old thread counts, still once per party). These are marked
// continued: nothing could score them before, so they count on their own day whenever they are found (offer()). When a
// colleague had already written to that person on it, the outreach is also marked joined: only the first teammate earns it
// (Store.exchangeState).
// Refs: the person a conversation credited when it credited only one a stage (the first one the opening message was
// addressed to, the first one to write) keeps the conversation's own ref; everyone else gets their own (personRef).
export function stagesOf(item, { since = historyStart(), newcomersSince = null } = {}) {
  const conversation = core(item);
  const { channel, ref, participants, messages } = conversation;
  const owner = String(item.owner ?? '').toLowerCase();
  const people = new Map(participants.map((p) => [p.identity, p]));
  const outside = (identity) => people.get(identity)?.role === 'party' && !people.get(identity)?.automated;
  const everyone = participants.map((p) => p.identity);
  const addressed = (m) => [...new Set((m.to ?? everyone).filter(outside))];
  const fromOwner = (m) => m.sender === owner && !m.automated;
  const fromParty = (m) => outside(m.sender) && !m.automated;
  const fromColleague = (m) => m.sender !== owner && people.get(m.sender)?.role === 'player' && !m.automated;
  const [first] = messages;
  if (!first || !owner) return [];
  let found = [], outreachFirst = null, replyFirst = null;
  const opened = (index, rest = {}) => {
    const theirs = new Set(messages.slice(0, index).filter(fromColleague).flatMap(addressed));
    const recipients = addressed(messages[index]).filter((party) => rest.continued || !theirs.has(party));
    outreachFirst = recipients[0];
    for (const party of recipients) found.push({ stage: 'outreach', party, at: messages[index].at, conversation: opening(conversation, index + 3), ...rest, ...(theirs.has(party) ? { joined: true } : {}) });
  };
  // Whether what an outside person wrote (message `index`) can answer the player: the player had written to them, or was
  // the last of ours to write to anyone. Otherwise it answers a colleague.
  const answersPlayer = (index) => {
    const ours = messages.slice(0, index).filter((m) => (fromOwner(m) || fromColleague(m)) && addressed(m).length);
    return !ours.length || fromOwner(ours.at(-1)) || ours.some((m) => fromOwner(m) && addressed(m).includes(messages[index].sender));
  };

  const start = messages.findIndex((m) => fromOwner(m) && addressed(m).length);
  // Opened by the player, or by an internal alias (e.g. contact@ website form), another teammate or an automated
  // notice, with the player the first to write to an outside person and nobody outside before that.
  if (start >= 0 && (start === 0 || !fromOwner(first)) && !messages.slice(0, start).some(fromParty)) opened(start);
  const replies = new Map();
  let wrote = [], playerWrote = first.sender === owner;
  for (const [index, m] of messages.entries()) {
    if (fromOwner(m)) {
      const to = addressed(m);
      if (to.length) playerWrote = true;
      const answered = wrote.filter((party) => to.includes(party));
      // Sent to someone outside but to no address that wrote (a reply-to address, a list): it answers the last to write.
      if (to.length && wrote.length && !answered.length) answered.push(wrote.at(-1));
      for (const party of answered) if (!replies.has(party)) replies.set(party, m.at);
    } else if (fromParty(m)) {
      if (playerWrote && !replies.has(m.sender) && answersPlayer(index)) replies.set(m.sender, m.at);
      wrote = [...wrote.filter((party) => party !== m.sender), m.sender];
    }
  }
  replyFirst = messages.find(fromParty)?.sender ?? null;
  for (const [party, at] of replies) found.push({ stage: 'reply', party, at, conversation });

  if (since && Date.parse(first.at) < Date.parse(since)) {
    const live = (at) => Date.parse(at) >= Date.parse(since);
    const again = messages.findIndex((m) => live(m.at) && fromOwner(m) && addressed(m).length);
    if (again >= 0) {
      found = found.filter((e) => live(e.at));
      if (!found.some((e) => e.stage === 'outreach')) opened(again, { continued: true });
      const answers = new Map();
      for (const [index, m] of messages.entries()) if (index > again && fromParty(m) && !answers.has(m.sender) && answersPlayer(index)) answers.set(m.sender, m.at);
      const replied = new Set(found.filter((e) => e.stage === 'reply').map((e) => e.party));
      if (!replied.has(replyFirst)) replyFirst = [...answers.keys()][0] ?? null;
      for (const [party, at] of answers) if (!replied.has(party)) found.push({ stage: 'reply', party, at, conversation, continued: true });
    }
  }

  // Someone new, in time order: met is everyone on an earlier message.
  const met = new Set(), wroteBefore = new Set(), opens = new Set(found.filter((e) => e.stage === 'outreach').map((e) => e.party));
  const counts = (at) => [since, newcomersSince].every((from) => !from || Date.parse(at) >= Date.parse(from));
  for (const [index, m] of messages.entries()) {
    if (fromOwner(m) && counts(m.at)) {
      const to = addressed(m), answers = !to.some((party) => wroteBefore.has(party));
      for (const party of to) {
        if (met.has(party) || opens.has(party) || (answers && [...wroteBefore].some((writer) => sameWriter(people.get(party), people.get(writer))))) continue;
        found.push({ stage: 'outreach', party, at: m.at, conversation: opening(conversation, index + 3) });
      }
    }
    for (const identity of [m.sender, ...(m.to ?? everyone)]) met.add(identity);
    if (fromParty(m)) wroteBefore.add(m.sender);
  }
  return found.filter((e) => e.at && !isOwnAddress(e.party)).map((e) => {
    const event = { prospect: prospectKeyOf(channel, e.party), title: item.title ?? '', ...e,
      ref: e.party === (e.stage === 'reply' ? replyFirst : outreachFirst) ? stageRef(ref, e.stage) : personRef(ref, e.stage, e.party) };
    // A party whose key is not readable (a LinkedIn profile id) is shown to players by name.
    const label = partyLabel({ source: sourceOf(item), party: e.party, conversation });
    return { ...event, at: iso(e.at), player: item.player, source: sourceOf(item), ...(label ? { label } : {}), ...(item.fullReadAt ? { fullReadAt: item.fullReadAt } : {}) };
  });
}

// The stages of these conversations as the pipeline takes them: { events, held: [{ event, item }] }. since, excluded: what does not count.
//
// Refs: whoever holds a conversation's own ref keeps it, whatever order its people are read in now, and everyone else
// has their own, so a settled candidate is never offered again under another ref.
//
// Holds (migration 109): a stage the account's last pass before the upgrade had already read, with no candidate stored
// for it, is held back rather than offered, so an upgrade moves no past points. It is decided from the time the stage
// was reached, so reading the conversation again never lets it through. Something new with the same person on the same
// conversation still counts: the player's next message is their outreach, and their next answer the reply, as when a
// conversation from before the history carries on (stagesOf). When an account's hold is released, its held stages are
// offered and count on their own day.
//
// Judged again: a stage the judge turned down is offered once more, marked again, when a person has written in the
// conversation since (whose message it was does not matter). It then carries the whole conversation and counts from that
// message. A yes, an admin's decision and a held stage stay as they are, and so does a stage that is no longer the
// player's to earn (Store.reopenCandidate).
//
// Someone new on a conversation from before migration 111 is left out altogether, never held: releasing an account's hold
// must not bring them back.
export async function conversationStages(store, items, { since = historyStart(), excluded = new Set(), now = new Date() } = {}) {
  const counts = (event) => event.at >= since && !excluded.has(event.prospect);
  const newcomersSince = (await store.scoringSince()).thread_newcomers ?? null;
  const read = items.flatMap((item) => stagesOf(item, { since, newcomersSince }).filter(counts).map((event) => {
    const ref = conversationRef(event.ref);
    return { item, event, shared: stageRef(ref, event.stage), own: personRef(ref, event.stage, event.party) };
  }));
  const events = [], held = [];
  if (!read.length) return { events, held };
  const id = (...parts) => JSON.stringify(parts);
  const [rows, holds] = await Promise.all([
    store.candidateParties(read.flatMap(({ event: { source }, shared, own }) => [{ source, ref: shared }, { source, ref: own }])), store.outreachHolds()]);
  const stored = new Map(rows.map((row) => [id(row.source, row.ref), row]));
  const holdOf = new Map(holds.map((hold) => [id(hold.channel, hold.owner), hold]));
  for (const { item, event, shared, own } of read) {
    const holder = stored.get(id(event.source, shared));
    // A candidate stored before parties were (099) only has its prospect.
    // Before people behind a relay were told apart, whoever wrote first was filed under the address they share.
    const holds = holder && (holder.party ? holder.party === event.party || (event.ref === shared && holder.party === sharedAddressOf(event.party))
      : event.ref === shared && holder.prospect === event.prospect);
    const known = holds ? holder : stored.get(id(event.source, own));
    if (known?.awarded) continue; // An admin awarded it without a candidate: nothing is left to offer.
    const ref = holds ? shared : known || holder ? own : event.ref;
    const readThrough = lastWritten(item);
    const again = known && readThrough && known.player === event.player && (known.reopened || (known.again_after && Date.parse(readThrough) > +new Date(known.again_after)));
    if (again) {
      const { continued, fullReadAt, ...stage } = event;
      events.push({ ...stage, ref, at: readThrough, conversation: core(item), readThrough, ...(known.reopened ? {} : { again: true }) });
      continue;
    }
    const hold = known ? null : holdOf.get(id(item.channel, String(item.owner).toLowerCase()));
    const before = hold ? +new Date(hold.before) : -Infinity;
    if (Date.parse(event.at) >= before) { events.push({ ...event, ref, readThrough }); continue; }
    if (hold.released) { events.push({ ...event, ref, readThrough, fullReadAt: event.fullReadAt ?? iso(now) }); continue; }
    const next = stagesOf(item, { since: iso(before), newcomersSince }).find((e) => e.stage === event.stage && e.party === event.party && Date.parse(e.at) >= before);
    if (next) { const { continued, ...fresh } = next; events.push({ ...fresh, ref, readThrough }); } else held.push({ event: { ...event, ref }, item });
  }
  return { events, held };
}

// A meeting goes to the outside organisation most of its outside attendees belong to, and counts for one party of
// it: the first of its people by address, so the same group meeting again is the same party.
function meetingOf(item) {
  if (item.internal) {
    // There is no outside party to classify. Even the first player must have attendance evidence.
    if (item.channel !== 'calendar' || !item.at || !['verified', 'accepted'].includes(item.attendance)) return null;
    const { ref, at, title, stage, player, fullReadAt } = item;
    // Pending activity is already visible to players, before settlement writes the shared label.
    return { source: 'calendar', ref, at: iso(at), title: 'Internal meeting', adminTitle: title, stage, player, fullReadAt, internal: true, prospect: 'internal' };
  }
  const people = new Map();
  for (const p of item.participants ?? []) {
    if (p.role !== 'party' || p.automated || !p.identity) continue;
    const key = prospectKeyOf('email', p.identity);
    people.set(key, [...(people.get(key) ?? []), String(p.identity).toLowerCase()]);
  }
  const [prospect, identities] = [...people].sort((a, b) => b[1].length - a[1].length)[0] ?? [];
  if (!prospect || !item.at) return null;
  const { channel, participants, stage, player, owner, attendance, ...evidence } = item;
  return { prospect, party: [...identities].sort()[0], ...evidence, at: iso(item.at), player, stage, source: sourceOf(item) };
}

// A signed-document notice or a customer folder, kept as a signal until it is classified. A folder is a qualified
// signal whatever its adapter says, so a deal is never counted from both a folder and a notice.
function signalOf(item) {
  const { channel, stage, player, ...evidence } = item;
  const preclassified = Boolean(item.counterparty);
  const stated = item.document ? stage : 'qualified';
  return { ...evidence, source: sourceOf(item), at: iso(item.at), player: player ?? outreachOwner(), ...(preclassified ? { stage: stated } : {}) };
}

export function createOutreachPipeline({ store, judge = null, now = () => new Date(), log = () => {}, wake = () => {},
  aliases = '', dealOwner = null, configuredMailboxes = [] } = {}) {

  async function evaluate({ joined, ...event }, team) {
    if (event.source === 'calendar' && event.stage === 'meeting' && event.internal) return event;
    // A candidate stored before one of our own domains was known: never credited.
    if (isOwnAddress(event.party) || team.has(event.party)) return null;
    if (!asJudge(judge)?.evaluateEvent) return { ...event, ...(joined ? { joined } : {}) };
    const verdict = await eventVerdict(store, judge, { ...event, kind: 'outreach', ref: `${event.source}:${event.ref}` });
    // The judge only classifies: a valid stage carries no points of its own, so settlement awards the points table as
    // it stands then (recordAutomatic's default).
    const { points, ...valid } = event;
    return verdict.relevant ? { ...valid, ...(joined ? { joined } : {}) } : null;
  }

  // A deal or a customer folder goes to every teammate whose mailbox saw the counterparty, else to the deal owner.
  // The mailboxes are read once per offer, and only when there is one.
  const attributor = () => {
    let evidence = null;
    return async (candidate) => {
      if (candidate.stage !== 'deal' && candidate.source !== 'drive') return candidate;
      evidence ??= store.gmailAttributionEvidence ? await store.gmailAttributionEvidence(configuredMailboxes) : { signals: [], outreachRows: [], mailboxes: [] };
      const matched = new Set(findMatchingEmailPlayers({
        prospect: candidate.prospect, counterparty: candidate.counterparty ?? candidate.prospect,
        mailboxes: evidence.mailboxes ?? [], signals: evidence.signals ?? [], outreachRows: evidence.outreachRows ?? [],
      }));
      if (candidate.source === 'signed' && candidate.player) matched.add(candidate.player);
      const players = matched.size ? [...matched] : [dealOwner ?? outreachOwner()].filter(Boolean);
      return { ...candidate, players, player: players[0] };
    };
  };

  const fromSignal = (signal, { stage, counterparty, prospect }) => ({
    ...signal.evidence, source: signal.source, ref: signal.ref, player: signal.player, title: signal.subject,
    at: iso(signal.occurred_at), stage, prospect, counterparty,
  });

  // Signals: store the new ones, classify what is not yet classified, and turn deals and qualified leads into candidates.
  async function intakeSignals(items, tally) {
    const attribute = attributor();
    const signals = items.map(signalOf);
    if (signals.length) await store.addSignals(signals);
    const [knownProspects, qualifications] = await Promise.all([store.knownProspects?.() ?? [], store.knownQualifications?.() ?? []]);
    const qualify = qualificationResolver(aliases, qualifications);
    const resolve = ({ stage, counterparty }) => stage === 'qualified'
      ? qualify(counterparty) : resolveCounterparty(counterparty, { knownProspects, aliases });
    const candidates = [], placeholders = [];
    for (const signal of signals.filter((s) => s.stage && ['deal', 'qualified'].includes(s.stage))) {
      const prospect = resolve(signal);
      if (prospect) candidates.push(await attribute({ ...signal, title: signal.subject, prospect }));
    }
    if (!judge) return { candidates, placeholders };
    await parallel(await store.unjudgedSignals(null), async (signal) => {
      const ref = `${signal.source}:${signal.ref}`;
      const key = `signal_classification:${ref}`;
      let ruling;
      try {
        ruling = await modelCall(() => withClaim(store, 'outreach', ref, async () => {
          const cached = await store.getState(key);
          const result = cached ? JSON.parse(cached) : await judge.classifySignal({ ...signal.evidence, ...signal, at: signal.occurred_at, player: playerName(signal.player) });
          if (!cached) await store.setState(key, JSON.stringify(result));
          return result;
        }));
        const prospect = ruling.counterparty ? resolve(ruling) : '';
        const candidate = ['deal', 'qualified'].includes(ruling.stage) && prospect
          ? await attribute({ ...fromSignal(signal, { stage: ruling.stage, counterparty: ruling.counterparty, prospect }), classifierReason: ruling.reason })
          : null;
        await store.tx(async (db) => {
          await db.ruleSignal(signal.ref, ruling);
          if (candidate) await db.addCandidates([keyed(candidate)]);
        });
        if (!candidate) tally.rejected += 1;
      } catch (error) {
        // A classification already known holds its place in line, so a later notice cannot overtake it.
        ruling ??= JSON.parse(await store.getState(key) ?? 'null');
        if (ruling?.counterparty) placeholders.push({ ...fromSignal(signal, { stage: ruling.stage, counterparty: ruling.counterparty, prospect: resolve(ruling) }), pending: true });
        if (error.transient) { tally.reason = error.message; return; }
        await store.recordSignalFailure(signal.ref, error.message.slice(0, 500));
        log('ranked_signal_failed', { ref: signal.ref, error: error.message });
      }
    });
    return { candidates, placeholders };
  }

  // Classify every pending candidate, then settle each (key, stage) in line: verdicts may finish in any order,
  // ledger writes may not. The earliest sighting wins, or each teammate's earliest (Store.finalizeCandidates).
  async function settle(events, placeholders, tally, team) {
    await store.addCandidates([...events, ...placeholders].map(keyed));
    const lineOf = (event) => JSON.stringify([event.key ?? event.prospect, event.stage]);
    const work = (await store.pendingCandidates()).filter((event) => !event.pending);
    const remaining = new Map();
    for (const event of work) remaining.set(lineOf(event), (remaining.get(lineOf(event)) ?? 0) + 1);
    const flush = async (event) => {
      const { counted, settled } = await store.finalizeCandidates(event.key ?? event.prospect, event.stage);
      tally.counted += counted; tally.rejected += settled - counted;
    };
    await parallel(work, async ({ readThrough, ...event }) => {
      try {
        await store.readyCandidate(event, await evaluate(event, team), readThrough);
      } catch (error) {
        await store.delayCandidate(event);
        if (error.transient) tally.reason = error.message;
        else log('ranked_event_failed', { ref: event.ref, error: error.message });
      }
      const key = lineOf(event);
      remaining.set(key, remaining.get(key) - 1);
      if (!remaining.get(key)) await flush(event);
    });
    // Classified but not settled (a store failure, a crash): settled now.
    for (const event of await store.unsettledClassified()) if (!remaining.has(lineOf(event))) await flush(event);
  }

  async function offer(items = []) {
    const at = Date.parse(iso(now()));
    const team = await store.gmailOwners();
    for (const box of configuredMailboxes) if (box.email) team.set(box.email.toLowerCase(), box.id);
    // A stage the channel states for the future has not been reached yet.
    const reached = items.filter((item) => !item.stage || !item.at || Date.parse(item.at) <= at)
      .map((item) => item.channel === 'email' || item.channel === 'calendar' ? withTeammates(item, team) : item);
    const excluded = await store.excludedProspects();
    const since = historyStart();
    const counts = (event) => event.at >= since && !excluded.has(event.prospect);
    const { events: people } = await conversationStages(store, reached.filter((item) => !item.stage), { since, excluded, now: new Date(at) });
    const meetings = reached.filter((item) => item.stage === 'meeting').map((item) => ({ item, event: meetingOf(item) })).filter(({ event }) => event && counts(event));
    // Judged again first: reopening keeps the earlier verdict, and leaves the candidate pending for settle().
    for (const { again, ...event } of people.filter((e) => e.again)) await store.reopenCandidate(keyed(event));
    const events = [...meetings.map(({ event }) => event), ...people.filter((e) => !e.again)]
      // A stage of a conversation older than the history (stagesOf continued) counts on its own day, as history does.
      .map(({ continued, ...event }) => (continued && !event.fullReadAt ? { ...event, fullReadAt: iso(at) } : event))
      .sort(earliest);
    // Latency: seen when offered, not when settle() gets to it after the signals are classified.
    if (events.length) await store.seen(events, new Date(at));
    await store.addAttendees(meetings.filter(({ item }) => item.attendance).map(({ item, event }) => ({ ref: event.ref, player: event.player, basis: item.attendance, ...(item.fullReadAt ? { fullReadAt: item.fullReadAt } : {}) })));
    const signals = reached.filter((item) => item.stage && item.stage !== 'meeting');
    const tally = { counted: 0, rejected: 0, reason: null };
    const { candidates, placeholders } = signals.length || !items.length ? await intakeSignals(signals, tally) : { candidates: [], placeholders: [] };
    await settle([...events, ...candidates.filter((c) => !excluded.has(c.prospect))].sort(earliest), placeholders, tally, team);
    // Everyone else who was in a meeting, once it counts: a teammate can be confirmed before or after that.
    tally.counted += await store.creditAttendees();
    const waiting = await store.outreachWaiting({ signals: Boolean(judge) });
    if (tally.counted) wake();
    return { counted: tally.counted, rejected: tally.rejected, waiting, ...(waiting && tally.reason ? { reason: tally.reason } : {}) };
  }

  return { offer };
}
