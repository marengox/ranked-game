// LinkedIn direct messages on the shared ingestion module (engine/ingestion.js). This file is Unipile's "changes since
// cursor" adapter (chats by last activity; a chat read with its attendees and messages), the per-player pass that
// syncs one account and offers its conversations to the outreach pipeline, and the message webhook, which is only a
// hint: it requests that pass, so a lost or repeated webhook costs nothing.
import { createIngestion, keyValueStorage, transientStatus } from '../../engine/ingestion.js';
import { createOutreachPipeline } from '../../engine/outreach-pipeline.js';
import { retryResult } from '../../engine/judge-work.js';
import { historyStart } from '../../engine/weeks.js';
import { unipile } from './api.js';
import { customerFeed } from '../google/customer-feed.js';
import { chatObservations, exchangeOf, identityOf } from './chats.js';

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
// Catch-up full scans. Unipile imports an account's LinkedIn history in the background after the account is created,
// and a chat imported late keeps its own (older) activity time, so the change scans, which list only the chats active
// since the checkpoint, never see it. Each account is therefore read in full again when Unipile says its sync finished
// (the account status webhook, requestFullRead), once a day whatever the webhooks do, and once more EARLY_CATCH_UP_MS
// after the account was connected, when the first read most likely ran before the import finished. A full read costs
// one call per 100 chats listed plus about three per chat (the chat, its attendees, its messages): ~650 calls for
// ~200 chats in the history window, spread over passes of maxCalls.
const CATCH_UP_MS = 86_400_000;
const EARLY_CATCH_UP_MS = 6 * 3_600_000;
const fullReadKey = (account) => `unipile_full_read:${account}`;
const iso = (at) => new Date(at).toISOString();
const q = (params) => new URLSearchParams(Object.entries(params).filter(([, v]) => v !== null && v !== undefined)).toString();
const path = (id) => encodeURIComponent(id);

// Unipile account statuses -> player connection state: null clears an error, a string is the error the player sees,
// undefined leaves the connection alone (transient or informational). Shared by the account-status webhook and the
// reconcile pass's live account check.
export const ACCOUNT_STATUS = Object.freeze({
  OK: null,
  SYNC_SUCCESS: null,
  CREATION_SUCCESS: null,
  RECONNECTED: null,
  CREDENTIALS: 'LinkedIn signed this session out of Unipile: reconnect LinkedIn.',
  ERROR: 'Unipile stopped reading your LinkedIn account after an error: reconnect LinkedIn.',
  STOPPED: 'Unipile stopped reading your LinkedIn account: reconnect LinkedIn.',
  PERMISSIONS: 'Unipile lacks permissions on your LinkedIn account: reconnect LinkedIn.',
  DELETED: 'Your LinkedIn account was removed from Unipile: connect LinkedIn again.',
});

// Unipile's adapter for one account. The cursor is the newest chat activity (ISO time) Unipile reported. A full scan
// lists every chat active since `since`; a change scan lists the chats active since the cursor. Items are chat ids.
// teammates: the other players' LinkedIn ids, players rather than parties in a shared chat.
export function unipileAdapter({ account, owner, teammates = [], capture, now = () => new Date() }) {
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
      const dated = items.filter((chat) => Number.isFinite(Date.parse(chat.timestamp ?? '')));
      const recent = dated.filter((chat) => Date.parse(chat.timestamp) >= floor);
      const newest = Math.max(0, ...recent.map((chat) => Date.parse(chat.timestamp)));
      const exhausted = recent.length < dated.length;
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
      capture?.(chatObservations(chat, attendees, messages, owner));
      const conversation = exchangeOf(chat, attendees, messages, { owner, teammates });
      return { conversations: conversation ? [conversation] : [] };
    },
    transient: (error) => error.transient ?? transientStatus(error),
  };
}

