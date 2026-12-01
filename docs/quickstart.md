# Quick start

For a real season, you need Docker with Compose, a public HTTPS origin, a Google or GitHub sign-in client,
an AI provider key and access to at least one source of work. To explore without those, see [Local trial](#local-trial).

## Start the server

```sh
git clone https://github.com/marengox/ranked-game
cd ranked-game
./scripts/init-env.sh https://ranked.northwind.example
```

Replace the example origin with yours. Omit the argument for `http://localhost:3000`.
The script creates a private `.env` containing `APP_URL`, `APP_SECRET` and `POSTGRES_PASSWORD`; it won't overwrite
one. Store a secure copy now. For HTTPS, point your TLS reverse proxy at the app's published port (3000 by default).

Choose one deployment method:

- **Source build (default):** run `docker compose up -d --build`.
- **Published image:** in `docker-compose.yml`, replace `build: .` under `services.app` with
  `image: ghcr.io/marengox/ranked-game:TAG`, substituting an actual published version tag (including its `v`).
  Keep the database, environment and ports unchanged. Run `docker compose pull app` then `docker compose up -d`.

Wait for `curl -fsS http://localhost:3000/api/health` to return `{"ok":true}`, then get the setup link:

```sh
docker compose logs app | grep -A2 'not set up'
```

## Create the first admin

Open the newest setup link privately. Anyone holding it can become an admin. It expires after 24 hours.

1. Enter your company name and time zone (used for weekly closes). Describe what counts as impact for your team.
2. Pick a sign-in provider. For **Google**, create a Web application OAuth client in Google Cloud; for a Workspace-only
   install, choose an Internal consent screen. For **GitHub**, go to Settings → Developer settings → OAuth Apps →
   New OAuth App and use your public origin as the homepage.
3. Register the exact callback URL shown in the wizard (`/auth/callback/google` or `/auth/callback/github` under
   your public origin). Enter the client ID and secret, then sign in to become the first admin. This configures
   login only; it doesn't grant Ranked access to anyone’s work.

Lost the link or locked out later? `docker compose exec app npm run setup-link` prints a new one, revoking earlier
unused links. The recovery wizard can repair sign-in and grant admin to the person who signs in through it.

## Start your first season

1. In **Admin → Members**, invite teammates by email, or allow your domain under **Sign-in & access**. Ask them to
   sign in. Under **Players**, add each participant and link them to their member account.
2. Under **Seasons & goals**, add a season covering today and at least one weekly close. Seasons cannot overlap.
   Add this month's goals to give the team a raid boss. Review impact tiers and point awards under **Rules**.
3. In **AI providers**, save and test an OpenAI or Anthropic key. Set the gate, scorer and judge roles to a provider
   with a working key and a supported model. Optionally add [judge context](judge-context.md) to explain your goals.
4. In **Connectors**, configure and enable one source:
   [GitHub](connectors/github.md), [Google](connectors/google.md), [X](connectors/x.md) or
   [LinkedIn](connectors/linkedin.md). Follow its identity/consent steps to attribute work to the right players.
   [Slack](connectors/slack.md) is optional and posts game updates rather than collecting work.
5. Once a source has synced eligible work, check **Events** for the ruling and **System** for processing status.
   Signed-in players can review their accounts at `/me` and visit `/play/` for the game.

## Local trial

From the repository root, with Node 20.19+ and npm:

```sh
npm ci
npm run trial
```

Start with no production variables exported. The trial builds the game and dashboard, listens on `127.0.0.1` by default, serves
`http://localhost:3000`, and stores data in `server/.data/trial`. Use the terminal setup link.
For local development only, enter nonempty dummy OAuth client values in the wizard, then use its development
email sign-in instead of the provider button. Never expose development login or the trial secret to a network.

For a populated trial, run the following **before starting** the server, against an empty trial database only
(never against a team install). This seeds Northwind Labs, players, goals and fictional work; it doesn't create
an admin. In the wizard keep the demo company details and use `ada@northwind.example` for the development login.

```sh
(cd server && DATABASE_URL=pglite://./.data/trial \
  APP_SECRET=trial-secret-not-for-production-0000000000 npm run seed-demo)
npm run trial
```

Next: [Configuration](configuration.md) · [Backups and restore](backups.md) · [Upgrades](upgrades.md).
