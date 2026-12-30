// The Google adapter's passes: Gmail (conversations and signed-document notices), Calendar (meetings), the customers
// folder in Drive (new customers), and claims (a player's own claim, checked against their mailbox). Each pass reads its
// channel and offers what it found to the outreach pipeline (engine/outreach-pipeline.js), which scores it. Each fails
// on its own, so a Gmail outage never stops Calendar meetings or new customers.
import { PLAYERS, outreachOwner } from '../../engine/rules.js';
import { historyStart } from '../../engine/weeks.js';
import { createOutreachPipeline } from '../../engine/outreach-pipeline.js';
import { defaultModelCall as modelCall, eventVerdict, parallel, retryResult, withClaim } from '../../engine/judge-work.js';
import { customerFolders } from './deals.js';

const OVERLAP_DAYS = 2;
const DAY_MS = 86_400_000;
const iso = (at) => new Date(at).toISOString();

export { historyStart };
export const sinceDate = (stored) => {
  if (!stored) return historyStart();
  return new Date(new Date(stored).getTime() - OVERLAP_DAYS * DAY_MS).toISOString();
};

// A signing platform's notice states the deal stage and names its document.
const signedItem = ({ source, ...notice }) => ({ channel: 'email', stage: 'deal', ...notice, document: notice.document ?? notice.ref });
// A new item in the customers folder qualifies the customer it is named after. Only a signed notice states a deal,
// so one deal is never counted from both.
const folderItem = (folder, customers) => ({
  channel: 'drive', stage: 'qualified', ...folder,
  subject: customers.layout === 'files' ? `New file in the customers folder: ${folder.name}` : `New customer folder: ${folder.name}`,
  player: customers.dealOwner ?? outreachOwner(),
  counterparty: folder.name,
  reason: customers.layout === 'files' ? 'A new file in the customers folder.' : 'A new folder in the customers folder.',
});
const receiptResult = (receipt, extra = {}) => ({ ...(receipt.waiting ? { waitingCount: receipt.waiting, waiting: receipt.reason ?? null } : {}), ...extra });

// One Gmail pass: refresh each scoped mailbox once, then collect every mailbox's conversations since its checkpoint
// (with an overlap) and every signed notice since the start of the season. Fetched concurrently, combined in roster
// order, so a shared thread's owner never depends on which request returned first.
async function readGmail({ store, pass, log }) {
  let shared;
  const boxes = await parallel(pass.passes, async ({ player, connectionId, pass: box }) => {
    const key = connectionId == null ? `outreach_synced_at:${player}` : `outreach_synced_at:google:${connectionId}`;
    let checkpoint = await store.getState(key);
    // Only delegated mailboxes inherit the old shared cutoff. A new OAuth grant reads its own full history.
    if (connectionId == null && !checkpoint) checkpoint = await (shared ??= store.getState('outreach_synced_at'));
    const result = await box.refreshAll({ conversations: sinceDate(checkpoint), signed: historyStart() });
    return { player, key, selected: box.active, result };
  }, 3);
  const items = [], read = [], unread = [];
  for (const { player, key, selected, result } of boxes) {
    items.push(...pass.tag(player, result.conversations), ...pass.tag(player, result.signed.map(signedItem)));
    if (!selected) continue;
    if (result.error) {
      unread.push(player);
      log('ranked_gmail_source_failed', { player, error: result.error.message });
    } else {
      read.push(key);
    }
  }
  return { items, read, unread };
}

