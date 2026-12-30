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

## Upgrading to per-person outreach (migration 109)

From migration 109 on, one email thread or LinkedIn chat credits every outside person on it, not one person per stage.
Settled outreach stays as it is, and the upgrade moves no past points: an outreach or reply that an account's last
completed pass had already read, with no result stored for it, is **held back**. It is neither judged nor scored, however
often its thread is read again. Anything later counts as usual, also with the same person on the same thread, and so do
accounts first connected after the upgrade. Meetings, qualified and deals are never held. The migration keeps each
account's last pass in `outreach_holds`.

If your company has used other email domains, list them first, so that nobody is credited for a teammate's old address.
Set them in **Admin → Company**, or before the first start:

```sql
INSERT INTO settings (key, value) VALUES ('company.otherDomains', '["old-name.example"]');
```

**Admin → Logs** shows what is held. To list all of it, one JSON object per line and without message text:

```sh
docker compose exec -T app node server/src/cli.js held-outreach
```

To release everything held, take a backup, then run the statements below. The next passes read every stored
conversation since the history start again and judge what was held. What counts is awarded on the day it happened, which
changes past days, and there is no undo. Add `WHERE channel = 'email' AND owner = 'ada@example.com'` to the first statement
to release one account.

```sql
BEGIN;
UPDATE outreach_holds SET released = true;
DELETE FROM sync_state WHERE key = 'outreach_synced_at' OR key LIKE 'outreach_synced_at:%' OR key LIKE 'unipile_offered_at:%';
COMMIT;
```

## Upgrading to joint meetings and second looks (migration 110)

From migration 110 on:

- **Joint meetings:** every teammate who attended a meeting gets its full points. With a Google Meet link, that means Meet
  saw them in the call. Without one, the first teammate is credited as before, and the others if they accepted the invitation.
- **Second looks:** an outreach or reply the judge turned down is judged again when a person writes in the conversation. It
  then counts from that message. A yes, an admin's override, a disputed verdict, an excluded prospect and a held stage are
  left as they are. **Admin → Logs** keeps the earlier verdicts.

The upgrade moves no past points. Only meetings that end, and messages that are written, after it count for these two rules;
`scoring_since` keeps the time. Email conversations also show more people than before, so migration 110 moves the holds of
migration 109 up to each mailbox's last pass before the upgrade. What that adds is listed and released as described above.

To credit a teammate for an earlier meeting, or for one Google Meet couldn't see them in (two people on one computer), open
the meeting in **Admin → Events** and use **Add a teammate who was there**. Nobody can be paid twice for one meeting,
including those credited by hand in the ledger under `<party>:meeting@<player>` or `<party>#<event id>:meeting@<player>`.
The points land in the open week if the meeting's own week has closed.

## Upgrading to each teammate's own outreach (migration 111)

From migration 111 on:

- **Each teammate's own exchange:** outreach and reply count once per person for each teammate, not once for the team. Each
  is judged on that teammate's own conversation. Nobody is paid twice for one person and stage.
- **Someone new on a thread:** when a player writes to an outside person who was on no earlier message of the thread, that
  message is an outreach with them. People already on it, also only copied in, are not new.

The upgrade moves no past points. Both rules apply only to messages written after it; `scoring_since` keeps the time. An
older stage a teammate missed because a colleague had it stays as it is, however often its thread is read again, and so does
an older one released from a hold. A later exchange counts when it reaches the stage in another conversation: a settled
stage is not opened again by more messages in its own.

The first teammate's award keeps its ledger ref, `<party>:<stage>`; everyone else's is `<party>:<stage>@<player>`. Awards an
admin added in that form count as paid, before and after the upgrade. The migration links each to that teammate's own
conversation with the person, if one is stored, so that **Admin → Events** shows its own verdict.

**Admin → Logs** now says **Already counted** only when that same teammate was paid from another conversation, also when the
judge turned this copy down. **Counted for a teammate** marks an older stage a colleague had first. A stage that was read
from a draft that never went out says **Never sent**, when the stored thread shows it, and a "no" from before the current
rule says so.

## Upgrading to internal meeting credit (migration 113)

On installations with existing awards or outreach candidates, the `internal_meetings` row in `scoring_since` records the
upgrade time. Only [internal meetings](connectors/google.md#which-meetings-count) ending from then on count,
even if a calendar is read again in full. A fresh installation has no such cutoff.

## Roll back

Stop the new app first (`docker compose stop app`). If the database remains compatible and no migration changed
its schema or data, restore the previous image reference or build the previous source revision and recreate
the app as above (without pulling new code). If a migration ran or compatibility is uncertain, **don't start
old code against the upgraded database**. There is no automatic down-migration. Follow the [restore procedure](backups.md)
with the pre-upgrade dump, old app version and original secret. Keep the upgraded volume intact for investigation.
Restoring a snapshot discards changes made after it was taken.
