# Read API (`/api/v1`)

A read-only JSON API for bots, chat agents and scripts: the weekly standings, pull requests with the judge's ruling,
the whole board, scored events and, with a separate permission, private meeting context. Every request needs a named API token; session cookies do not open it.

## Tokens and the header

Create a token in **Admin → System → API tokens** with only the scopes the integration needs. It is shown once, at
creation; only its hash is stored. Revoke it there when it is no longer used.

Send it as a bearer token, in exactly one `Authorization` header:

```
Authorization: Bearer rk_...
```

No other header is accepted (the original app's `x-ranked-read-token` is not). The examples below use two shell
variables: `APP_URL`, the app's public origin (or its address on a private network, such as `http://ranked:3000`), and
`RANKED_TOKEN`.

| Scope | Endpoint |
| --- | --- |
| `standings` | `GET /api/v1/standings` |
| `prs` | `GET /api/v1/prs` |
| `board` | `GET /api/v1/board` |
| `events` | `GET /api/v1/events` |
| `meeting-context` | `POST /api/v1/meeting-context` (private message excerpts) |

## Errors

Errors are JSON, `{"error": {"code", "message", ...}}`:

| Status | `error.code` | When |
| --- | --- | --- |
| 400 | `invalid` | A malformed question; `error.fields` says what was wrong (for example `Give exactly one of post, pr, search or player`) |
| 401 | `token_required` | No `Authorization: Bearer rk_...` header, a malformed one, or more than one |
| 401 | `token_invalid` | The token is unknown or revoked |
| 403 | `scope_missing` | The token lacks the endpoint's scope |

## `GET /api/v1/standings`

The last closed week's standings, its highlights and this month's raid: what a weekly standings post needs. It has the
same fields as the original app's agent summary (`GET /ranked/api/agent/standings`), plus `awayDays` and `placing`.

```sh
curl -fsS -H "Authorization: Bearer $RANKED_TOKEN" "$APP_URL/api/v1/standings"
```

```json
{
  "season": "Season 1",
  "week": "2026-12-04",
  "weekNumber": 5,
  "totalWeeks": 13,
  "weeksLeft": 8,
  "standings": [
    { "name": "Ben", "place": 1, "rank": "Silver", "lp": 212, "weekChange": 34, "weekPoints": 20, "excused": false, "awayDays": 0, "placing": false },
    { "name": "Ada", "place": 2, "rank": "Bronze", "lp": 140, "weekChange": -6, "weekPoints": 9, "excused": false, "awayDays": 0, "placing": false },
    { "name": "Cleo", "place": 3, "rank": "Bronze", "lp": 118, "weekChange": 0, "weekPoints": 0, "excused": false, "awayDays": 0, "placing": false }
  ],
  "bestWeek": { "name": "Ben", "points": 20 },
  "highlights": {
    "biggestPr": { "player": "Ben", "title": "Add billing", "size": "L", "url": "https://github.com/northwind/app/pull/7", "summary": "Billing" },
    "deals": ["acme.com"]
  },
  "raid": { "beaten": 1, "total": 2, "reward": 110, "goals": [{ "goal": "Ship the beta", "state": "beaten", "value": null, "target": null }] },
  "url": "https://ranked.example.com/play/"
}
```

| Field | Meaning |
| --- | --- |
| `season` | The current season's name |
| `week` | The last closed week of this season, named by its close day (`YYYY-MM-DD`); `null` before the season's first close. A post should say nothing then. |
| `weekNumber`, `totalWeeks`, `weeksLeft` | That week's number in the season (0 before the first close), the season's weeks, and the weeks still to close |
| `standings[]` | Every player, by place (LP, ties by best week). `rank`: rank name. `lp`: LP now, rounded. `weekChange`: LP change over the closed week, signed. `weekPoints`: that week's points. Both are `null` before the first close. |
| `standings[].excused`, `standings[].awayDays` | Retained for compatibility; always `false` and `0`, respectively. |
| `standings[].placing` | `true` while the player is still in placement (the season's first days, or a new player's) |
| `bestWeek` | The most points that week, or `null` |
| `highlights.biggestPr` | The week's highest-scoring PR (`size`: S, M or L), or `null`; `highlights.deals`: prospects whose deal counted that week |
| `raid` | This month's raid bosses (`beaten` of `total`, `reward` LP each, the goals), or `null` when the month has none |
| `url` | The game: `APP_URL/play/` |

## `GET /api/v1/prs`

Pull requests with the judge's ruling and reasoning. Ask exactly one question:

```sh
curl -fsS -H "Authorization: Bearer $RANKED_TOKEN" "$APP_URL/api/v1/prs?pr=northwind/app%237"           # one PR (owner/repo#n or a PR link)
curl -fsS -H "Authorization: Bearer $RANKED_TOKEN" "$APP_URL/api/v1/prs?search=billing"                 # title words, 10 newest
curl -fsS -H "Authorization: Bearer $RANKED_TOKEN" "$APP_URL/api/v1/prs?player=ben&week=2026-12-02"     # a player's PRs that week (any date in it; default this week)
curl -fsS -H "Authorization: Bearer $RANKED_TOKEN" "$APP_URL/api/v1/prs?post=1764000000.000100"         # the PRs a Slack feed message was about
```

Answer: `{ "prs": [...] }`, plus `week` for a player question and `post: { found, otherItems }` for a post question. Each
PR: `ref`, `title`, `url`, `player`, `mergedAt`, `status` (`judged`, `waiting-for-judge`, `waiting-for-score`,
`judge-failed` or `reverted`), `size`, `tier`, `tierLabel`, `points`, `rationale` (the judge's reasoning), `shipped`,
`isRevert`, and `judgeSize` with `overrideReason` when an admin corrected the size.

## `GET /api/v1/board`

The whole board as the game reads it: the season and its weeks, every player with their days, weeks and 50 most
recent events, the open week's items, the raid bosses and past seasons.

```sh
curl -fsS -H "Authorization: Bearer $RANKED_TOKEN" "$APP_URL/api/v1/board"
```

## `GET /api/v1/events`

Scored events, newest first, a page at a time, with optional filters: `player` (an id), `kind` (`pr`, `outreach`,
`social`, `attendance`, ...), `week` (a close day) and `offset` (from the previous page's `nextOffset`).

```sh
curl -fsS -H "Authorization: Bearer $RANKED_TOKEN" "$APP_URL/api/v1/events?week=2026-12-04"
```

Answer: `{ "events": [{ kind, ref, player, title, url, at, week, points, tier, rationale }], "nextOffset" }`
(`nextOffset` is `null` on the last page).

## `POST /api/v1/meeting-context`

**Private, installation-wide access.** A token with `meeting-context` can request excerpts for any active player.
Ranked does not check a calendar booking. Only grant this permission to a trusted server that takes owner and guests
from the meeting, never from an arbitrary user query. Tell players before enabling it. Keep the token, request and
response out of logs and shared meeting notes. Revoke the token to stop access; this does not erase copies already sent.

In **Admin → System → API tokens**, create a dedicated token with only `meeting-context` checked (uncheck `standings`).
Existing tokens, including `board`, do not grant this permission. Send JSON in the body, not in the URL:

```sh
curl -fsS -H "Authorization: Bearer $RANKED_TOKEN" -H 'Content-Type: application/json' \
  --data '{"owner":"ada@northwind.example","guests":[{"email":"pat@acme.example","name":"Pat Lee"}],"before":"2026-12-04T12:00:00Z"}' \
  "$APP_URL/api/v1/meeting-context"
```

```json
{"messages":[{"channel":"linkedin","guest":"pat@acme.example","at":"2026-12-01T10:00:00.000Z","from":"owner","text":"Could we discuss your launch plans?"}]}
```

- `owner` must uniquely identify an active player by verified sign-in or connected Google email. Only enabled
  connectors and the owner's own accounts are considered. Gmail requires the exact mailbox, connected with Gmail
  read permission or currently assigned to the player by domain-wide delegation. LinkedIn requires a connected
  Unipile account with a known member ID.
- Only published, cached exchanges with one visible outside guest are read. No live provider request, group chats,
  flagged automation, attachments or scoring records. Gmail matches the exact guest address, not its domain, and
  excludes known teammate addresses, including verified aliases. It checks From, To and Cc and skips the whole
  thread if a Bcc header was recorded. Older cached threads lack that flag, and incoming mail usually hides Bcc:
  two visible participants do not guarantee nobody else received a copy.
- LinkedIn has no verified email link. It requires a unique full `name` on both sides, ignoring case, spacing and
  common trailing credentials such as `P.E.`. Namesakes outside the cache can still be mistaken for each other.
  Omit the name to request email only.
- `before` is an exclusive ISO timestamp with a time zone. Up to 12 excerpts, each up to 500 characters, are
  returned oldest first, prioritizing the latest messages and openers. Lines with common credential labels are
  dropped before clipping, but the remaining text may still be sensitive. `channel` is `linkedin` or `email`;
  `from` is `owner` or `guest`. Missing or ambiguous matches contribute nothing. No matches: `{"messages":[]}`.

## Moving from the original app

| Original app | Here |
| --- | --- |
| `GET /ranked/api/agent/standings` | `GET /api/v1/standings` (scope `standings`), same fields |
| `GET /ranked/api/agent/prs?...` | `GET /api/v1/prs?...` (scope `prs`), same questions and fields |
| `x-ranked-read-token: <token>` | `Authorization: Bearer rk_...` |
| 400 `{"ok": false, "error": "<message>"}` | 400 `{"error": {"code": "invalid", "message", "fields": {"query": "<message>"}}}` |
