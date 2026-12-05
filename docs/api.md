# Read API (`/api/v1`)

A read-only JSON API for bots, chat agents and scripts: the weekly standings, pull requests with the judge's ruling,
the whole board, and scored events. Every request needs a named API token; session cookies do not open it.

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

## Errors

Errors are JSON, `{"error": {"code", "message", ...}}`:

| Status | `error.code` | When |
| --- | --- | --- |
| 400 | `invalid` | A malformed question; `error.fields.query` says what was wrong (for example `Give exactly one of post, pr, search or player`) |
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
    { "name": "Ada", "place": 2, "rank": "Bronze", "lp": 140, "weekChange": -6, "weekPoints": 9, "excused": false, "awayDays": 1, "placing": false },
    { "name": "Cleo", "place": 3, "rank": "Bronze", "lp": 118, "weekChange": 0, "weekPoints": 0, "excused": true, "awayDays": 7, "placing": false }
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
| `standings[].excused` | `true` when the player was on PTO every weekday (Monday to Friday) of the closed week; `awayDays` counts its PTO game days (0 to 7) |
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

## Moving from the original app

| Original app | Here |
| --- | --- |
| `GET /ranked/api/agent/standings` | `GET /api/v1/standings` (scope `standings`), same fields |
| `GET /ranked/api/agent/prs?...` | `GET /api/v1/prs?...` (scope `prs`), same questions and fields |
| `x-ranked-read-token: <token>` | `Authorization: Bearer rk_...` |
| 400 `{"ok": false, "error": "<message>"}` | 400 `{"error": {"code": "invalid", "message", "fields": {"query": "<message>"}}}` |
