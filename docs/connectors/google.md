# Google connector

Brings Gmail, Google Calendar, Google Meet and Google Drive into Ranked:

| What | Becomes | Needs |
| --- | --- | --- |
| Outbound mail to an outside address, and an outside person's reply | `outreach` events (stages `outreach`, `reply`), once per party (one outside address) | Gmail read |
| A meeting that ended, which the player and an outside person attended (verified via Google Meet when the event has a Meet link; otherwise Calendar RSVP) | an `outreach` event (stage `meeting`) | Calendar read (+ Meet read for Google Meet calls) |
| A signed-document notice (DocuSign, PandaDoc, Dropbox Sign, ...) | a signal the judge classifies as `qualified` or `deal`, once per signed document | Gmail read |
| A new item in the customers folder | a `qualified` signal, never a deal | Drive metadata read, a folder id |
| A standup occurrence a player accepted and then joined late or missed | a negative `attendance` award (`RULES.attendance`) | Calendar + Meet read on the organizer's account |
| An out-of-office event on a player's calendar (optional) | PTO days: no match, no LP change | Calendar read |

The judge only classifies each event (does it count, and which stage); its points come from the fixed points table
in **Admin > Rules**, and LinkedIn messages ([Unipile](unipile.md)) go through the same pipeline.
The connector only reads: it never sends mail, edits events or writes to Drive.

Turn it on in **Admin > Connectors > Google**.

## Choose how Ranked reads Google

### Per-user OAuth (default)

Each player connects their own Google account from their dashboard (**Me > Connected accounts > Google**). Ranked
uses the company's own Google Cloud OAuth client, so nothing goes through a third party.

1. In the [Google Cloud console](https://console.cloud.google.com/), create (or pick) a project.
2. Enable the APIs you use: **Gmail API**, **Google Calendar API**, and if needed **Google Meet REST API** (standup
   attendance) and **Google Drive API** (customers folder).
3. **APIs & Services > OAuth consent screen**: choose **Internal** if your company uses Google Workspace (see below),
   otherwise External.
4. **Credentials > Create credentials > OAuth client ID**, type **Web application**. Authorized redirect URI:
   `${APP_URL}/connect/google/callback` (the exact URL is shown on the admin page).
5. Paste the client ID and client secret into the connector form. If you leave them empty, the Google sign-in client
   (Admin > Sign-in) is used; then add the redirect URI above to that client too.

Scopes each player grants (read-only):

| Scope | Why | When |
| --- | --- | --- |
| `openid`, `email`, `profile` | who connected: the mailbox address, and the Google account id Meet reports | always |
| `gmail.readonly` | outreach, replies, signed notices | always |
| `calendar.readonly` | meetings, standup RSVPs | always |
| `meetings.space.readonly` | verify both sides joined Google Meet calls, and check standup joins | Calendar meetings or a standup series is on |
| `drive.metadata.readonly` | new items in the customers folder (names and dates only) | a customers folder is set |

Changing the standup or customers settings changes the scopes; players reconnect once to grant the new ones.

#### The "Internal" consent screen avoids Google verification

`gmail.readonly` is a restricted scope. An External app asking for it must pass Google's verification and a
third-party security assessment before anyone outside your test users can connect. A Google Workspace company avoids
all of that: set the consent screen's user type to **Internal**. Internal apps can only be used by accounts in your
Workspace organization, need no verification, and show no "unverified app" warning. Companies on personal Gmail
accounts cannot use Internal apps: either add every player as a test user of an External app in testing mode (tokens
then expire every 7 days, so players reconnect weekly) or go through verification, or use the service account below
(Workspace only).

### Service account with domain-wide delegation (advanced)

A Workspace super admin lets one service account read every player's mailbox and calendar. No player has to connect
anything; it is also how Ranked's original deployment ran.

1. In your Cloud project, create a service account and a JSON key.
2. In the Workspace admin console, **Security > Access and data control > API controls > Domain-wide delegation**,
   add the service account's client ID with the scopes above (comma separated, full URLs, e.g.
   `https://www.googleapis.com/auth/gmail.readonly`).
3. In the connector form choose **Service account with domain-wide delegation** and paste the JSON key.

Every active player with an email is read as themselves. A player whose Google mailbox differs from their Ranked
email sets `identities.google` (Admin > Players); for standup attendance set `identities.googleUserId` to their
numeric Google account id.

## Polling and push

By default every mailbox and calendar is read on the engine's sync interval (every 5 minutes): a reconcile pass
requests `gmail:<player>` and `calendar:<player>` for each connected player, plus `claims`, `drive` and `attendance`.
Gmail is read incrementally (the history API from a stored cursor), so a quiet mailbox costs one request.

A mailbox's first read (and a full read again when Gmail no longer keeps the history since the cursor) lists every
thread since the start of the history window, and a calendar's first read every meeting since then. What a first read
finds from before it started is history: it counts on the day it happened, not on the day it was read, so connecting
Google does not put weeks of mail on one day. Mail and meetings read after that keep the usual rule: one scored after
its day closed counts on the day it was scored.

Push makes changes show up within seconds. It is used only when `APP_URL` is a public `https` address and **Push
notifications** is on:

- **Calendar**: Ranked creates a notification channel per calendar (renewed every few days) pointing at
  `${APP_URL}/hooks/google/calendar`. Each request must carry the random channel token Ranked set and a channel id it
  knows. A meeting ending in the next day also schedules its calendar's pass a minute after it ends.
- **Gmail**: Gmail publishes to a Pub/Sub topic you own; a push subscription calls `${APP_URL}/hooks/google/gmail`
  with a Google-signed OIDC token. Ranked verifies the signature against Google's keys, the issuer, the audience (the
  hook URL) and the email (the push service account) before requesting the mailbox's pass. A notification is only a
  hint: the pass reads Gmail's history from its own cursor, so a lost or forged notification can never skip mail.