export async function judgeClaims({ store, source, judge, now, log = () => {} }) {
  let ruled = 0, failed = 0, waiting, waitingCount = 0;
  await parallel(await store.pendingClaims(), async (claim) => {
    try {
      const evidence = await source.evidence(claim.prospect, now, { store });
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
        // Classify-only: a met, relevant claim scores the points table (ruleClaim), never verdict points.
        ruling = { ...ruling, reason: verdict.rationale, verdict: verdict.relevant && ruling.verdict === 'met' ? 'met' : 'not_met', promptVersion: verdict.gateVersion, model: verdict.gateModel };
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

// Source handlers for the processing loop. createSource() returns a fresh OutreachSource for each pass (its players are
// the ones with Google connected). drive: { get(url) } reading the customers folder, or null. 'outreach' retries what
// the pipeline still has waiting, on the reconcile timer. wake: called when a pass counts an award (ctx.wake).
export function createGoogleHandlers({ store, judge = null, createSource = null, attendance = null, drive = null, customers = null,
  configuredMailboxes = [], aliases = '', now = () => new Date(), log = () => {}, wake = () => {} }) {
  const wrapRetry = (results, ingestion = []) => retryResult(results, ingestion, now);
  const pipeline = () => createOutreachPipeline({ store, judge, now, log, wake, aliases, dealOwner: customers?.dealOwner ?? null, configuredMailboxes });
  const handlers = {};
  const playerOf = (player) => PLAYERS.find((p) => p.id === player || p.email === player);
  if (createSource) {
    handlers.gmail = async ({ player, connectionId }) => {
      const p = playerOf(player);
      if (!p) throw new Error('Unknown mailbox');
      const at = now();
      const pass = createSource().ingestPass({ store, since: historyStart(), now: at, log, mailboxes: [p.id], connectionId });
      if (!pass.passes.some(({ pass }) => pass.active)) return {};
      // Shared conversations need all caches, but only this mailbox owns the job's backoff.
      const mailboxStatus = () => pass.status({ activeOnly: true });
      try {
        const { items, read, unread } = await readGmail({ store, pass, log });
        const receipt = await pipeline().offer(items);
        for (const key of read) await store.setState(key, iso(at));
        return wrapRetry([receiptResult(receipt, unread.length ? { unread } : {})], await mailboxStatus());
      } catch (error) {
        log('ranked_gmail_source_failed', { player: p.id, error: error.message });
        return wrapRetry([{ error: true }], await mailboxStatus());
      }
    };
    handlers.calendar = async ({ player }) => {
      const p = playerOf(player);
      if (!p) throw new Error('Unknown calendar');
      const at = now(), key = `meetings_synced_at:${p.id}`;
      const synced = await store.getState(key);
      let items, meetRetry = false;
      try { items = await createSource().meetings(p.id, sinceDate(synced), at, { store, log, onRetry: () => { meetRetry = true; } }); }
      catch (error) {
        log('ranked_outreach_mailbox_failed', { player: p.id, error: error.message });
        return wrapRetry([{ unread: [p.id] }]);
      }
      // The first read of a calendar is a full read of its history: the meetings it finds count on their own days.
      const fullRead = synced ? {} : { fullReadAt: iso(at) };
      const receipt = await pipeline().offer(items.map((item) => ({ ...item, player: p.id, ...fullRead })));
      if (!meetRetry) await store.setState(key, iso(at));
      return wrapRetry([receiptResult(receipt), ...(meetRetry ? [{ unread: [p.id] }] : [])]);
    };
    handlers.claims = async () => wrapRetry([await judgeClaims({ store, source: createSource(), judge, now: now(), log })]);
  }
  if (drive && customers?.folderId) handlers.drive = async () => {
    const items = (await customerFolders(drive, historyStart(), customers)).map((folder) => folderItem(folder, customers));
    return wrapRetry([receiptResult(await pipeline().offer(items))]);
  };
  if (createSource || (drive && customers?.folderId)) handlers.outreach = async () => wrapRetry([receiptResult(await pipeline().offer([]))]);
  if (attendance) handlers.attendance = async () => {
    const result = await attendance.sync({ store, now: now(), log });
    return result.pending ? { retryAt: new Date(+new Date(now()) + 60_000).toISOString() } : result;
  };
  return handlers;
}
