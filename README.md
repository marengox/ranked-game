# Ranked

Ranked turns your team’s work into a season-long game. Connect GitHub, Google (Gmail, Calendar and Drive), X or
LinkedIn (posts, and direct messages through Unipile) to collect evidence. OpenAI or Anthropic judges score it against your rules, with optional company
briefs, documents and other [judge context](docs/judge-context.md). Players earn LP, climb the ranks and take on
raid bosses tied to monthly goals. The optional Slack connector posts the highlights; it doesn’t read conversations.

Self-hosted and MIT-licensed. One application container serves:

- `server/` — the Node HTTP API, scoring engine, judges, background jobs and six [connectors](docs/connectors/).
- `web/` — the React setup wizard, admin dashboard and player dashboard. Admins manage seasons, rules and
  branding (including logo and favicon uploads); members connect their accounts and review their events.
- `game/` — the Three.js game at [`/play/`](http://localhost:3000/play/) on a local install.

## Deploy with Docker Compose

```sh
git clone https://github.com/marengox/ranked-game
cd ranked-game
./scripts/init-env.sh                 # or pass your public HTTPS origin
docker compose up -d --build
docker compose logs app | grep -A2 'not set up'
```

Open the private setup link printed in the logs to create the first admin. Compose runs Postgres and builds the
app locally by default. To use a published `ghcr.io/marengox/ranked-game` image instead, or take your first season
live, follow the [quick start](docs/quickstart.md).

## Try it locally

With Node 20.19+ and npm, run `npm ci` then `HOST=127.0.0.1 npm run trial`. This builds the dashboards and game,
starts a persistent embedded database and enables local development sign-in. For a populated demo, first run
the server workspace’s `npm run seed-demo` with the [trial database settings](docs/quickstart.md#local-trial).
No Docker or provider accounts are needed to explore fictional work.

## Operations and development

- [Configuration](docs/configuration.md) · [Read API](docs/api.md) · [Backups and restore](docs/backups.md) · [Upgrades](docs/upgrades.md)
- [Connector guides](docs/connectors/) · [Judge context](docs/judge-context.md)
- After `npm ci`, use `npm test` for server and game tests and `npm run build` for both front ends.
  With the server running locally, `npm run dev` starts the dashboard development server.
