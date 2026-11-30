# Ranked: plan

Ranked turns a team's real work into a season-long game. Merged pull requests, customer outreach, meetings, standups
and posts are screened and scored by an AI judge, players earn LP and ranks, and the team fights monthly raid bosses
that stand for the company's goals. It started inside Marengo's internal app (`marengox/internal`, `internal/app/src/ranked`
and `internal/app/ranked-game`) and is being rebuilt here as a self-hosted product anyone can run for their own company.

License: MIT. Repository: `marengox/ranked-game`.

## Product decisions

| Topic | Decision |
| --- | --- |
| Setup | `docker compose up` with three env vars (`DATABASE_URL`, `APP_URL`, `APP_SECRET`). Everything else is set in the app. |
| Settings storage | Postgres. Typed, validated, versioned settings; every admin change is audited. No config files. |
| Secrets | Stored in Postgres, encrypted with AES-256-GCM under a key derived from `APP_SECRET`. Never sent back to the browser. |
| Sign-in | OAuth (Google, GitHub). A dev login exists only when `APP_URL` is loopback and `RANKED_DEV_LOGIN=1`. |
| Judges | OpenAI and Anthropic, both from the start. Admin picks provider and model per role (relevance gate, impact scorer). |
| Integrations in v1 | All of them: GitHub, Google (Gmail, Calendar, Drive deals), X, LinkedIn, Slack. |
| Judge context | A context system: company brief, uploaded documents, URLs, read-only MCP servers, customer list. |
| Admin | A full admin dashboard: members, players, seasons, goals, rules, connectors, AI keys, context, prompts, branding, audit. |
| Users | A user dashboard to connect their own accounts and see and dispute their scored events. |
| Frontend | React + Vite for the dashboards. The three.js game stays as it is (Vite, vanilla). |
| Art and themes | Kept as they are (pixel and voxel art, haunted, glacier, meadow and volcano themes). |
| Branding | Uploadable: logo, favicon, product name, accent colour. |

## Architecture

```
ranked-game/
  server/            Node (plain node:http, pg). API, OAuth, jobs, scoring engine, connectors, judges
    migrations/      numbered SQL, applied on boot under an advisory lock
    src/
      core/          config, db, crypto, settings, secrets, audit, users, sessions, setup
      auth/          OAuth sign-in (Google, GitHub)
      api/           HTTP routes (setup, auth, me, admin)
      engine/        (phase 2) scoring, LP, ranks, seasons, raids, processing, store
      judges/        (phase 2) openai, anthropic
      connectors/    (phase 4) github, google, x, linkedin, slack; one module each
      context/       (phase 5) brief, documents, urls, mcp
  web/               React + Vite: setup wizard, sign-in, admin dashboard, user dashboard
  game/              (phase 2) the three.js game, copied from internal/app/ranked-game
  docs/              quickstart, configuration, one page per connector, upgrades, backups
  docker-compose.yml app + Postgres
  Dockerfile         one image: built web + game + server
```

One process serves the API, the dashboards (`/admin`, `/me`, `/setup`, `/login`), the game (`/play`) and webhooks.
Background work (syncs, judging, Slack posts) runs in the same process on a Postgres-backed job queue, so there is
nothing to run besides the app and Postgres.

### Env (deploy-time only)

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | `postgres://...`, or `pglite://<dir>` (or `pglite://memory`) for a trial without Postgres |
| `APP_URL` | Public origin, used for OAuth callbacks and webhooks |
| `APP_SECRET` | 32+ characters. Encrypts stored secrets and signs OAuth state. Losing it loses the stored secrets. |
| `PORT`, `HOST` | Optional, default `3000`, `0.0.0.0` |
| `RANKED_DEV_LOGIN` | `1` enables an email-only sign-in, only on a loopback `APP_URL` |

### First run

1. `docker compose up`. Migrations run; the logs print a one-time setup link (`/setup?token=...`, valid 24 h).
2. Setup wizard: company (name, timezone, description) -> sign-in provider (Google or GitHub OAuth client, with the
   exact callback URL shown) -> "Sign in with ... to become admin".
3. The admin lands on the dashboard with a checklist: add an AI key, create a season, invite players, turn on connectors.
4. Recovery: `docker compose exec app npm run setup-link` prints a fresh link; signing in through it makes that user an admin.

## Data model

Phase 1 (core): `settings`, `settings_history`, `secrets`, `users`, `identities`, `invites`, `sessions`,
`setup_tokens`, `audit_log`, `schema_migrations`.

Later phases:

| Table | Purpose |
| --- | --- |
| `players` | A user who plays: lane, display name, active from/until, per-source identities (GitHub login, X handle, ...) |
| `connections` | Per user and provider: encrypted OAuth tokens, scopes, status, last sync, last error |
| `connectors` | Per company connector: enabled, settings, encrypted credentials, health |
| `seasons` | Name, start, end, theme |
| `goals` | Month, title, optional metric, target, direction, status, hit week (raid bosses) |
| `rulesets` | Versioned scoring and ladder settings; events record the ruleset version that scored them |
| `prompts` | Admin overrides of the default prompt templates |
| `context_sources` | Brief, documents (stored text and chunks), URLs, MCP servers; enabled, last refresh |
| `jobs` | Postgres job queue (sync passes, judging, notifications), with retries and locks |
| `assets` | Uploaded branding (logo, favicon) stored in Postgres with a content hash |
| Ranked tables | Ported from `internal/infra/ranked/schema.sql` (30 tables): events, verdicts, ledger, LP history, game state, homes, looks, ... |

## Admin dashboard

| Section | Contents |
| --- | --- |
| Overview | Setup checklist, connector health, last syncs, AI spend this month, recent events |
| Company | Name, description (fed to the judges), timezone, week close, office location (weather) |
| Branding | Upload logo and favicon, product name, accent colour, preview |
| Members | Invite by email, allowed sign-in domains, roles (admin, member), disable, see connected accounts |
| Players | Which members play, lanes, start dates, per-source identities |
| Seasons and goals | Seasons with dates and theme; monthly goals (raid bosses) with optional metric, target, mark as hit |
| Rules | Point values, impact tiers (labels, points, descriptions given to the judge), ladder settings behind "advanced", rule book preview |
| Connectors | Toggle and configure GitHub, Google, X, LinkedIn, Slack: credentials, options, test button, status, errors |
| AI | OpenAI and Anthropic keys; provider and model for the gate and the scorer; effort, concurrency, threshold; spend |
| Judge context | Company brief, documents, URLs, MCP servers; enable, refresh, and a "what would the judge see" preview |
| Prompts | View and override each prompt template; reset to default; diff against default |
| Events | All scored events and verdicts; re-score, override, resolve disputes |
| Audit | Every admin change (who, what, when), never secret values |
| System | Health, jobs, webhooks, version, export |

## User dashboard

- Connected accounts: GitHub, Google, X, LinkedIn, with status, scopes, disconnect.
- Privacy: what each connection reads and stores; which of their sources count.
- My events: scored events with the judge's reasoning; dispute an event (goes to the admins).
- Profile; then the game (`/play`): character, gear, home.

## Connectors

Every connector is one module with the same contract:

```js
export default {
  id: 'github',
  label: 'GitHub',
  company: { settings: schema, secrets: ['appPrivateKey'] },  // admin form, rendered from the schema
  user: { oauth: {} } ?? null,                                 // what a player connects, if anything
  emits: ['pr', 'revert'],                                     // event kinds
  async health(ctx) {},                                        // test button and status page
  async sync(ctx, { since }) {},                               // polling (default)
  async webhook(ctx, req) {},                                  // push, when APP_URL is public
};
```

| Connector | Admin sets up | Each player | Notes |
| --- | --- | --- | --- |
| GitHub | GitHub App (guided creation; org webhooks) or an org token; orgs/repos to watch | Link their GitHub login | Port of `github.js`, `github-intake.js` |
| Google | Their own Google Cloud OAuth client | Grant Gmail and Calendar read | Gmail read is a restricted scope: an "Internal" OAuth app in Google Workspace avoids Google verification. Service account with domain-wide delegation stays as an advanced option (how Marengo runs today). Port of `outreach.js`, `attendance.js`, `watches.js`, `mailbox.js`, `hooks.js` |
| Google Drive deals | Customers folder | none | Port of `customers.js`, generalised |
| X | API credentials | Link handle | X's read API is paid; say so in the UI. Port of `social.js` |
| LinkedIn | App credentials | Connect account | Post access is limited by LinkedIn's API; confirm what is possible before promising it |
| Slack | Bot token, channel, which kinds to post | none | Port of `slack/*`; dry run when unset |

## Judges

- Provider interface: `gate(event, context)` (relevant or not, with confidence) and `score(event, context)` (impact
  tier with reasoning), using structured output on both OpenAI and Anthropic.
- Prompts are templates (`{{company.name}}`, `{{company.description}}`, `{{tiers}}`, `{{context}}`, ...) with defaults
  shipped in the repo and overrides in Postgres.
- Every verdict records provider, model, prompt version and ruleset version, so scoring is reproducible and re-scorable.
- The Codex (ChatGPT login) judge from internal is dropped; its company context moves to the context system.

## Judge context