// One account's ingestion: the checkpoint and the conversations in the engine's key-value state.
// rebootstrapAfter (ms): a feed whose last full scan started before then scans in full again (engine/ingestion.js).
export function chatFeed(ctx, { account, owner, teammates, maxCalls = 500, rebootstrapAfter = null }) {
  const { storage, capture, activate } = customerFeed(ctx, 'unipile', account, ctx.store,
    (db) => keyValueStorage(db, `unipile_chats:${account}`, KINDS));
  const feed = createIngestion({
    store: ctx.store, owner: account, adapter: unipileAdapter({ account, owner, teammates, capture, now: ctx.now }),
    request: (url) => unipile(ctx, 'GET', url), storage, since: historyStart(), now: () => +ctx.now(), log: ctx.log, maxCalls, rebootstrapAfter,
  });
  return { ...feed, async sync() { await activate?.(); return feed.sync(); }, evidence: (windows) => storage.evidence(windows) };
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
    out.push({ player: c.playerId, userId: c.userId, account: c.externalId, owner: identityOf(owner), status: c.status, connectedAt: c.connectedAt });
  }
  return out;
}

// When the account's last full read must have started for its chats to be complete (see CATCH_UP_MS): the latest of
// Unipile's last "sync finished" for it, a day ago, and EARLY_CATCH_UP_MS after it was connected once that has passed.
async function fullReadAfter(ctx, { account, connectedAt }) {
  const at = +ctx.now();
  const requested = Date.parse(await ctx.store.getState(fullReadKey(account)) ?? '') || 0;
  const connected = Date.parse(connectedAt ?? '');
  const early = Number.isFinite(connected) && at >= connected + EARLY_CATCH_UP_MS ? connected + EARLY_CATCH_UP_MS : 0;
  return Math.max(requested, at - CATCH_UP_MS, early);
}

// Unipile finished (or restarted) importing a connected player's LinkedIn history: their next pass reads every chat
// in the history window again, and is requested now (else by the next reconcile pass). Repeating it only restarts
// that read.
export async function requestFullRead(ctx, connection) {
  await ctx.store.setState(fullReadKey(connection.externalId), iso(ctx.now()));
  if (!connection.playerId) return;
  try { await ctx.request(`unipile:${connection.playerId}`, { player: connection.playerId }); }
  catch (error) { ctx.log('unipile_full_read_not_requested', { player: connection.playerId, error: error.message }); }
}

