# Backups and restore

A recoverable install needs **both the database and the original `APP_SECRET`**. The database holds users, seasons,
scores, settings, judge context, uploaded branding and encrypted credentials. Losing `APP_SECRET` makes **all
encrypted secrets in Postgres unrecoverable**, including OAuth client secrets, AI keys and connector tokens.
Generating another key or issuing a setup link cannot decrypt them.

## Back up Compose/Postgres

Run from your deployment directory. Keep the backup outside the checkout. Use restricted storage and transfer
the dump off the host; keep a separate encrypted copy of `.env` (or its values in your secret manager).

```sh
umask 077
backup="$HOME/ranked-backups/$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$backup"
docker compose exec -T db pg_dump -U ranked -Fc ranked > "$backup/ranked.dump" &&
  docker compose exec -T db pg_restore --list < "$backup/ranked.dump" > "$backup/contents.txt"
```

Check both commands succeeded and the table list is populated. `pg_dump` takes a consistent snapshot while the
app runs; stop the app first for an upgrade cutover with no intervening writes. Record the deployed source commit
or image digest, Postgres major version and Compose configuration alongside the backup. Do not use
`docker compose down -v` on the source install: it deletes the volume.

## Restore into an empty database

Use a fresh host or separate deployment directory with the same Compose configuration, Postgres major version,
and app version that created the backup. Retrieve the original `.env`, set its permissions to `600`, and point
`backup` at the directory containing `ranked.dump`. **Do not start the app before restoring**: it would create
tables. Use a new Compose project name with no existing volume; these commands leave the original volume alone.

```sh
docker compose -p ranked-recovery up -d --wait db
docker compose -p ranked-recovery exec -T db pg_restore -U ranked -d ranked \
  --single-transaction --exit-on-error --no-owner < "$backup/ranked.dump"
docker compose -p ranked-recovery exec -T db psql -U ranked -d ranked -v ON_ERROR_STOP=1 \
  -c 'SELECT version FROM schema_migrations ORDER BY version;' \
  -c 'SELECT count(*) AS players FROM players;' \
  -c 'SELECT count(*) AS events FROM ledger;'
```

Require a successful restore and compare versions and counts with the source at backup time. This is a
non-destructive rehearsal: leave the recovered app stopped so its workers cannot contact production integrations.
For **actual recovery**, retire the original app before starting this one; ensure the published port is free, proxy
and OAuth callbacks use the right `APP_URL`, and the original `APP_SECRET` is in place. Then:

```sh
docker compose -p ranked-recovery up -d app
curl -fsS http://localhost:3000/api/health
```

Wait for `{"ok":true}` (use your published port if not 3000). Sign in, verify familiar players and events, and
test a previously saved credential under **AI providers** or **Connectors**. Health alone only checks database
connectivity. Keep using the same Compose project name for subsequent operations on the restored stack.

## Local PGlite trial

Stop the trial and wait for the process to exit before copying its directory. With the default `npm run trial`
settings, run from the repository root:

```sh
umask 077
tar -C server/.data -czf "$HOME/ranked-trial.tar.gz" trial
```

Preserve the trial's `APP_SECRET` too (including any override); the built-in trial value is not for production.
To rehearse a restore without overwriting the original, use a fresh directory:

```sh
trial_restore=$(mktemp -d)
tar -C "$trial_restore" -xzf "$HOME/ranked-trial.tar.gz"
DATABASE_URL="pglite://$trial_restore/trial" HOST=127.0.0.1 npm run trial
```

Use the original secret if overridden. Open `http://localhost:3000` and check the expected players and events.
For a custom persistent `DATABASE_URL`, archive its actual directory; an in-memory database has no files to back up.
