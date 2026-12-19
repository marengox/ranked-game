// The outreach pipeline: every channel's outreach evidence comes in through offer(), and nothing else writes outreach
// points. An item is a conversation (engine/conversation.js) read from one player's account, plus who it was read for:
//
//   { ...conversation, player: player id, owner: that player's own identity on the channel }
//
// An item a full read found (a first read, or a full read again) also carries fullReadAt, the instant that read
// started (engine/ingestion.js); the stages it reached before then are history and count on their own day
// (engine/weeks.js readAsHistory). Whether a candidate came from a full read is decided by its first sighting.
//
// The pipeline works out outreach and reply from the messages. An adapter states a stage only when the channel itself
// says so, and then the item carries what the channel gave as evidence:
//
//   { channel: 'calendar', ref, player, stage: 'meeting', at: when it ended, participants, title, attendees, ... }
//   { channel: 'email', ref, player, stage: 'deal', document: signed-document id, at, sender, subject, snippet, body }
//   { channel: 'drive', ref, player, stage: 'qualified', counterparty, at, subject, reason }
//
// Each stage counts once under its key and goes to whoever reached it first, never reassigned: outreach and reply once
// per party (one email address or one LinkedIn profile, never linked across channels); meeting once per calendar event
// (so follow-up meetings with the same person count); qualified once per counterparty across folders and notices; deal
// once per signed document with a counterparty.
//
// offer(items) -> { counted, rejected, waiting }: each candidate is classified by the judge, then settled with its
// ledger award in one transaction. An item is idempotent per (channel, ref): a pending candidate is replaced, a settled
// one is left as it is. offer([]) retries whatever is still waiting. The pipeline knows nothing about LP: the ledger is
// the seam, and wake() hints that new awards landed.
import { PLAYERS, outreachOwner } from './rules.js';
import { asJudge } from './judge.js';
import { eventVerdict, modelCall, parallel, withClaim } from './judge-work.js';
import { prospectOf, resolveCounterparty, findMatchingEmailPlayers, qualificationKey, qualificationResolver } from './counterparty-intake.js';
import { historyStart } from './weeks.js';
import { partyLabel } from './parties.js';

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
  if (event.stage === 'meeting') return `${event.party}#${event.ref}`;
  return event.party;
}
const keyed = (event) => ({ ...event, key: keyOf(event) });

// The first messages of a conversation, with only the people on them. A message without a recipient list (a LinkedIn
// chat message) is addressed to everyone in the conversation.
function opening(conversation, count) {
  const messages = conversation.messages.slice(0, count);
  const everyone = conversation.participants.map((p) => p.identity);
  const seen = new Set(messages.flatMap((m) => [m.sender, ...(m.to ?? everyone)]));
  return { ...conversation, participants: conversation.participants.filter((p) => seen.has(p.identity)), messages };
}

// Outreach: the player opened the conversation to an outside person. Reply: an outside person answered the player,
// or the player answered an outside person who wrote. Each names the party it was with.
// A conversation older than the game's history (messages before `since`, the history start) carries on: when its
// outreach or reply is from before then, the player's first message from `since` on is that party's outreach, and the
// party's first answer after it the reply (a follow-up on an old thread counts, still once per party). These are marked
// continued: nothing could score them before, so they count on their own day whenever they are found (offer()).
export function stagesOf(item, { since = historyStart() } = {}) {
  const conversation = core(item);
  const { channel, ref, participants, messages } = conversation;
  const owner = String(item.owner ?? '').toLowerCase();
  const people = new Map(participants.map((p) => [p.identity, p]));
  const outside = (identity) => people.get(identity)?.role === 'party' && !people.get(identity)?.automated;
  const fromOwner = (m) => m.sender === owner && !m.automated;
  const fromParty = (m) => outside(m.sender) && !m.automated;
  const base = { title: item.title ?? '' };
  const found = [];
  const [first] = messages;
  if (!first || !owner) return found;
  const everyone = participants.map((p) => p.identity);
  if (fromOwner(first)) {
    const recipients = (first.to ?? everyone).filter(outside);
    if (recipients.length) {
      found.push({ prospect: prospectKeyOf(channel, recipients[0]), party: recipients[0], ...base, at: first.at, ref: `${ref}:outreach`, conversation: opening(conversation, 3), stage: 'outreach' });
    }
  } else if (!fromParty(first)) {
    // Thread opened by an internal alias (e.g. contact@ website form), another teammate, or an automated notice:
    // if the mailbox owner writes to an outside person before any outside message, that is their outreach.
    const start = messages.findIndex((m) => fromOwner(m) && (m.to ?? everyone).some(outside));
    if (start >= 0 && !messages.slice(0, start).some(fromParty)) {
      const opener = messages[start], party = (opener.to ?? everyone).find(outside);
      found.push({ prospect: prospectKeyOf(channel, party), party, ...base, at: opener.at, ref: `${ref}:outreach`, conversation: opening(conversation, start + 3), stage: 'outreach' });
      const answer = messages.slice(start + 1).find(fromParty);
      if (answer) found.push({ prospect: prospectKeyOf(channel, answer.sender), party: answer.sender, ...base, at: answer.at, ref, conversation, stage: 'reply' });
    }
  }
  if (messages.length >= 2 && !found.some((e) => e.stage === 'reply')) {
    let reply = null;
    if (first.sender === owner) {
      const answer = messages.slice(1).find(fromParty);
      if (answer) reply = { party: answer.sender, at: answer.at };
    } else {
      const outsider = messages.find(fromParty);
      const answer = outsider && messages.slice(1).find(fromOwner);
      if (answer) reply = { party: outsider.sender, at: answer.at };
    }
    if (reply) found.push({ prospect: prospectKeyOf(channel, reply.party), party: reply.party, ...base, at: reply.at, ref, conversation, stage: 'reply' });
  }
  if (since && Date.parse(first.at) < Date.parse(since)) {
    const live = (stage) => found.find((e) => e.stage === stage && Date.parse(e.at) >= Date.parse(since));
    const start = messages.findIndex((m) => Date.parse(m.at) >= Date.parse(since) && fromOwner(m)
      && (m.to ?? participants.map((p) => p.identity)).some(outside));
    if (start >= 0) {
      const opener = messages[start], party = (opener.to ?? participants.map((p) => p.identity)).find(outside);
      const keep = found.filter((e) => live(e.stage) === e);
      found.length = 0;
      found.push(...keep);
      if (!live('outreach')) {
        found.push({ prospect: prospectKeyOf(channel, party), party, ...base, at: opener.at, ref: `${ref}:outreach`, conversation: opening(conversation, start + 3), stage: 'outreach', continued: true });
      }
      const answer = messages.slice(start + 1).find(fromParty);
      if (!live('reply') && answer) {
        found.push({ prospect: prospectKeyOf(channel, answer.sender), party: answer.sender, ...base, at: answer.at, ref, conversation, stage: 'reply', continued: true });
      }
    }
  }
  // A party whose key is not readable (a LinkedIn profile id) is shown to players by name.
  return found.filter((event) => event.at).map((event) => {
    const label = partyLabel({ source: sourceOf(item), party: event.party, conversation });
    return { ...event, at: iso(event.at), player: item.player, source: sourceOf(item), ...(label ? { label } : {}), ...(item.fullReadAt ? { fullReadAt: item.fullReadAt } : {}) };
  });
}

