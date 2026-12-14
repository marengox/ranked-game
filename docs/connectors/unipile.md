# LinkedIn messages (Unipile) connector

Lets players link their LinkedIn account so their LinkedIn direct messages can go through the same outreach pipeline
as email. LinkedIn has no open API for members' messages, so Ranked uses [Unipile](https://www.unipile.com): each
player signs in to LinkedIn on Unipile's hosted login page, and Ranked talks to Unipile with one company API key.
LinkedIn conversations then score with the same stages, points and dedup as email (see [Scoring](#scoring)). Players'
LinkedIn posts are a separate connector: [LinkedIn](linkedin.md).

> **Unipile holds your players' LinkedIn sessions.** Unipile is a paid third-party service. When a player links
> LinkedIn, Unipile signs in as that player and keeps the session to read (and could send) their LinkedIn messages.
> Ranked stores only the Unipile account id and the player's name. Before turning this on, check that your company is
> comfortable with that, tell your players, and review Unipile's terms and data processing agreement. A player who
> disconnects is removed from Unipile at once.

## Set up (admin)

1. Create a Unipile account and open its dashboard. Copy your **DSN** (like `api8.unipile.com:13851`) and create an
   **access token** (the API key).
2. On **Admin > Connectors > LinkedIn messages**, fill in the settings below, then press **Test**: it lists your
   Unipile accounts with the key.
3. Choose a webhook secret (any long random text), save it, then press **Register the account status webhook** and
   **Register the new messages webhook**. Ranked creates two Unipile webhooks, both with the secret in the
   `Unipile-Auth` header:
   - account status, pointing at `<APP_URL>/hooks/unipile/accounts`;
   - messaging (event `message_received`), pointing at `<APP_URL>/hooks/unipile/messages`.

   (To do it by hand in the Unipile dashboard instead: those sources and URLs, and a custom header
   `Unipile-Auth: <your secret>`.) Each button keeps an existing webhook with the same URL.
4. Turn the connector on. Players now see **LinkedIn messages** under **Connected accounts**.

| Setting | Meaning |
| --- | --- |
| Unipile API URL | `https://` followed by your DSN, e.g. `https://api8.unipile.com:13851`. |
| Unipile API key (secret) | The Unipile access token. Stored encrypted under `APP_SECRET`; never shown again. |
| Webhook secret (secret) | Sent by Unipile in the `Unipile-Auth` header; webhooks without it are refused. Stored encrypted. |

Ranked must be reachable from the internet at `APP_URL`: Unipile calls it when a player finishes linking
(`<APP_URL>/connect/unipile/notify`, authenticated by a signed one-hour token in the URL), for account status
updates and for new messages.

## Each player

On their dashboard (**Connected accounts > LinkedIn messages > Connect**) a player is sent to Unipile's hosted login,
limited to LinkedIn, and signs in there (credentials, cookies, or Unipile's browser extension, as Unipile offers).
Unipile then tells Ranked which account was linked, and the dashboard shows it as connected under the player's
LinkedIn name. The login link is valid for one hour.

When LinkedIn or Unipile stops the session (password change, LinkedIn security check, session older than a year,
etc.), Unipile's account status webhook marks the connection **Needs attention** with the reason, and the player
presses **Reconnect**, which re-links the same Unipile account. **Disconnect** removes the account from Unipile and
from Ranked. If Unipile cannot be reached at that moment, the connection is still removed from Ranked and the failure
shows in the connector's recent errors on the admin page: delete the account in the Unipile dashboard by hand.

## Statuses

| Unipile account status | Player's dashboard |
| --- | --- |
| `OK` | Connected (clears an earlier error) |
| `SYNC_SUCCESS`, `CREATION_SUCCESS`, `RECONNECTED` | Connected (clears an earlier error); the account is read in full again (see [First read](#scoring)) |
| `CREDENTIALS`, `ERROR`, `STOPPED`, `PERMISSIONS` | Needs attention: reconnect |
| `DELETED` | Needs attention: connect again |
| `CONNECTING` and anything else | unchanged |

## Customer feed (optional)

Set the Ranked server's `CUSTOMER_FEED_URL` and `CUSTOMER_FEED_INTAKE_TOKEN` as in the
[customer feed setup](google.md#customer-feed-optional). In **Admin > Connectors > LinkedIn messages > Customer
feed accounts**, list one connected Unipile account ID per line (case sensitive, not LinkedIn handles). Empty
means none; without a URL there is no capture or delivery. No new accounts or API calls are needed.

The same queue, retry, per-account coverage heartbeat and pause rules apply. From the first enabled sync, messages in chats Ranked already reads
(including inbound-only chats and historical context) go to the receiver for filtering, independently of scoring.
This includes LinkedIn participant IDs, subject, up to 4,000 characters of new text, account, chat and message IDs,
source reference, time, direction, send state and the account's original coverage start.

## Scoring

A player's LinkedIn conversations go through the same outreach pipeline as email: outreach when the player opened the
conversation, reply when the other person answered (or the player answered someone who wrote first), with the same
points table, judge and first-to-reach credit.

- **Parties.** A party on LinkedIn is one LinkedIn profile: Unipile's member id for that person (`provider_id`, like
  `ACoAAAcDMMQB...`). It is never linked to an email address, so Pat by email and Pat on LinkedIn are two parties, each
  scored once. Teammates who also linked LinkedIn are players, never parties. Sponsored messages and LinkedIn's own
  InMail accepted/declined notices are not people; reactions, calls, hidden and deleted messages are not anyone's words.
- **Webhooks are hints.** The messages webhook only asks Ranked to read that player's LinkedIn chats now (job
  `unipile:<player>`). Each delivery is deduplicated by its account and message id, so Unipile repeating a webhook
  costs nothing. Ranked then reads Unipile like a poll: the chats active since its last checkpoint
  (`GET /api/v1/chats?account_id=...`, newest first), and each of them with its attendees and messages
  (`/api/v1/chats/{id}`, `/attendees`, `/messages`). A lost webhook is caught by the reconcile pass
  (`unipile:scan`), which reads every connected player the same way.
- **First read.** The first read of an account covers every chat active since the start of the history window. Unipile
  keeps importing a new account's LinkedIn history for a while after the player connects, and a chat imported late
  keeps its original (older) activity time, so the regular reads, which list only the chats active since the last
  checkpoint, would never see it. So an account is read in full again (every chat in the history window, then offered
  to the pipeline):
  - when Unipile's account status webhook reports `SYNC_SUCCESS`, `CREATION_SUCCESS` or `RECONNECTED`: the player's
    read (`unipile:<player>`) is requested at once;
  - six hours after the account was connected, in case the first read ran before the import finished;
  - once a day, on the reconcile pass, whatever the webhooks did.

  What a full read finds from before it started is history: it counts on the day it happened (its week too), not on
  the day the read scored it, so weeks of imported chats are spread over their own days instead of landing on one.
  Messages read by the regular reads keep the usual rule: one scored after its day closed counts on the day it was
  scored. A candidate first seen by a regular read stays live when a full read sees it again, and the other way round.

  A full read again keeps everything already read, and offering a conversation again changes nothing once it settled,
  so nothing counts twice; the checkpoint moves only forward, when the full read completes. It costs one call per 100
  chats listed plus about three per chat (the chat, its attendees, its messages): about 650 calls for 200 chats in the
  history window, once a day per account. Each pass makes at most 500 calls and the next pass resumes where it stopped.
- **Outages.** When Unipile answers 429 or 5xx, or cannot be reached, the account backs off (up to 15 minutes) and
  retries; the checkpoint only moves once everything listed was read. Other errors show on the player's dashboard. A
  missed account status webhook only delays backfilled history until the daily full read.
- **Who is the player.** Ranked tells the player's own messages from the other person's by Unipile's `is_sender` flag
  and the player's LinkedIn member id, saved when they linked. A connection without it is read back from Unipile once
  per pass; if Unipile does not say, the dashboard asks the player to reconnect.
- **Who is a teammate.** A teammate in a chat is a player, never a party, so messages between teammates never count.
  Ranked knows a teammate's LinkedIn member id once they link LinkedIn (and remembers it if they later disconnect), or
  from the **LinkedIn profile** an admin sets on the player under Admin > Players (a profile URL or its handle, looked
  up once through Unipile). Set it for players who will not link LinkedIn.