| Source | What it gives the judge |
| --- | --- |
| Company brief | Free text: what the company does, who its customers are, what counts as impact |
| Documents | Uploaded files (text, markdown, PDF), chunked and searched per event |
| URLs | Pages fetched and refreshed on a schedule |
| MCP servers | Remote read-only MCP servers (URL plus token) queried per event, with a time limit |
| Customer list | Names and domains, from the admin or a connector |

No context, a timeout or an error means the event is judged without it, as in internal today.

## Security

- Sessions: random 256-bit token in an HttpOnly, SameSite=Lax cookie (Secure on https); only its SHA-256 is stored.
- Writes require same-origin (Origin check) on top of SameSite.
- OAuth: state and PKCE verifier in a signed, short-lived cookie.
- Secrets encrypted with the secret's name as associated data; the API only reports "set, last updated".
- Admin actions audited; the last active admin cannot be demoted or disabled.
- Connectors are read-only towards the company's systems; MCP context is read-only.

## Porting from internal

| Internal | Here | Change |
| --- | --- | --- |
| `src/ranked/{scoring,rules,weeks,store,processing,relevance,evidence,enrich,parties,raids,sky,view,live,kick,concurrency,sync,sources}.js` | `server/src/engine/` | Hardcoded `PLAYERS`, zone, season dates, `RULES` read from Postgres |
| `src/ranked/{judge,openai}.js`, `prompts/*` | `server/src/judges/`, `server/prompts/` | Provider interface, templated prompts |
| `src/ranked/{github,github-intake,outreach,attendance,watches,mailbox,hooks,customers,deal-pipeline,counterparty-intake,social}.js`, `slack/*` | `server/src/connectors/` | Connector contract; per-user OAuth for Google |
| `src/ranked/{context,judge-mcp,codex,judge-server}.js` | `server/src/context/` | Replaced by the context system |
| `src/ranked/game/*` | `server/src/game/` | Players from Postgres |
| `src/ranked/demo.js` | `server/src/demo/` | Fictional company and players |
| `ranked-game/` | `game/` | Neutral HUD, uploaded branding, rule book generated from rules, fictional fixtures |
| `infra/ranked/schema.sql` | `server/migrations/` | Own database, no `ranked_v1` schema in GBrain |
| `test/ranked/*` | `server/test/engine/`, ... | Ported alongside |

Not copied: KPI, calendar, dashboard apps; GBrain; Marengo MCP; GCP and OpenClaw infra; internal docs and reports.

## Phases

### Phase 1: foundation
- Workspace (server, web), MIT license, Dockerfile, compose, `.env.example`.
- Config validation, Postgres and PGlite, migrations, settings (typed, versioned), encrypted secrets, audit log.
- Setup token, setup wizard, OAuth sign-in (Google, GitHub), sessions, roles, invites, allowed domains.
- Admin shell (company, sign-in and access, members, audit) and user shell.
- Done when: a clean `docker compose up` -> setup link -> wizard -> OAuth sign-in -> admin dashboard works; server
  tests pass on PGlite; the web app builds.

### Phase 2: engine port
- Copy the engine, store, processing and game API; port the 30-table schema; settings-driven players, seasons, timezone, rules.
- OpenAI and Anthropic judges with templated prompts.
- Copy the game to `game/`, served at `/play`.
- Done when: the ported tests pass; a demo company with seeded events produces boards, LP and ranks.

### Phase 3: admin dashboard
- Players, seasons and goals, rules (with rule book preview), AI keys and models, prompts, events and overrides.
- Done when: an admin can configure a season end to end without touching env or the database.

### Phase 4: connectors (all of them)
- Connector contract and registry; GitHub, Google (Gmail, Calendar, Drive deals), X, LinkedIn, Slack.
- User "connected accounts" page; per-user OAuth; health, status and error views; webhook and polling paths.
- Done when: each connector passes its tests with recorded API fixtures and its test button works against a real account.

### Phase 5: judge context
- Brief, documents, URLs, MCP servers; retrieval per event; the preview tool.
- Done when: the preview shows exactly what the judge receives, and judging works with every source off.

### Phase 6: game and polish
- Game reads players, seasons, rules and branding from the API; uploadable branding; generated rule book.
- Demo mode; docs (quickstart, configuration, per-connector guides, upgrades, backups); CI; published Docker image.
- Done when: someone outside Marengo can go from nothing to a running season with only the docs.

## Risks

- Google restricted scopes (Gmail): verification is avoidable only with an Internal app in Google Workspace;
  non-Workspace companies need verification or the service account path.
- X and LinkedIn API access and pricing change often; connectors must fail soft and explain why.
- AI cost: concurrency limits, per-month spend display, and a gate before the expensive scorer (as today).
- The engine assumes three players and one season in places; porting will surface hidden assumptions.
