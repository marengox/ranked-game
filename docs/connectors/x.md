# X connector

Scores your players' own posts on X. Each player links their X handle; the company's X developer app reads their
posts, the AI judge decides whether each one is relevant to the company, and relevant posts score as `social` events.

> **X's read API is paid.** Reading user timelines needs an X developer app with paid read access (pay-per-use
> credits or a paid plan; the free tier cannot read timelines). Every pass costs API usage: one timeline read per
> linked player (plus a handle lookup once a week). Check X's current pricing at
> [docs.x.com](https://docs.x.com/x-api/getting-started/about-x-api) before turning it on.

## Set up (admin)

1. Create a project and app at the [X developer console](https://console.x.com) and give it read access.
2. Copy the app's **Bearer token** (Keys and tokens).
3. In Ranked, open **Admin > Connectors > X**, paste the token into **App bearer token**, turn the connector on and press
   **Test**. The test looks up one handle, so it confirms the token works and the account can read.

| Setting | Default | Meaning |
| --- | --- | --- |
| App bearer token (secret) | | The app-only bearer token. Stored encrypted; never shown again. |
| Request timeout (ms) | 15000 | How long one X API request may take. |

## Each player

On their dashboard (**Connected accounts > X**) a player enters their handle (`@ada`). Admins see it on the player.
Nothing is posted to X and no access to the player's account is requested: only public posts of that handle are read.

## What counts

- Original posts by the linked account, including the player's own threads (a self-thread is one event), posts with
  images or charts, and quote posts with their own commentary.
- Not counted: reposts, bare quote posts, replies to other people, and anything posted before the handle was linked
  (linking never imports history). Changing the handle starts again from that moment.
- The AI judge screens every post (relevance gate) and scores it on the impact scale. Points are bucketed by the
  rules in **Admin > Rules** (`social`): a relevant post is worth `post` (3 by default), a substantial launch or
  backing announcement `launch` (5), a major evidenced launch or demo `substantial` (8).
- At most `dailyCap` (2 by default) social posts score per player per company day, across X and LinkedIn together,
  oldest first. The company day turns at the week-close time.
- The same content posted on X and LinkedIn scores once (exact text match after normalising links and case).
- Without an AI key nothing is scored; posts wait until a judge is available.

## Statuses

The admin page and the player's dashboard show the source status of each player:

| Status | Meaning | Fix |
| --- | --- | --- |
| `ready` | Read up to the last pass. | |
| `configuration_blocked` | No bearer token. | Set the token. |
| `permission_blocked` | 401/402/403: the token is wrong, or the account has no paid read access or credits left. | Check the app's plan and token. |
| `identity_unknown` | X has no account with that handle. | The player fixes their handle. |
| `rate_limited`, `timeout`, `network_error`, `upstream_error`, `invalid_response` | Temporary; retried on the next pass. | |
| `history_blocked` | More than 3200 posts in the read window, so completeness cannot be proven. | Rare (over 3200 posts in about a week); it clears once the window holds fewer. |

Errors never move the checkpoint, so nothing is skipped: the next successful pass reads the same window again.

## How it reads

`GET /2/users/by/username/:handle` (cached for a week) and `GET /2/users/:id/tweets` with `exclude=retweets`, from the
last checkpoint minus seven days (to see thread roots) to now, following every page. Source key prefix: `x`
(`x:scan` on each reconcile pass). State lives in `sync_state` (`social:v1:<player>`, shared with LinkedIn, and
`connector:x:handles`).
