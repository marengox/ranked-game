// The Google funnel passes: outreach (outbound mail, replies, meetings), deal signals (signed notices, the customers
// folder), claims (a player's own claim, checked against their mailbox), and the source handlers the processing loop
// runs for them. Each step fails on its own, so a Gmail outage never stops Calendar meetings or Drive deals.
import { PLAYERS } from '../../engine/rules.js';
import { closeInstant, addWeeks, firstScoredClose } from '../../engine/weeks.js';
import { defaultModelCall as modelCall, eventVerdict, parallel, retryResult, withClaim } from '../../engine/judge-work.js';
import { recordCandidates, runSignalPipeline } from './deals.js';

const OVERLAP_DAYS = 2;
const DAY_MS = 86_400_000;

// Nothing before the week ending at the first scored close is read (the start of season 1).
export const historyStart = () => {
  const first = firstScoredClose();
  return first ? new Date(closeInstant(addWeeks(first, -1))).toISOString() : new Date(0).toISOString();
};
export const sinceDate = (stored) => {
  if (!stored) return historyStart();
  return new Date(new Date(stored).getTime() - OVERLAP_DAYS * DAY_MS).toISOString();
};

const everyMailboxFailed = (unread) => (unread.length === 1 && !unread[0].player ? unread[0].error : unread.map((u) => `${u.player}: ${u.error}`).join('; '));

async function scoreOutreachRows({ store, judge, sent, replies, meetings, read, unread, ingestion, now, log }) {
  const excluded = await store.excludedProspects();
  const keep = (row) => !excluded.has(row.prospect);
  const earliest = (a, b) => new Date(a.at) - new Date(b.at);
  const events = [
    ...sent.filter(keep).map((row) => ({ ...row, stage: 'outreach', source: 'gmail' })),
    ...replies.filter(keep).map((row) => ({ ...row, stage: 'reply', source: 'gmail' })),
    ...meetings.filter(keep).map((row) => ({ ...row, stage: 'meeting', source: 'calendar' })),
  ].sort(earliest);
  const result = await recordCandidates(store, judge, events, log);
  const counted = { ...(result.byStage.outreach ? { outreach: result.byStage.outreach } : {}), reply: result.byStage.reply ?? 0, meeting: result.byStage.meeting ?? 0 };
  for (const key of read) await store.setState(key, new Date(now).toISOString());
  return {
    ...counted,
    ...(ingestion ? { ingestion } : {}),
    ...(unread.length ? { unread: unread.map((u) => u.player) } : {}),
    ...(result.waitingCount ? { waiting: result.waiting, waitingCount: result.waitingCount } : {}),
    ...(result.failed ? { failed: result.failed } : {}),
  };
}

// Fetch concurrently, but combine in roster order: duplicate refs from shared mail threads
// must not change ownership simply because one player's request returned sooner.
async function readGmailPass({ store, pass, mailboxes, log, signedSince }) {
  const shared = await store.getState('outreach_synced_at');
  const boxes = await parallel(pass.passes, async ({ player, pass: box }) => {
    const key = `outreach_synced_at:${player}`;
    const since = sinceDate((await store.getState(key)) ?? shared);
    const selected = !mailboxes || mailboxes.some(id => id === player || PLAYERS.find(p => p.id === player)?.email === id);
    const result = await box.refreshAll({ outreach: since, replies: since, ...(signedSince && {signed: signedSince}) });
    return { player, key, since, selected, result };
  }, 3);
  const sent = [], replies = [], signed = [], read = [], unread = [], extraMailboxes = [];
  for (const { player, key, since, selected, result } of boxes) {
    sent.push(...pass.tag(player, result.outreach.filter(r => r.at >= since)));
    replies.push(...pass.tag(player, result.replies.filter(r => r.at >= since)));
    if (signedSince) {
      signed.push(...pass.tag(player, result.signed));
      extraMailboxes.push({ player, outreach: result.outreach, replies: result.replies, signed: result.signed });
    }
    if (result.error) {
      unread.push({ player, error: result.error.message });
      log(signedSince ? 'ranked_gmail_source_failed' : 'ranked_outreach_mailbox_failed', { player, error: result.error.message });
    } else if (selected) {
      read.push(key);
    }
  }
  return {sent, replies, signed, read, unread, extraMailboxes, ingestion: await pass.status()};
}

