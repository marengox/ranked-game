// LinkedIn direct messages on the shared ingestion module (engine/ingestion.js). This file is Unipile's "changes since
// cursor" adapter (chats by last activity; a chat read with its attendees and messages), the per-player pass that
// syncs one account and offers its conversations to the outreach pipeline, and the message webhook, which is only a
// hint: it requests that pass, so a lost or repeated webhook costs nothing.
import { createIngestion, keyValueStorage, transientStatus } from '../../engine/ingestion.js';
import { createOutreachPipeline } from '../../engine/outreach-pipeline.js';
import { retryResult } from '../../engine/judge-work.js';
import { historyStart } from '../../engine/weeks.js';
import { unipile } from './api.js';
import { exchangeOf, identityOf } from './chats.js';

const VERSION = 1;
const KINDS = ['conversations'];
const PAGE = 100;
const MESSAGE_PAGE = 250;
const MAX_MESSAGE_PAGES = 8;
// Chats are listed by last activity; a change scan re-lists a little before its cursor, so a chat whose timestamp
// equals the cursor, or that Unipile stamped a moment late, is never skipped. Re-reading a chat is idempotent.
const OVERLAP_MS = 5 * 60_000;
// Conversations offered on each pass: those active since the last pass, with an overlap.
const OFFER_OVERLAP_MS = 2 * 86_400_000;
const iso = (at) => new Date(at).toISOString();
const q = (params) => new URLSearchParams(Object.entries(params).filter(([, v]) => v !== null && v !== undefined)).toString();
const path = (id) => encodeURIComponent(id);

// Unipile's adapter for one account. The cursor is the newest chat activity (ISO time) Unipile reported. A full scan
// lists every chat active since `since`; a change scan lists the chats active since the cursor. Items are chat ids.
// teammates: the other players' LinkedIn ids, players rather than parties in a shared chat.
export function unipileAdapter({ account, owner, teammates = [], now = () => new Date() }) {
  const list = (request, cursor) => request(`/api/v1/chats?${q({ account_id: account, limit: PAGE, cursor })}`);
  return {
    name: 'unipile', label: 'Unipile', version: VERSION, kinds: KINDS,
    async start(request) {
      const latest = (await list(request, null))?.items?.[0]?.timestamp;
      return iso(Date.parse(latest ?? '') || now());
    },
    // Unipile lists chats newest activity first, so listing stops at the first page that reaches back past the floor.
    async changes(request, { cursor, page, since }) {
      const floor = cursor ? Date.parse(cursor) - OVERLAP_MS : Date.parse(since);
      const listed = await list(request, page);
      const items = listed?.items ?? [];
      const recent = items.filter((chat) => Date.parse(chat.timestamp ?? '') >= floor);
      const newest = Math.max(0, ...recent.map((chat) => Date.parse(chat.timestamp)));
      const exhausted = recent.length < items.length;
      return {
        ids: recent.map((chat) => String(chat.id)),
        next: exhausted ? null : listed?.cursor || null,
        ...(newest && cursor && newest > Date.parse(cursor) ? { cursor: iso(newest) } : {}),
      };
    },
    // A chat removed between list and read is not an unconsumed event.
    async read(request, id) {
      let chat;
      try { chat = await request(`/api/v1/chats/${path(id)}`); }
      catch (error) { if (error.status === 404) return null; throw error; }
      const attendees = (await request(`/api/v1/chats/${path(id)}/attendees`))?.items ?? [];
      const messages = [];
      let cursor = null;
      for (let pages = 0; pages < MAX_MESSAGE_PAGES; pages++) {
        const listed = await request(`/api/v1/chats/${path(id)}/messages?${q({ limit: MESSAGE_PAGE, cursor })}`);
        messages.push(...(listed?.items ?? []));
        cursor = listed?.cursor || null;
        if (!cursor) break;
      }
      const conversation = exchangeOf(chat, attendees, messages, { owner, teammates });
      return { conversations: conversation ? [conversation] : [] };
    },
    transient: (error) => error.transient ?? transientStatus(error),
  };
}

