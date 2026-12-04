# LinkedIn connector

Scores your players' own LinkedIn posts. Each player connects their LinkedIn account (OAuth); their posts are read
with their own token, screened by the AI judge, and relevant posts score as `social` events.

This connector reads posts only. LinkedIn direct messages are scored as outreach by a separate connector,
[LinkedIn messages (Unipile)](unipile.md).

> **LinkedIn restricts reading posts.** There is no open API to read a member's own posts. Pick the mode your app is
> approved for. Without an approval, players can connect but every read fails with `permission_blocked`.

| Mode | API | Scopes asked | Who can use it | Limits |
| --- | --- | --- | --- | --- |
| `posts` (default) | [Posts API](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api), Retrieve Posts by Author | `openid profile r_member_social` | Apps LinkedIn has approved for `r_member_social` ("restricted, available to approved users only"). `w_member_social` (Share on LinkedIn) is not enough. | Needs a supported API version (below). |
| `portability` | [Member Data Portability](https://learn.microsoft.com/en-us/linkedin/dma/member-data-portability/member-data-portability-3rd-party/), [member changelog](https://learn.microsoft.com/en-us/linkedin/dma/member-data-portability/shared/member-changelog-api) | `r_dma_portability_3rd_party` | Businesses whose app LinkedIn approves for this product (company page verification and business verification). **Only members in the European Economic Area can consent.** | LinkedIn records activity only from the member's consent and keeps 28 days, so a player whose posts are not read for 28 days loses them. |

What is not possible: reading posts with the self-serve products alone (Sign In with LinkedIn, Share on LinkedIn), or
reading posts of company pages as a player's own work. Company pages are never scored.

## Set up (admin)

1. Create an app at [LinkedIn Developers](https://www.linkedin.com/developers/apps) (it needs a LinkedIn company page).
2. Request the product for your mode: **Sign In with LinkedIn using OpenID Connect** plus approved
   `r_member_social` access (posts mode), or **Member Data Portability API (3rd Party)** (portability mode).
3. On the app's **Auth** tab, add the callback URL shown on **Admin > Connectors > LinkedIn**
   (`<APP_URL>/connect/linkedin/callback`) as an authorized redirect URL.
4. In Ranked, fill in the settings below, turn the connector on and press **Test** (it checks the configuration;
   reading needs a connected player).

| Setting | Default | Meaning |
| --- | --- | --- |
| API | `posts` | The mode (table above). Players reconnect after a change: the scopes differ. |
| Posts API version (YYYYMM) | empty | The `Linkedin-Version` header for the Posts API, e.g. a recent month. LinkedIn supports each version for about a year; required in `posts` mode. Portability always uses `202312`, the version LinkedIn documents for it. |
| App client ID | | From the app's Auth tab. |
| App client secret (secret) | | From the app's Auth tab. Stored encrypted. |
| Request timeout (ms) | 15000 | How long one request may take. |

## Each player

On their dashboard (**Connected accounts > LinkedIn > Connect**) a player signs in to LinkedIn and grants the scopes.
Ranked stores the token encrypted and the member id (`urn:li:person:...`). Access tokens last about 60 days; LinkedIn
issues refresh tokens only to some approved apps, so players may have to reconnect when the token expires (their
dashboard then shows the error). Disconnecting stops reading at once; reconnecting starts counting from that moment.

## What counts

- Original posts published by the member (with their text, or an article title). Not counted: reshares without
  commentary, drafts, comments, reactions, posts as a company page, deleted posts, and anything posted before the
  account was connected (connecting never imports history).
- Judging, points, the daily cap and cross-posting rules are shared with X: see [x.md](x.md#what-counts).

## Statuses

Same as X: `ready`, `configuration_blocked` (no API version, or a connection without a member id: reconnect),
`permission_blocked` (403: app not approved for the scope, member outside the EEA in portability mode, or an expired
or revoked token: reconnect), and temporary ones (`rate_limited`, `timeout`, `network_error`, `upstream_error`,
`invalid_response`). Errors never move the checkpoint.

## How it reads

- `posts`: `GET /rest/posts?q=author&author=<person URN>&sortBy=CREATED` with `X-Restli-Protocol-Version: 2.0.0`,
  newest first, until it reaches two days before the last checkpoint. The member id comes from `GET /v2/userinfo`.
- `portability`: `GET /rest/memberChangeLogs?q=memberAndApplication&startTime=<last processedAt>`, keeping records with
  `resourceName` `ugcPosts` and `method` `CREATE` owned by the member. The member id comes from
  `GET /rest/memberAuthorizations?q=memberAndApplication`.

Source key prefix: `linkedin` (`linkedin:scan` on each reconcile pass). State lives in `sync_state`
(`social:v1:<player>`, shared with X).