export async function syncOutreach({ store, source, judge = null, now, log = () => {}, mailboxes, gmail = true, calendar = true }) {
  if (source?.ingestPass && gmail && !calendar) {
    const pass = source.ingestPass({ store, since: historyStart(), now, log, mailboxes });
    const rows = await readGmailPass({store, pass, mailboxes, log});
    return scoreOutreachRows({ store, judge, ...rows, meetings: [], now, log });
  }

  source.prepare?.({ store, since: historyStart(), now, log, mailboxes: gmail ? mailboxes : [] });
  const shared = gmail ? await store.getState('outreach_synced_at') : null;
  const boxes = source.mailboxes ? source.mailboxes() : [{ player: null, outreach: source.outreach ? (since) => source.outreach(since) : null, replies: (since) => source.replies(since), meetings: (since, at) => source.meetings(since, at) }];
  const rows = await parallel(boxes, async box => {
    const sent = [], replies = [], meetings = [], read = [], unread = [];
    const key = box.player ? `outreach_synced_at:${box.player}` : 'outreach_synced_at';
    let gmailError, calendarError;
    if (gmail) {
      const since = sinceDate((box.player ? await store.getState(key) : null) ?? shared);
      try { replies.push(...await box.replies(since)); }
      catch (error) { gmailError = error; replies.push(...(error.rows ?? []).map((row) => ({ ...row, player: box.player }))); }
      if (box.outreach) {
        try { sent.push(...await box.outreach(since)); }
        catch (error) { gmailError ??= error; sent.push(...(error.rows ?? []).map((row) => ({ ...row, player: box.player }))); }
      }
    }
    const calendarKey = box.player ? 'meetings_synced_at:' + box.player : 'meetings_synced_at';
    const selected = !mailboxes || mailboxes.some((id) => id === box.player || PLAYERS.find((p) => p.id === box.player)?.email === id);
    if (calendar && selected) {
      const calendarSince = sinceDate(await store.getState(calendarKey));
      try { meetings.push(...await box.meetings(calendarSince, now)); read.push(calendarKey); }
      catch (error) { calendarError = error; }
    }
    if (gmail && selected && !gmailError) read.push(key);
    if (gmailError || calendarError) {
      const error = gmailError ?? calendarError;
      unread.push({ player: box.player, error: error.message });
      if (box.player) log('ranked_outreach_mailbox_failed', { player: box.player, error: error.message });
    }
    return { sent, replies, meetings, read, unread };
  }, 3);
  const [sent, replies, meetings, read, unread] = ['sent','replies','meetings','read','unread'].map(k => rows.flatMap(box => box[k]));
  if (!read.length && unread.length && !source.prepare) throw new Error(everyMailboxFailed(unread));
  const ingestion = source.status ? await source.status() : null;
  return scoreOutreachRows({ store, judge, sent, replies, meetings, read, unread, ingestion, now, log });
}

export async function syncSignals({ store, source = null, judge = null, drive = null, customers = null, now = new Date().toISOString(), batch = null, log = () => {}, mailboxes, configuredMailboxes, aliases }) {
  return runSignalPipeline({
    store, source, judge, drive, customers, since: historyStart(), now, batch, log, mailboxes, configuredMailboxes, aliases,
  });
}

// Single immutable Gmail pass: refreshes MailboxCache once per scoped player and feeds outreach, replies, and deal signals.
export async function syncGmail({ store, source, judge = null, customers = null, now = new Date().toISOString(), batch = null, log = () => {}, mailboxes = null, configuredMailboxes, aliases }) {
  if (!source.ingestPass) {
    const outreach = await syncOutreach({ store, source, judge, now, log, mailboxes, calendar: false });
    const signals = await syncSignals({ store, source, judge, customers, now, batch, log, mailboxes, configuredMailboxes, aliases });
    return { outreach, signals, ingestion: signals.ingestion ?? outreach.ingestion ?? [] };
  }
  const since = historyStart();
  const pass = source.ingestPass({ store, since, now, log, mailboxes });
  const {sent, replies, signed, read, unread, extraMailboxes, ingestion} =
    await readGmailPass({store, pass, mailboxes, log, signedSince: since});
  const outreach = await scoreOutreachRows({ store, judge, sent, replies, meetings: [], read, unread, ingestion, now, log });
  const signals = await runSignalPipeline({
    store, judge, customers, since, now, batch, log, mailboxes,
    configuredMailboxes: configuredMailboxes ?? pass.passes.map(({ player, pass: box }) => ({ id: player, email: box.owner })), aliases,
    preloadedSigned: signed, preloadedStatus: ingestion, extraMailboxes,
  });
  return { outreach, signals, ingestion };
}