// One account's ingestion: the checkpoint and the conversations in the engine's key-value state.
export function chatFeed(ctx, { account, owner, teammates, maxCalls = 500 }) {
  const storage = keyValueStorage(ctx.store, `unipile_chats:${account}`, KINDS);
  const feed = createIngestion({
    store: ctx.store, owner: account, adapter: unipileAdapter({ account, owner, teammates, now: ctx.now }),
    request: (url) => unipile(ctx, 'GET', url), storage, since: historyStart(), now: () => +ctx.now(), log: ctx.log, maxCalls,
  });
  return { ...feed, evidence: (windows) => storage.evidence(windows) };
}

// The connected players who can be read: [{ player, userId, account, owner }], owner being their LinkedIn id. A
// connection made before Unipile reported the member id is read back once from the account.
async function accountsOf(ctx) {
  const out = [];
  for (const c of await ctx.connections()) {
    if (!c.playerId || !c.externalId) continue;
    let owner = c.profile?.linkedinId ?? null;
    if (!owner) {
      try { owner = (await unipile(ctx, 'GET', `/api/v1/accounts/${path(c.externalId)}`))?.connection_params?.im?.id ?? null; }
      catch (error) { ctx.log('account_unreadable', { player: c.playerId, error: error.message }); }
    }
    out.push({ player: c.playerId, userId: c.userId, account: c.externalId, owner: identityOf(owner), status: c.status });
  }
  return out;
}

// The 'unipile' source: 'unipile:scan' (the reconcile pass) fans out to one job per connected player; 'unipile:<player>'
// syncs that player's account and offers its recent conversations to the pipeline. A pending or cooling-down sync
// still offers what was published before, and retries later.
export function unipileSource(ctx, { pipeline = null } = {}) {
  return async (payload = {}) => {
    const accounts = await accountsOf(ctx);
    if (!payload.player) {
      for (const a of accounts) await ctx.request(`unipile:${a.player}`, { player: a.player });
      return {};
    }
    const mine = accounts.find((a) => a.player === payload.player);
    if (!mine) return {};
    if (!mine.owner) {
      await ctx.markConnection(mine.userId, { error: 'Unipile did not say which LinkedIn member this account is: reconnect LinkedIn.' }).catch(() => {});
      return {};
    }
    const at = ctx.now();
    const teammates = accounts.filter((a) => a.player !== mine.player).map((a) => a.owner).filter(Boolean);
    const feed = chatFeed(ctx, { account: mine.account, owner: mine.owner, teammates });
    let failed = null;
    try { await feed.sync(); }
    catch (error) {
      if (!error.transient) {
        await ctx.markConnection(mine.userId, { error: error.message }).catch(() => {});
        throw error;
      }
      failed = error;
    }
    const key = `unipile_offered_at:${mine.player}`;
    const last = await ctx.store.getState(key);
    const since = last ? iso(Date.parse(last) - OFFER_OVERLAP_MS) : historyStart();
    const { conversations } = await feed.evidence({ conversations: since });
    const items = conversations.map((c) => ({ ...c, player: mine.player }));
    const offer = pipeline ?? createOutreachPipeline({ store: ctx.store, judge: ctx.judge, now: ctx.now, log: ctx.log, wake: ctx.wake });
    const receipt = await offer.offer(items);
    if (!failed) {
      await ctx.store.setState(key, iso(at));
      await ctx.markConnection(mine.userId, { syncedAt: at }).catch(() => {});
    }
    const waiting = receipt.waiting ? [{ waitingCount: receipt.waiting }] : [{}];
    return retryResult(waiting, [await feed.status()], ctx.now);
  };
}

// Unipile's messaging webhook (source 'messaging'): { account_id, event, chat_id, message_id, ... }. A new message in a
// connected player's account (received or sent, Unipile sends both as message_received) requests that player's pass.
// The receipt is the account and message, so a webhook Unipile repeats requests nothing more.
export async function messageHint(ctx, event) {
  if (event?.event !== 'message_received' || !event.account_id) return { status: 200, body: { ok: true, ignored: true } };
  const connection = (await ctx.connections()).find((c) => c.externalId === String(event.account_id));
  if (!connection?.playerId) return { status: 200, body: { ok: true, ignored: true } };
  const delivery = event.message_id ?? null;
  await ctx.request(`unipile:${connection.playerId}`, { player: connection.playerId },
    { receipt: delivery ? `unipile:${event.account_id}:${delivery}` : null });
  return { status: 200, body: { ok: true } };
}
