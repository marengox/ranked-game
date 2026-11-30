# Quick start

## 1. Requirements

- Docker with Compose.
- A domain or address your team can reach (for OAuth callbacks). `http://localhost:3000` works for a test.
- A Google Cloud or GitHub account to create the sign-in OAuth client.

## 2. Configure and start

```sh
./scripts/init-env.sh https://ranked.example.com
docker compose up -d
```

`.env` holds only three things: `APP_URL`, `APP_SECRET` and the database password. Back up `APP_SECRET`: stored
secrets (OAuth client secrets, AI keys, connector credentials) are encrypted with it.

Put Ranked behind your usual TLS reverse proxy (Caddy, nginx, Traefik) and point it at port 3000. `APP_URL` must be
the public `https://` address.

## 3. Run the setup wizard

The first start prints a one-time setup link (valid 24 hours):

```sh
docker compose logs app | grep -A2 "not set up"
```

1. **Company**: name, time zone and a short description (the AI judges read it).
2. **Sign-in**: pick Google or GitHub and paste an OAuth client. The wizard shows the exact callback URL.
3. **Admin account**: sign in; you become the first admin and the link stops working.

### Google OAuth client

1. Google Cloud console -> APIs & Services -> Credentials -> Create credentials -> OAuth client ID.
2. Application type: Web application. Authorized redirect URI: the callback URL from the wizard
   (`https://ranked.example.com/auth/callback/google`).
3. OAuth consent screen: for a Google Workspace company choose **Internal**, so only your organisation can sign in
   and no Google verification is needed.

### GitHub OAuth app

1. GitHub -> Settings -> Developer settings -> OAuth Apps -> New OAuth App (for an organisation: the organisation's
   settings -> Developer settings).
2. Homepage URL: `APP_URL`. Authorization callback URL: `https://ranked.example.com/auth/callback/github`.
3. Generate a client secret.

## 4. Invite your team

Admin -> Members: invite people by email, or Admin -> Sign-in & access: allow your email domain so anyone at
`yourcompany.com` can sign in.

## Locked out?

```sh
docker compose exec app npm run setup-link
```

prints a fresh setup link. Its wizard can fix the sign-in settings, and whoever signs in through it becomes an admin.
Earlier unused links stop working.

## Backups

Everything lives in Postgres:

```sh
docker compose exec db pg_dump -U ranked ranked > ranked-$(date +%F).sql
```

Keep `.env` (for `APP_SECRET`) with the backup.

## Upgrades

```sh
git pull && docker compose up -d --build
```

Migrations run automatically on start.
