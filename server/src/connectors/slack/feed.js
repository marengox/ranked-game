// The Slack feed. engine/processing.js calls seed/materialize to freeze durable outbox messages after each committed
// score (outbox.js), then a separate drain sends them, one at a time, honouring Retry-After. Delivery is at least once
// (the external-success / DB-ack crash window can duplicate).
//
// postFeed and run are the direct pass (detect, plan, post) used by the dry run, tools and tests; scoring never waits
// for Slack.
import { readBoard } from '../../engine/view.js';
import { detect, fold, contextOf } from './detect.js';
import { formatItem, formatBatch } from './format.js';
import { PgLedger, MemoryLedger } from './ledger.js';
import { createPoster } from './poster.js';
import { createOutbox } from './outbox.js';

// More new events than this at once → one combined message (a first sync after a long outage, a bulk re-judge).
export const MAX_EVENTS_LOOSE = 8;
// A pass says at most this many messages; the rest waits for the next one (about a second per message).
export const MAX_MESSAGES = 25;

const keysOf = (items) => items.flatMap((i) => [i.key, ...(i.absorbs ?? [])]);

// Pure: the new items → the messages to post, in order. Loose events beyond maxEvents become one message at the first
// one's place, and so do loose item unlocks (rewards granted outside a promotion or a victory, e.g. a rule change that
// backfills them): a burst is one message, not a flood.
const BATCHED = ['event', 'item'];
export function plan(fresh, ctx, { maxEvents = MAX_EVENTS_LOOSE } = {}) {
  const items = fold(fresh);
  const groups = Object.fromEntries(BATCHED.map((type) => [type, items.filter((i) => i.type === type)]));
  const out = [];
  const batched = new Set();
  for (const item of items) {
    const group = groups[item.type];
    if (group && group.length > maxEvents) {
      if (batched.has(item.type)) continue;
      batched.add(item.type);
      out.push({ keys: group.flatMap((e) => e.keys), kind: 'batch', build: () => formatBatch(group, ctx) });
    } else out.push({ keys: item.keys, kind: item.type, build: () => formatItem(item, ctx) });
  }
  return out;
}

// kinds: the message kinds to post (config.js); candidates of other kinds are recorded as said without posting.
export async function postFeed({ board, grants = [], ledger, poster, now = new Date(), log = () => {}, kinds = null, maxEvents = MAX_EVENTS_LOOSE, maxMessages = MAX_MESSAGES }) {
  const at = new Date(now);
  const candidates = detect(board, { grants, now: at });
  const all = keysOf(candidates);
  if (!(await ledger.since())) {
    await ledger.record(all, { seeded: true });
    await ledger.start(at);
    log('ranked_slack_seeded', { keys: all.length });
    return { seeded: all.length, posted: 0, failed: 0 };
  }
  const known = await ledger.posted(all);
  const unseen = candidates.filter((c) => !known.has(c.key));
  const off = kinds ? unseen.filter((c) => !kinds.includes(c.type)) : [];
  if (off.length) await ledger.record(off.map((c) => c.key), { seeded: true });
  const fresh = unseen.filter((c) => !off.includes(c));
  const messages = plan(fresh, contextOf(board, { now: at }), { maxEvents });
  let posted = 0, failed = 0, stopped = null;
  for (const message of messages.slice(0, maxMessages)) {
    let payload;
    try { payload = message.build(); } catch (error) { failed += 1; log('ranked_slack_format_failed', { key: message.keys[0], error: error.message }); continue; }
    try {
      let sent;
      try { sent = await poster.post(payload); } catch (error) {
        // This payload is refused (blocks Slack dislikes): say it in plain text instead of never.
        if (error.kind !== 'message') throw error;
        log('ranked_slack_blocks_refused', { key: message.keys[0], error: error.message });
        sent = await poster.post({ text: payload.text });
      }
      await ledger.record(message.keys, { channel: sent.channel, ts: sent.ts });
      posted += 1;
    } catch (error) {
      failed += 1;
      log('ranked_slack_post_failed', { key: message.keys[0], kind: error.kind ?? 'unknown', code: error.code ?? null, error: error.message });
      // A rate limit, an outage or a bad token hits every message behind this one too: stop and try again next pass.
      if (error.kind !== 'message') { stopped = error.message; break; }
    }
  }
  return { posted, failed, pending: Math.max(0, messages.length - posted - failed), ...(stopped ? { stopped } : {}) };
}

// config: a config.js slackConfig() result, or an async function that returns one (read on every pass, so an admin's
// change applies without a restart). null or { off: true }: the feed is off and does nothing.
// Returns the processing seam { needsSeed, seed, materialize, drain, close, wait } plus run() for a direct pass.
export function createFeed({ config, store, game = null, log = () => {}, fetchFn = globalThis.fetch, sleep } = {}) {
  if (!store) return null;
  const read = typeof config === 'function' ? config : async () => config;
  // A dry run remembers what it would have said in memory, across config re-reads, and never touches the feed tables.
  const memory = new MemoryLedger();
  let current = null, closed = false;

  function build(cfg) {
    const poster = createPoster({ token: cfg.token, channel: cfg.channel, dryRun: cfg.dryRun, log, fetchFn, ...(sleep ? { sleep } : {}) });
    const ledger = cfg.dryRun ? memory : new PgLedger(store);
    if (cfg.dryRun) log('ranked_slack_dry_run_mode', { reason: cfg.why });
    const durable = cfg.dryRun ? null : createOutbox({ store, game, poster, plan, channel: cfg.channel, kinds: cfg.kinds, log });
    const direct = async ({ now = new Date() } = {}) => {
      const board = await readBoard(store, now);
      if (board.demo) return { skipped: 'demo data' };
      return postFeed({ board, grants: game ? await game.db.grants() : [], ledger, poster, now, log, kinds: cfg.kinds });
    };
    return {
      ledger, direct,
      seed: durable?.seed ?? direct,
      materialize: durable?.materialize ?? direct,
      drain: durable?.drain ?? (() => Promise.resolve({ posted: 0 })),
      close: durable?.close ?? (() => {}),
      wait: durable?.wait ?? (() => Promise.resolve()),
    };
  }
  async function inner() {
    if (closed) return null;
    const cfg = await read();
    if (!cfg || cfg.off) {
      if (current) { current.feed.close(); current = null; }
      return null;
    }
    const sig = JSON.stringify([cfg.token, cfg.channel, cfg.dryRun, cfg.kinds]);
    if (current?.sig !== sig) {
      current?.feed.close();
      current = { sig, cfg, feed: build(cfg) };
    }
    return current.feed;
  }
  return {
    config: async () => (await inner(), current?.cfg ?? null),
    needsSeed: async () => { const feed = await inner(); return feed ? !(await feed.ledger.since()) : false; },
    seed: async (options) => (await inner())?.seed(options) ?? { off: true },
    materialize: async (options) => (await inner())?.materialize(options) ?? { off: true },
    drain: async (options) => (await inner())?.drain(options) ?? { posted: 0 },
    close() { closed = true; current?.feed.close(); },
    wait: () => current?.feed.wait() ?? Promise.resolve(),
    // A direct pass. Never throws: a feed that cannot read the board or reach Slack is logged and tried again next pass.
    async run({ now = new Date() } = {}) {
      try {
        const feed = await inner();
        if (!feed) return { off: true };
        return await feed.direct({ now });
      } catch (error) {
        log('ranked_slack_feed_failed', { error: error.message });
        return { posted: 0, failed: 1, stopped: error.message };
      }
    },
  };
}
