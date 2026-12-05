# Configuration

## Deployment environment

The server reads these values at startup. Recreate the app container to apply environment changes.
The stock Compose file passes only `DATABASE_URL`, `APP_URL` and `APP_SECRET` to the app.

| Variable | Meaning |
| --- | --- |
| `DATABASE_URL` | Required. Use `postgres://` or `postgresql://` for production. Compose constructs this using user/database `ranked`, host `db` and `POSTGRES_PASSWORD` from `.env`. |
| `APP_URL` | Public HTTP(S) origin for links, cookies and OAuth callbacks. Defaults to `http://localhost:3000` outside Compose. Use HTTPS behind your production reverse proxy. |
| `APP_SECRET` | Required, at least 32 characters. Use `scripts/init-env.sh` or generate with `openssl rand -hex 32`. The app derives encryption and signing keys from it. Keep it stable across upgrades and restores. |
| `PORT` | Server listening port; defaults to `3000`. In the supplied Compose file, `PORT` in `.env` changes only the published host port; the app still listens on container port 3000. |
| `HOST` | Listening address; defaults to `127.0.0.1` with development sign-in and `0.0.0.0` otherwise. |
| `RANKED_DEV_LOGIN` | `1` enables sign-in by email without OAuth; off by default. Refused unless both `APP_URL` and the listener (`HOST`) are loopback. Never publish a server with this enabled. |
| `PG_POOL_MAX` | Maximum Postgres connections per app instance; defaults to `25`. |
| `LIVE_MAX_CLIENTS` | Maximum concurrent SSE viewers per app instance; defaults to `2048`. |
| `PROCESSING_CONCURRENCY` | Maximum concurrent background ingestion/judging jobs claimed per app instance; defaults to `32`. |

Production Compose stores Postgres 17 data in the `db` volume. A local trial uses embedded Postgres (PGlite)
instead: `pglite://<dir>` persists files relative to the server process, or use an absolute directory.
`pglite://memory` is discarded on exit. Don't share a PGlite directory between concurrent processes.

## Admin dashboard

Other settings live in the database rather than `.env`. OAuth client secrets, provider keys and connector
credentials are encrypted using AES-256-GCM with a key derived from `APP_SECRET`. Losing that secret means
even a valid database backup cannot recover those credentials; see [Backups](backups.md).

- **Company / Sign-in & access / Members / Players**: set the time zone and description, configure sign-in,
  invite members or allow email domains, and link participants to the player records that receive credit.
  To switch sign-in providers, save the replacement client ID and secret and enable it before disabling the old
  provider. Test the replacement in a separate browser session; a successful save doesn't verify upstream credentials.
- **AI providers**: save and test an OpenAI or Anthropic key. Choose a provider and model ID per role:
  relevance gate (should this count? For pipeline stages it is the only call: their points are fixed), impact scorer
  (which tier, for PRs, commits and social posts?), and judge (e.g. PR sizing). Check that the key
  has access to each chosen model. Adjust reasoning effort, concurrency (enforced globally across replicas via Postgres leases) and the gate threshold here; review
  monthly usage here too. Use **Prompts** for prompt text and [Judge context](judge-context.md) for company briefs,
  customers, documents, public pages or allowlisted MCP tools that should inform a ruling.
- **Rules / Seasons & goals**: set the pipeline points table, impact tiers and other points, preview the rule book,
  schedule non-overlapping seasons and define monthly raid goals. A season includes at least one weekly close in the company time zone.
- **Connectors**: configure sources and follow their account-linking instructions:
  [GitHub](connectors/github.md) for code, [Google](connectors/google.md) for outreach, attendance and PTO,
  [X](connectors/x.md) and [LinkedIn](connectors/linkedin.md) for social posts, and
  [LinkedIn messages](connectors/unipile.md), where players link LinkedIn through Unipile (a paid third-party service
  that holds their LinkedIn sessions). The [Slack feed](connectors/slack.md)
  publishes updates to a channel. Sign-in OAuth and source authorizations are separate.
- **Branding**: choose the product name and accent colour, and upload a logo and favicon. Uploaded assets live
  in the database; no image rebuild is needed.

## Read-only API tokens

In **Admin → System → API tokens**, create a named token with only the scopes the integration needs. Copy it
at creation: only its hash is stored. The four scopes are `standings`, `prs`, `board` and `events`, each granting
GET access to its matching `/api/v1` endpoint. For a token with the `standings` scope:

```sh
curl -fsS -H "Authorization: Bearer $RANKED_TOKEN" "$APP_URL/api/v1/standings"
```

Set the two shell variables from your own token and public origin. Revoke unused or compromised tokens in **System**.
Every endpoint, its fields and its errors: [Read API](api.md).