export async function judgeClaims({ store, source, judge, now, log = () => {} }) {
  let ruled = 0, failed = 0, waiting, waitingCount = 0;
  await parallel(await store.pendingClaims(), async (claim) => {
    try {
      const evidence = await source.evidence(claim.prospect, now);
      const ref = `claim:${claim.prospect}:${claim.stage}:${new Date(claim.occurred_at).toISOString()}`;
      let ruling = await modelCall(() => withClaim(store, 'outreach', ref, async () => {
        const key = `outreach_claim_ruling:${ref}`;
        const cached = await store.getState(key);
        const result = cached ? JSON.parse(cached) : await judge.checkOutreach({ ...claim, ...evidence });
        if (!cached) await store.setState(key, JSON.stringify(result));
        return result;
      }));
      if (judge?.evaluator || judge?.evaluateEvent) {
        const verdict = await eventVerdict(store, judge, { ...claim, ...evidence, kind: 'outreach', source: 'claim', ref, milestone: ruling.verdict });
        ruling = { ...ruling, reason: verdict.rationale, points: verdict.points, verdict: verdict.relevant && verdict.points > 0 && ruling.verdict === 'met' ? 'met' : 'not_met', promptVersion: verdict.scoreVersion ?? verdict.gateVersion, model: verdict.scoreModel ?? verdict.gateModel };
      }
      await store.ruleClaim(claim.prospect, claim.stage, ruling);
      ruled += 1;
    } catch (error) {
      if (error.transient) { waiting = error.message; waitingCount += 1; return; }
      failed += 1;
      log('ranked_claim_failed', { stage: claim.stage, error: error.message });
      await store.recordClaimFailure(claim.prospect, claim.stage, error.message.slice(0, 500));
    }
  });
  return { ruled, failed, ...(waitingCount ? { waiting, waitingCount } : {}) };
}


// Source handlers for the processing loop. createSource() returns a fresh OutreachSource for each pass (its mailboxes
// are the players with Google connected). drive: { get(url) } reading the customers folder, or null.
export function createGoogleHandlers({ store, judge = null, createSource = null, attendance = null, drive = null, customers = null,
  configuredMailboxes = [], aliases = '', batch = 200, now = () => new Date(), log = () => {} }) {
  const wrapRetry = (results, ingestion = []) => retryResult(results, ingestion, now);
  const handlers = {};
  const playerOf = (player) => PLAYERS.find((p) => p.id === player || p.email === player);
  if (createSource) {
    handlers.gmail = async ({ player }) => {
      const p = playerOf(player);
      if (!p) throw new Error('Unknown mailbox');
      const source = createSource();
      const at = now(), mailboxes = [p.id];
      const results = [];
      try {
        const res = await syncGmail({ store, source, judge, customers, now: at, batch, log, mailboxes, configuredMailboxes, aliases });
        results.push(res.outreach, res.signals);
        return wrapRetry(results, res.ingestion ?? []);
      } catch (error) {
        results.push({ error: true });
        log('ranked_gmail_source_failed', { player: p.id, error: error.message });
        const status = source.status ? (await source.status()).filter((r) => r.player === p.id) : [];
        return wrapRetry(results, status);
      }
    };
    handlers.calendar = async ({ player }) => {
      const p = playerOf(player);
      if (!p) throw new Error('Unknown calendar');
      const result = await syncOutreach({ store, source: createSource(), judge, now: now(), log, mailboxes: [p.id], gmail: false });
      return wrapRetry([result]);
    };
    handlers.claims = async () => {
      const source = createSource(), at = now();
      source.prepare?.({ store, since: historyStart(), now: at, log, mailboxes: [] });
      return wrapRetry([await judgeClaims({ store, source, judge, now: at, log })]);
    };
  }
  if (drive && customers?.folderId) handlers.drive = async () => wrapRetry([await syncSignals({ store, drive, judge, customers, configuredMailboxes, aliases, now: now(), log })]);
  if (attendance) handlers.attendance = async () => {
    const result = await attendance.sync({ store, now: now(), log });
    return result.pending ? { retryAt: new Date(+new Date(now()) + 60_000).toISOString() } : result;
  };
  return handlers;
}