// A LinkedIn profile as typed (https://www.linkedin.com/in/ada-l/, linkedin.com/in/ada-l, ada-l) -> its public identifier.
export function publicIdentifierOf(value) {
  const s = String(value ?? '').trim();
  const m = /linkedin\.com\/in\/([^/?#\s]+)/i.exec(s);
  return decodeURIComponent(m ? m[1] : s.replace(/^@/, '').replace(/\/+$/, '')).toLowerCase();
}

const TEAM_KEY = 'unipile_team';
const memberKey = (handle) => `unipile_member:${handle}`;
// The LinkedIn member ids of every player but `me`: from connected accounts (remembered, so a teammate who disconnects
// stays a teammate), and from the LinkedIn profile an admin set on a player, looked up once through Unipile (`via` is
// an account to look it up with) and cached. A lookup that fails is tried again on the next pass.
export async function teamOf(ctx, accounts, { me, via }) {
  const known = JSON.parse(await ctx.store.getState(TEAM_KEY) ?? '{}');
  let changed = false;
  for (const a of accounts) if (a.owner && known[a.player] !== a.owner) { known[a.player] = a.owner; changed = true; }
  if (changed) await ctx.store.setState(TEAM_KEY, JSON.stringify(known));
  const ids = new Set(Object.entries(known).filter(([player]) => player !== me).map(([, id]) => id));
  for (const p of ctx.players()) {
    const handle = p.id !== me && p.identities?.linkedin ? publicIdentifierOf(p.identities.linkedin) : null;
    if (!handle) continue;
    let id = await ctx.store.getState(memberKey(handle));
    if (!id && via) {
      try {
        id = identityOf((await unipile(ctx, 'GET', `/api/v1/users/${path(handle)}?${q({ account_id: via })}`))?.provider_id);
        if (id) await ctx.store.setState(memberKey(handle), id);
      } catch (error) { ctx.log('unipile_profile_unresolved', { player: p.id, profile: handle, error: error.message }); }
    }
    if (id) ids.add(id);
  }
  return [...ids];
}

// Checks each connected Unipile account's live source status on reconcile so a missed account-status webhook cannot
// leave a signed-out LinkedIn session looking connected while /chats serves stale cached history.
async function checkAccountHealth(ctx, accounts) {
  let listed;
  try { listed = await unipile(ctx, 'GET', '/api/v1/accounts?limit=250'); } catch { return; }
  if (!Array.isArray(listed?.items)) return;
  const byId = new Map(listed.items.map((a) => [String(a.id), a]));
  const complete = !listed.cursor;
  for (const a of accounts) {
    const remote = byId.get(String(a.account));
    if (!remote) {
      if (complete) await ctx.markConnection(a.userId, { error: ACCOUNT_STATUS.DELETED }).catch(() => {});
      continue;
    }
    const sources = Array.isArray(remote.sources) ? remote.sources : [];
    const failed = sources.map((s) => ACCOUNT_STATUS[s?.status]).find((e) => typeof e === 'string');
    if (failed) await ctx.markConnection(a.userId, { error: failed }).catch(() => {});
    else if (a.status === 'error' && sources.length && sources.every((s) => ACCOUNT_STATUS[s?.status] === null)) {
      await ctx.markConnection(a.userId, { syncedAt: ctx.now() }).catch(() => {});
    }
  }
}

// The 'unipile' source: 'unipile:scan' (the reconcile pass) fans out to one job per connected player; 'unipile:<player>'
// syncs that player's account and offers its recent conversations to the pipeline. A pending or cooling-down sync
// still offers what was published before, and retries later.
export function unipileSource(ctx, { pipeline = null } = {}) {
  return async (payload = {}) => {
    const accounts = await accountsOf(ctx);
    if (!payload.player) {
      await checkAccountHealth(ctx, accounts);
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
    const teammates = await teamOf(ctx, accounts, { me: mine.player, via: mine.account });
    const feed = chatFeed(ctx, { account: mine.account, owner: mine.owner, teammates, rebootstrapAfter: await fullReadAfter(ctx, mine) });
    const fullReadBefore = (await feed.state()).bootstrappedAt;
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
    // After a full read, every conversation is offered again: a backfilled one is dated before the last pass. Offering
    // is idempotent: a settled candidate never changes, and nothing counts twice. What a full read found from before it
    // started counts on its own day (fullReadAt, engine/weeks.js readAsHistory), not on the day it is scored.
    const fullRead = (await feed.state()).bootstrappedAt !== fullReadBefore;
    const since = last && !fullRead ? iso(Date.parse(last) - OFFER_OVERLAP_MS) : historyStart();
    const { conversations } = await feed.evidence({ conversations: since });
    // Who is a teammate is decided again now: a chat stored before a teammate connected LinkedIn has them as a party.
    const team = new Set(teammates);
    const items = conversations.map((c) => ({
      ...c, player: mine.player,
      participants: (c.participants ?? []).map((p) => (p.role === 'party' && team.has(p.identity) ? { ...p, role: 'player' } : p)),
    }));
    const offer = pipeline ?? createOutreachPipeline({ store: ctx.store, judge: ctx.judge, now: ctx.now, log: ctx.log, wake: ctx.wake });
    const receipt = await offer.offer(items);
    if (!failed) {
      await ctx.store.setState(key, iso(at));
      // Never clear an error status just because /chats answered 200: Unipile keeps serving cached chats after
      // LinkedIn signs the session out. Only an account status update (webhook or live account check) or reconnect clears it.
      if (mine.status !== 'error') await ctx.markConnection(mine.userId, { syncedAt: at }).catch(() => {});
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
