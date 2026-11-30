// The Slack feed: posts the game's news (scored work, promotions, raid goals and bosses, item unlocks, the daily recap,
// seasons and months) to one channel, in the season theme's voice. Company-level only: a bot token, a channel, the kinds
// to post and a dry run. Nothing for players to connect, nothing read from Slack. Contract: connectors/README.md.
import { SETTINGS, SECRETS, KINDS, slackConfig } from './config.js';
import { createFeed } from './feed.js';
import { createPoster, slackAuth } from './poster.js';
import { formatTest } from './format.js';
import { seasonTheme } from './detect.js';
import { dayOf, seasonOf } from '../../engine/weeks.js';
import { PgGameStore } from '../../game/pg-store.js';

// ctx.settings / ctx.secrets (short names) -> the feed's config.
export function configOf(ctx) {
  const s = ctx.settings ?? {};
  return slackConfig({ token: ctx.secrets?.botToken ?? '', channel: s.channel ?? '', dryRun: s.dryRun === true, kinds: s.kinds ?? KINDS });
}

const nowOf = (ctx) => new Date(ctx.now ? ctx.now() : Date.now());
const themeNow = (ctx) => {
  const day = dayOf(nowOf(ctx));
  return seasonTheme(seasonOf(day) ?? { start: day });
};

async function queueOf(db) {
  const { rows } = await db.query(`SELECT count(*) FILTER (WHERE sent_at IS NULL)::int AS pending,
    max(attempts) FILTER (WHERE sent_at IS NULL)::int AS attempts, max(sent_at) AS last_sent FROM slack_outbox`);
  return rows[0] ?? { pending: 0, attempts: 0, last_sent: null };
}

export default {
  id: 'slack',
  label: 'Slack',
  description: 'Posts the game to a channel: scored work, promotions, raids, the daily recap and seasons, in the season theme\'s voice.',
  docsUrl: 'docs/connectors/slack.md',
  company: { settings: SETTINGS, secrets: SECRETS },
  user: null,
  emits: [],
  sources: () => ({}),
  reconcile: () => [],

  // The processing loop's publication feed. Without a token or channel it runs dry (logs only).
  feed(ctx) {
    return createFeed({
      config: () => configOf(ctx),
      store: ctx.store,
      game: ctx.store ? { db: new PgGameStore(ctx.store) } : null,
      log: ctx.log ?? (() => {}),
      fetchFn: ctx.fetch ?? globalThis.fetch,
    });
  },

  actions: {
    sendTest: {
      label: 'Send a test message',
      // Posts even when the feed is in dry run: it checks the token, the scope and the channel.
      async run(ctx) {
        const cfg = configOf(ctx);
        if (!cfg.token || !cfg.channel) return { ok: false, detail: !cfg.token ? 'Set the bot token first.' : 'Set the channel first.' };
        const poster = createPoster({ token: cfg.token, channel: cfg.channel, fetchFn: ctx.fetch ?? globalThis.fetch, minIntervalMs: 0 });
        try {
          const sent = await poster.post(formatTest({ theme: themeNow(ctx), product: ctx.productName ?? 'Ranked' }));
          return { ok: true, detail: `Posted to ${sent.channel}.`, channel: sent.channel, ts: sent.ts };
        } catch (error) {
          const hint = { not_in_channel: ' Invite the bot to the channel.', channel_not_found: ' Check the channel ID.', invalid_auth: ' Check the bot token.', missing_scope: ' The app needs the chat:write scope.' }[error.code] ?? '';
          return { ok: false, detail: `${error.message}.${hint}`, code: error.code ?? null };
        }
      },
    },
  },

  async health(ctx) {
    const cfg = configOf(ctx);
    const queue = ctx.db ? await queueOf(ctx.db).catch(() => null) : null;
    const extra = queue?.pending ? ` ${queue.pending} message${queue.pending === 1 ? '' : 's'} waiting to be sent.` : '';
    if (!cfg.token) return { ok: false, detail: 'No bot token: the feed runs dry and only logs what it would post.' };
    const auth = await slackAuth({ token: cfg.token, fetchFn: ctx.fetch ?? globalThis.fetch });
    if (!auth.ok) return { ok: false, detail: `Slack refused the token: ${auth.error}.${extra}` };
    const who = `Bot ${auth.user ?? '?'} in ${auth.team ?? '?'}`;
    if (!cfg.channel) return { ok: false, detail: `${who}; no channel set, so the feed runs dry.` };
    return { ok: true, detail: `${who}; posting to ${cfg.channel}${cfg.dryRun ? ' (dry run: logging only)' : ''}.${extra}` };
  },
};
