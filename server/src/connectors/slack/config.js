// The Slack feed's company configuration: a bot token (secret), the channel to post in, which kinds of message to post,
// and a dry run. There is nothing for players to connect. With no token or no channel the feed runs dry: it logs what it
// would say and never touches Slack or the feed tables.
import { validators } from '../../core/settings.js';

// Message kinds the feed can post (detect.js item types). A burst of events or item unlocks becomes one combined
// message; it follows the switch of the kind it combines.
export const KINDS = Object.freeze(['event', 'promotion', 'goal', 'boss', 'item', 'daily', 'season-start', 'season-end', 'month']);
export const KIND_LABELS = Object.freeze({
  event: 'Scored work (PRs, outreach, posts)', promotion: 'Rank promotions', goal: 'Raid goals beaten', boss: 'Raid boss defeated',
  item: 'Items unlocked', daily: 'Daily recap', 'season-start': 'Season start', 'season-end': 'Season end and winner', month: 'New month, new boss',
});

const CHANNEL = /^[CGD][A-Z0-9]{6,20}$/;
const channel = (v) => (typeof v === 'string' && (v === '' || CHANNEL.test(v)) ? null : 'must be a Slack channel ID such as C0123456789 (channel details, at the bottom)');
const bool = (v) => (typeof v === 'boolean' ? null : 'must be true or false');

// Short names: the framework registers them as connectors.slack.<name> (connectors/README.md).
export const SETTINGS = {
  channel: { default: '', validate: channel, label: 'Channel ID to post in', input: 'text', placeholder: 'C0123456789', help: 'Invite the bot to the channel first (/invite @your-bot).' },
  kinds: { default: [...KINDS], validate: validators.listOf((k) => KINDS.includes(k), KINDS.length), label: 'Kinds of message to post', input: 'list', options: KINDS.map((value) => ({ value, label: KIND_LABELS[value] })) },
  dryRun: { default: false, validate: bool, label: 'Dry run: log the messages instead of posting them', input: 'boolean' },
};
export const SECRETS = {
  botToken: { label: 'Bot token', help: 'xoxb-..., from a Slack app with the chat:write scope' },
};

// { token, channel, dryRun, kinds } from settings and the secret -> what the feed runs with. why: the reason it is dry.
export function slackConfig({ token = '', channel = '', dryRun = false, kinds = KINDS } = {}) {
  const t = String(token ?? '').trim();
  const c = String(channel ?? '').trim();
  const asked = dryRun === true;
  const dry = asked || !t || !c;
  const why = asked ? 'dry run is on' : !t ? 'no bot token' : !c ? 'no channel' : null;
  return { token: t, channel: c, dryRun: dry, why, kinds: (Array.isArray(kinds) ? kinds : KINDS).filter((k) => KINDS.includes(k)) };
}
