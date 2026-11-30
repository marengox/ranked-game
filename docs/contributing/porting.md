# Porting conventions

How code moves from the original internal app into this repository. Every contributor (human or agent) follows this.

## Source

The original lives in a private checkout at `/work/repo/internal` (read-only for porting):

| Original | What it is |
| --- | --- |
| `internal/app/src/ranked/` | The engine: store, scoring, rules, weeks, processing, judges, intake, connectors, Slack, game API |
| `internal/app/src/ranked/prompts/` | Judge prompts |
| `internal/app/ranked-game/` | The three.js game (Vite) |
| `internal/app/test/ranked/` | Backend tests |
| `infra/ranked/schema.sql` | The 30-table schema (Postgres schema `ranked_v1`) |
| `docs/ranked*.md` | Design notes (read for intent; do not copy) |
| `internal/app/src/kpi/jobs.js`, `kpi/google.js`, `calendar/google.js` | Small helpers the engine imports |

Never edit anything under `/work/repo`. Copy, then generalise.

## Nothing company-specific

- No company, people, emails, GitHub logins, Slack channel ids, domains, customer names or internal URLs. Use the
  fictional demo company **Northwind Labs** (`northwind.example`) with players **Ada**, **Ben**, **Cleo** and **Dev**.
- `sh scripts/check-clean.sh` must pass (CI runs it).
- Anything that was hardcoded for one company becomes data: a setting, a table row, or a prompt template variable.

## Server layout

```
server/src/core/        foundation (config, db, crypto, settings, secrets, audit, users, sessions, setup)
server/src/engine/      rules, seasons and weeks, scoring, LP and ranks, raids, store, processing, view/board
server/src/game/        game API (actions, loadout, portraits, homes); shared game rules live in game/shared/
server/src/judges/      provider interface, openai.js, anthropic.js, prompt templates and rendering
server/src/connectors/  one folder per connector + registry.js + the contract in README.md
server/src/context/     judge context sources
server/src/jobs/        Postgres-backed job queue and scheduler
server/src/api/         HTTP routes; add each module's array to api/index.js
server/prompts/         default prompt templates (*.md)
server/migrations/      NNN_name.sql
```

- Plain `node:http`, `pg`, no web framework. ES modules. Node 20.19+ locally, Node 24 in Docker and CI: do not use
  APIs newer than Node 20.
- No new runtime dependency without a reason written in the PR. Prefer `fetch` over SDKs (OpenAI, Anthropic, Google,
  GitHub, Slack, X and LinkedIn are all plain HTTPS + JSON).
- Settings: register keys in the owning module with `registerSettings()` (`core/settings.js`), never by editing the
  core list. Secrets: `registerSecrets()` (`core/secrets.js`). Settings are for single values; lists of things
  (players, seasons, goals, connectors, context sources) are tables.
- All database access through the `db` interface (`query`, `exec`, `tx`) so tests run on PGlite.
- Every admin write is audited (`core/audit.js`) and never records secret values.

## Migration numbers (to avoid collisions between parallel work)

| Range | Owner |
| --- | --- |
| 001 | core (done) |
| 002-019 | engine, store, game state (the ported schema) |
| 020-029 | branding and assets |
| 030-039 | judges, prompts, AI usage |
| 040-049 | jobs queue |
| 050-079 | connectors and per-user connections |
| 080-089 | judge context |
| 090-099 | admin features (events, overrides, disputes) |

The runner applies every unapplied file in name order, so a later range may depend on an earlier one only once it is merged.

## Web

- `web/` (React + Vite) holds the setup wizard, sign-in, the admin dashboard and the user dashboard. Admin pages live
  in `web/src/pages/admin/`, are added to `App.jsx` routes and `AdminLayout.jsx` nav, and use the helpers in `ui.jsx`.
- `game/` (Vite + three.js, no React) is the game, built to `game/dist` and served by the server at `/play/`.
- Keep the existing visual language (`web/src/styles.css`).

## Tests and checks

- `npm test` (server, `node --test`, PGlite, fake HTTP providers; no network), `npm run build`, `sh scripts/check-clean.sh`.
- Port the original tests with the code they cover; adapt fixtures to the demo company.
- External APIs are tested with recorded or hand-written fixtures through an injected `fetch`.

## Git

- One branch per workstream, small commits with clear messages. Do not push; the integrator merges.