// A meeting goes to the outside organisation most of its outside attendees belong to, and counts for one party of
// it: the first of its people by address, so the same group meeting again is the same party.
function meetingOf(item) {
  const people = new Map();
  for (const p of item.participants ?? []) {
    if (p.role !== 'party' || p.automated || !p.identity) continue;
    const key = prospectKeyOf('email', p.identity);
    people.set(key, [...(people.get(key) ?? []), String(p.identity).toLowerCase()]);
  }
  const [prospect, identities] = [...people].sort((a, b) => b[1].length - a[1].length)[0] ?? [];
  if (!prospect || !item.at) return null;
  const { channel, participants, stage, player, owner, ...evidence } = item;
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

  async function evaluate(event) {
    if (!asJudge(judge)?.evaluateEvent) return event;
    const verdict = await eventVerdict(store, judge, { ...event, kind: 'outreach', ref: `${event.source}:${event.ref}` });
    // The judge only classifies: a valid stage carries no points of its own, so settlement awards the points table as
    // it stands then (recordAutomatic's default).
    const { points, ...valid } = event;
    return verdict.relevant ? valid : null;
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
  // ledger writes may not. The earliest sighting wins.
  async function settle(events, placeholders, tally) {
    await store.addCandidates([...events, ...placeholders].map(keyed));
    const lineOf = (event) => JSON.stringify([event.key ?? event.prospect, event.stage]);
    const work = (await store.pendingCandidates()).filter((event) => !event.pending);
    const remaining = new Map();
    for (const event of work) remaining.set(lineOf(event), (remaining.get(lineOf(event)) ?? 0) + 1);
    const flush = async (event) => {
      const { counted, settled } = await store.finalizeCandidates(event.key ?? event.prospect, event.stage);
      tally.counted += counted; tally.rejected += settled - counted;
    };
    await parallel(work, async (event) => {
      try {
        await store.readyCandidate(event, await evaluate(event));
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
    // A stage the channel states for the future has not been reached yet.
    const reached = items.filter((item) => !item.stage || !item.at || Date.parse(item.at) <= at);
    const excluded = await store.excludedProspects();
    const since = historyStart();
    const events = reached.flatMap((item) => (item.stage === 'meeting' ? [meetingOf(item)].filter(Boolean) : item.stage ? [] : stagesOf(item, { since })))
      .filter((event) => event.at >= since && !excluded.has(event.prospect))
      // A stage of a conversation older than the history (stagesOf continued) counts on its own day, as history does.
      .map(({ continued, ...event }) => (continued && !event.fullReadAt ? { ...event, fullReadAt: iso(at) } : event))
      .sort(earliest);
    // Latency: seen when offered, not when settle() gets to it after the signals are classified.
    if (events.length) await store.seen(events, new Date(at));
    const signals = reached.filter((item) => item.stage && item.stage !== 'meeting');
    const tally = { counted: 0, rejected: 0, reason: null };
    const { candidates, placeholders } = signals.length || !items.length ? await intakeSignals(signals, tally) : { candidates: [], placeholders: [] };
    await settle([...events, ...candidates.filter((c) => !excluded.has(c.prospect))].sort(earliest), placeholders, tally);
    const waiting = await store.outreachWaiting({ signals: Boolean(judge) });
    if (tally.counted) wake();
    return { counted: tally.counted, rejected: tally.rejected, waiting, ...(waiting && tally.reason ? { reason: tally.reason } : {}) };
  }

  return { offer };
}
