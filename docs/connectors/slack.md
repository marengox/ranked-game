# Slack feed

The Slack connector posts the game to one channel: scored work, rank promotions, raid goals and bosses, item unlocks,
a daily recap, the start of each month and each season, and the season's winner. Every message is written in the
voice of the current season's theme (haunted tower, frozen peak, meadow route, volcanic cavern). Only LP is shown,
never points. Nothing is read from Slack, and players connect nothing.

## Set it up

1. Create a Slack app at <https://api.slack.com/apps> ("From scratch") in your workspace.
2. Under **OAuth & Permissions**, add the bot token scope `chat:write`, then **Install to Workspace**. Copy the
   **Bot User OAuth Token** (`xoxb-...`).
3. In Slack, open the channel the feed should post to, invite the bot (`/invite @your-app`), and copy the channel ID
   (channel name > **About** / channel details, at the bottom; it looks like `C0123456789`).
4. In Ranked, go to **Admin > Connectors > Slack**: paste the bot token and the channel ID, choose which kinds of
   message to post, turn the connector on, and press **Send a test message**. **Test** checks the token with Slack's
   `auth.test`.

## Settings

| Setting | Key | What it does |
| --- | --- | --- |
| Bot token (secret) | `connectors.slack.botToken` | `xoxb-...` with `chat:write`. Stored encrypted, never shown again. |
| Channel ID | `connectors.slack.channel` | The channel to post in. The bot must be a member. |
| Kinds of message | `connectors.slack.kinds` | Any of `event`, `promotion`, `goal`, `boss`, `item`, `daily`, `season-start`, `season-end`, `month` (all by default). |
| Dry run | `connectors.slack.dryRun` | Logs each message (`ranked_slack_dry_run`) instead of posting it. |

Without a token or a channel the feed runs dry automatically. A dry run keeps what it would have said in memory
only, so it never writes the feed's tables; when you then configure Slack for real, the feed starts from that moment.

## What it posts

| Kind | When |
| --- | --- |
| `event` | A scored event that paid LP (a PR, an outreach step, a post; a standup penalty says so). More than 8 new events at once become one combined message. |
| `promotion` | A player reaches a new rank on a closed day; an item that rank unlocks rides along. |
| `goal` | A monthly raid goal is beaten. |
| `boss` | Every goal of the month is beaten: the boss falls, with its drops. |
| `item` | An item unlocked outside a promotion or a victory (a burst becomes one message). |
| `daily` | After each day's close (the company's week-close time, in its time zone), if anybody gained LP, was raided or changed rank. |
| `month` | A new month and its boss, with how last month's went. |
| `season-end`, `season-start` | At the close that ends a season: standings, winner, legendary item and who buys dinner; then the new theme and its bosses. |

## How it works

- The first time the feed runs it posts nothing: it records everything that already exists as "already said"
  (`slack_posts.seeded`) and the moment it started (`sync_state` `slack_feed_since`). History is never replayed.
- After each scoring publication the feed detects what is new on the board, plans and formats the messages and
  freezes them in `slack_outbox`, reserving every key a message covers (`slack_outbox_keys`). Scoring never waits
  for Slack.
- A sender posts frozen messages one at a time per channel, about one a second (`slack_channel_leases`), with
  `chat.postMessage`. A rate limit or outage keeps the message and retries with backoff (honouring `Retry-After`).
  If Slack refuses the blocks, the plain-text version is sent instead. A key is recorded only after Slack answered ok.
- Delivery is at least once: a crash between Slack accepting a message and the database recording it can repeat
  that one message (Slack's `client_msg_id` is set to make this rarer).
- Kinds you switch off are recorded as said without posting, so switching them on later does not replay their history.

## Preview the words

`npm run slack:preview -w server` prints every kind of message in every theme, plus the demo company's board, and
writes an HTML mock (`--theme glacier`, `--json` for the raw payloads, `--out <file>`).

## Troubleshooting

| Problem | Fix |
| --- | --- |
| `not_in_channel` | Invite the bot to the channel. |
| `channel_not_found` | Use the channel ID (`C...`), not its name. |
| `invalid_auth`, `token_revoked` | Paste a fresh bot token. |
| `missing_scope` | Add `chat:write` and reinstall the app. |
| Nothing is posted | Check the connector is on, dry run is off, and the kinds you expect are selected. The first pass only seeds. |
