# Ranked

Your team's real work, played as a game. Ranked watches the places work happens (GitHub, Gmail and Calendar, X,
LinkedIn), has an AI judge score what mattered, and turns it into LP, ranks, gear and monthly raid bosses that stand
for your company's goals.

Self-hosted, MIT licensed. One container and Postgres.

> Status: early. Phase 1 (setup, sign-in, admin foundations) is in place; the scoring engine, connectors and the
> game are being ported. See [PLAN.md](PLAN.md).

## Quick start

```sh
git clone https://github.com/marengox/ranked-game && cd ranked-game
./scripts/init-env.sh https://ranked.example.com   # or leave the URL off for http://localhost:3000
docker compose up -d
docker compose logs app | grep -A2 "not set up"     # open the setup link it prints
```

The setup wizard asks for your company name and time zone, then a Google or GitHub OAuth client for sign-in, and
makes you the first admin. Everything else (members, rules, AI keys, connectors) is configured in the admin dashboard.

Full guide: [docs/quickstart.md](docs/quickstart.md).

## Try it without Docker

```sh
npm install
npm run trial          # builds the web app, runs on http://localhost:3000 with an embedded database and a dev login
```

## Development

```sh
npm install
npm run trial          # server on :3000 (embedded Postgres, dev login)
npm run dev            # web app with hot reload on :5173, proxied to :3000
npm test               # server tests (embedded Postgres, fake OAuth providers)
```

Layout: `server/` (Node, plain `node:http` and `pg`), `web/` (React + Vite), `server/migrations/` (SQL, applied on boot).
