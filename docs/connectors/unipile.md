# LinkedIn messages (Unipile) connector

Lets players link their LinkedIn account so their LinkedIn direct messages can go through the same outreach pipeline
as email. LinkedIn has no open API for members' messages, so Ranked uses [Unipile](https://www.unipile.com): each
player signs in to LinkedIn on Unipile's hosted login page, and Ranked talks to Unipile with one company API key.
This connector is the connection part; scoring the messages is a separate step.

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
3. Choose a webhook secret (any long random text), save it, then press **Register the account status webhook**. Ranked
   creates Unipile's account status webhook pointing at `<APP_URL>/hooks/unipile/accounts`, with the secret in the
   `Unipile-Auth` header. (To do it by hand in the Unipile dashboard instead: source "account status", that URL, and a
   custom header `Unipile-Auth: <your secret>`.)
4. Turn the connector on. Players now see **LinkedIn messages** under **Connected accounts**.

| Setting | Meaning |
| --- | --- |
| Unipile API URL | `https://` followed by your DSN, e.g. `https://api8.unipile.com:13851`. |
| Unipile API key (secret) | The Unipile access token. Stored encrypted under `APP_SECRET`; never shown again. |
| Webhook secret (secret) | Sent by Unipile in the `Unipile-Auth` header; webhooks without it are refused. Stored encrypted. |

Ranked must be reachable from the internet at `APP_URL`: Unipile calls it when a player finishes linking
(`<APP_URL>/connect/unipile/notify`, authenticated by a signed one-hour token in the URL) and for account status
updates.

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
| `OK`, `SYNC_SUCCESS`, `CREATION_SUCCESS`, `RECONNECTED` | Connected (clears an earlier error) |
| `CREDENTIALS`, `ERROR`, `STOPPED`, `PERMISSIONS` | Needs attention: reconnect |
| `DELETED` | Needs attention: connect again |
| `CONNECTING` and anything else | unchanged |
