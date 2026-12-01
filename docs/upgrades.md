# Upgrading Ranked

These are application upgrades, not Postgres major-version upgrades. Run from the original Compose directory with
the original project name and `.env` so the `db` volume and `APP_SECRET` stay the same.

## Before changing versions

1. Read the target release notes and inspect new files in `server/migrations/`. Note the current app version
   (`git rev-parse HEAD` for source builds, deployed tag and image digest for published images).
2. Schedule downtime. Stop app writes with `docker compose stop app`; leave `db` running.
3. Take a fresh [database backup and restore rehearsal](backups.md). Confirm you have the matching `APP_SECRET`,
   database password, public URL and previous Compose configuration. A database dump alone isn't enough.

## Update the app

For the stock **source build** on a branch tracking its upstream, with no local changes to tracked files:

```sh
git pull --ff-only
docker compose build app
docker compose up -d --no-deps --force-recreate app
```

For a **published image**, change only `services.app.image` to the desired published tag or digest of
`ghcr.io/marengox/ranked-game`. Use the image-only Compose configuration from the [quick start](quickstart.md):

```sh
docker compose pull app
docker compose up -d --no-build --no-deps --force-recreate app
```

On boot, the server applies unapplied numbered SQL files in filename order before serving HTTP. Each file runs
in its own transaction: a Postgres transaction-level advisory lock protects the version check, SQL and insert
into `schema_migrations`. A failed file rolls back; earlier successful files stay applied.

```sh
docker compose ps
docker compose logs --tail=100 app
curl -fsS http://localhost:3000/api/health
docker compose exec -T db psql -U ranked -d ranked -c 'SELECT version FROM schema_migrations ORDER BY version;'
```

Use your published port for the health check; wait for `{"ok":true}`. Check the expected migrations, sign in,
and verify your season and connector status. Keep the pre-upgrade backup until you have confirmed recovery.

## Roll back

Stop the new app first (`docker compose stop app`). If the database remains compatible and no migration changed
its schema or data, restore the previous image reference or build the previous source revision and recreate
the app as above (without pulling new code). If a migration ran or compatibility is uncertain, **don't start
old code against the upgraded database**. There is no automatic down-migration. Follow the [restore procedure](backups.md)
with the pre-upgrade dump, old app version and original secret. Keep the upgraded volume intact for investigation.
Restoring a snapshot discards changes made after it was taken.