Set up Gmail push with the script (dry run first; `--apply` runs the `gcloud` commands, safe to re-run):

```sh
PROJECT=northwind-ranked APP_URL=https://ranked.northwind.example sh server/scripts/google-pubsub.sh
PROJECT=northwind-ranked APP_URL=https://ranked.northwind.example sh server/scripts/google-pubsub.sh --apply
```

`PROJECT` must be the project of the OAuth client (or of the service account): Gmail only publishes to a topic in the
project of the client that calls `users.watch`. The script prints the topic and push service account to paste into
the connector form.

## Standup attendance

Set **Standup organizer** (the calendar that owns the series) and **Standup series**: either the recurring event's id,
or its exact title (resolved once to the recurring series). For each occurrence after attendance was turned on:

- Ranked records every player's RSVP shortly before the start; a player who declined or was not invited is exempt.
- After the end, Google Meet's conference records show when each player's Google account first joined. More than
  `graceMinutes` (default 3) after the start is late (`-late` LP, default 3); no join is absent (`-absent`, default 10).
- Identity is the Google account id only (the OpenID subject of the player's connection, or `identities.googleUserId`),
  never a name or email. Guests, phone dial-ins and note-takers are ignored.
- Anything unverifiable (changed schedule, missing records, an RSVP that changed in between) stays pending and is
  retried, never guessed. A cancelled occurrence is exempt.

The organizer must be connected (OAuth) with the Meet scope, or be in the delegated domain.

## PTO from out-of-office events

Turn on **PTO from Calendar out-of-office events** and each pass reads every connected player's out-of-office events
from today to four weeks ahead. An all-day event marks its days as PTO; a timed one marks each day (in the company's
time zone) it covers for at least four hours. When an event is cancelled or shortened, the days it no longer covers are
unmarked. Only today and later days change, and a day the player marked or unmarked themselves (on their profile page)
stays as they set it.

## Drive: the customers folder

Many companies keep one Drive folder per customer. Set **Customers folder** to the parent folder's id (the last part of
its URL) and pick a layout:

| Layout | A new customer is | Named after |
| --- | --- | --- |
| One subfolder per customer (default) | a subfolder created since the last pass | the folder |
| One file per customer | a file created in the folder (a signed order form, a contract) | the file, without its extension |

Names matching **Names to ignore** (`_*`, `Template*`, `Demos` by default; `*` matches anything) are skipped. A new
customer counts as qualified, not as a deal: only a signed notice counts a deal, once per signed document. Either is
credited to every player whose mailbox saw the counterparty; when none did, to **Player credited for a deal or new
customer no mailbox explains** (default: the first player in the outreach lane). The folder is read as one account:
**Whose account reads the customers folder**, else that player, else the first connected player.

**Customer aliases** (one per line, `Contoso = contoso.example, Contoso Ltd`) merge names that the judge or the folder
spell differently.

## Company profiles (optional)

With an [Exa](https://exa.ai) API key in **Exa API key**, the judge also sees a short profile of each outside company
(looked up by email domain, or by name for signed notices), cached for 90 days (misses for 7). Unset means no lookup.
A failed lookup never blocks judging.

## Customer feed (optional)

Set `CUSTOMER_FEED_URL` on the Ranked server to the trusted receiving service's base URL (use HTTPS), and
`CUSTOMER_FEED_INTAKE_TOKEN` to its shared bearer token. In **Admin > Connectors > Google > Customer feed
mailboxes**, list one existing mailbox email per line. An empty list enables none. This adds no scopes or reads.

Starting with the first enabled sync, Ranked queues messages from the threads it syncs, including inbound-only
threads, drafts and old context. The receiver gets sender, recipients, subject, up to 4,000 characters of new text,
provider identifiers, time, direction, send state, a source link and the original coverage start. It decides what is
customer work and which messages predate coverage. This is separate from scoring.

A minute job posts batches to `/customer-feed/observations`, retrying with increasing delays up to 64 minutes.
Even with no messages due, each pass reports coverage for all enabled accounts that have started syncing:
last successful full or incremental read, last failed read (time and safe error category), and the enqueue time
of the oldest unacknowledged message, including retries. The last failure stays visible after recovery; compare
timestamps to determine the latest outcome. Only a 200 clears the queued content; the receiver must deduplicate retries and re-reads. Removing a mailbox or
unsetting `CUSTOMER_FEED_URL` pauses both capture and delivery, not deletion: existing queued records and coverage
start survive. A missing token with a configured URL leaves messages queued.

## Privacy

- Ranked stores, per thread, the headers and the player's own new text of each message (quoted history removed) as
  evidence for the judge; meeting titles, descriptions and attendees; signed-notice subjects and bodies.
- Tokens are encrypted with `APP_SECRET`; disconnecting deletes them. Revoke access at
  [myaccount.google.com/permissions](https://myaccount.google.com/permissions).
- Error messages never include Google's free-form text (it may quote mail): only the status, endpoint and reason.

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| Test says "No player has connected Google yet" | Players connect from their dashboard; or switch to the service account |
| `HTTP 403; ...; insufficientPermissions` | The player connected before a scope was added: reconnect. Service account: add the scope to domain-wide delegation |
| `HTTP 403; ...; accessNotConfigured` | Enable that API in the Cloud project |
| Gmail watch fails with `Invalid topicName does not match projects/<p>/topics/*` | Create the topic in project `<p>` (the OAuth client's project) |
| Push requests answer 401 | The push subscription's audience must be exactly `${APP_URL}/hooks/google/gmail` and its service account must match the form |
| Attendance stays pending | See the connector's recent errors: usually the organizer lacks the Meet scope or a player has no Google account id |
