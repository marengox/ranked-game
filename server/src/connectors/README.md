# Connectors

A connector brings one outside system into Ranked: it reads work from it (pull requests, emails, meetings, posts),
records what it found through the engine's Store, and optionally lets each player connect their own account. Every
connector is one folder, `server/src/connectors/<id>/`, whose `index.js` default-exports a plain object. The framework
(this folder's other files) discovers the folders, registers their settings and secrets, renders their admin form,
runs their sources, jobs, feeds and webhooks, and stores per-user connections.

Framework files (ask in the project channel before changing them): `registry.js`, `fields.js`, `context.js`,
`host.js`, `oauth.js`, `hosted.js`, `connections.js`, `status.js`, this README, `server/src/api/connectors.js`, the `/hooks` and
`/connect` mounts in `server/src/app.js`, the connector wiring in `server/src/engine/service.js`, and migrations
050-054. A connector owns only its folder, its `docs/connectors/<id>.md`, its tests and its migration range.

## Discovery and enabling

- `registry.js` imports every subfolder that has an `index.js` (there is no list to edit; a shared folder without
  `index.js`, like `social/`, is skipped). Order: github, google, x,
  linkedin, slack, then the rest alphabetically.
- Each connector gets a boolean setting `connectors.<id>.enabled` (default `false`). A disabled connector registers no
  sources, jobs, feed, enrich or webhook (`/hooks/<id>` answers 404) and is hidden from the user dashboard. Its
  settings stay stored.
- Settings and secrets are declared with short names and registered under the connector's prefix: setting `org` of
  connector `github` is the setting `connectors.github.org`; secret `token` is `connectors.github.token`. Inside the
  connector always use the short names (`ctx.settings.org`, `ctx.secrets.token`).

## The object

```js
import { field } from '../fields.js';

export default {
  id: 'github',                       // = folder name; lowercase [a-z0-9-]
  label: 'GitHub',
  description: 'Merged pull requests and direct commits.',
  docsUrl: 'docs/connectors/github.md',  // setup guide in the repository

  // Admin-level configuration, rendered as a form on Admin > Connectors.
  company: {
    settings: {                       // short name -> settings def (fields.js builds them)
      org: field.text({ label: 'Organization', placeholder: 'northwind-labs' }),
      repos: field.list({ label: 'Only these repositories', help: 'Empty: every active repository' }),
    },
    secrets: {                        // short name -> { label, help?, multiline? }; values never leave the server
      token: { label: 'Fine-grained token' },
    },
  },

  // What each player connects. null: nothing (company-level connector).
  user: null,
  // OAuth2 authorization code + PKCE, per user. The client is the connector's `clientId` setting and `clientSecret`
  // secret, unless client(ctx) -> { clientId, clientSecret } says otherwise.
  //   { kind: 'oauth', provider: 'Google', authorizeUrl, tokenUrl, scopes: ['openid', 'email', ...],
  //     scopesFor(ctx) { return [...]; },                          // optional: scopes that depend on settings
  //     tokenAuth: 'body',                                         // client credentials in the POST body (default) or 'basic'
  //     pkce: true,                                                // false for providers without PKCE
  //     extraParams: { access_type: 'offline', prompt: 'consent' }, scopeSeparator: ' ',
  //     client(ctx) { ... },                                       // optional
  //     async profile(ctx, tokens) { return { externalId, label, email, name }; } }   // optional, after the exchange
  // A handle the player declares (e.g. a GitHub login), matched by the connector:
  //   { kind: 'identity', field: 'github', label: 'GitHub login', placeholder: 'ada-l',
  //     validate(value) { return null; },                          // optional: problem text or null
  //     privacy: 'What Ranked reads with it',                      // optional, shown on the user dashboard
  //     fromSignIn: 'github',                                      // optional: offer "use my GitHub sign-in"
  //     async resolve(ctx, { subject, email }) { return 'ada-l'; } }   // sign-in identity -> handle
  // An account linked on the provider's own hosted login page; the provider keeps the session, Ranked keeps only its
  // account id (no tokens). The provider reports the linked account to a signed notify URL:
  //   { kind: 'hosted', provider: 'Unipile', label: 'LinkedIn', privacy: '...',
  //     ready(ctx) { return true; },                                 // optional: false until the company part is set
  //     async link(ctx, { userId, connection, expiresAt, notifyUrl, successUrl, failureUrl }) { return { url }; },
  //                                                                 // connection: the existing one (reconnect) or null
  //     async complete(ctx, payload) { return { externalId, label, email, extra }; },   // the notify body -> account,
  //                                                                 // or null when it is not a finished link
  //     async disconnect(ctx, connection) {} }                      // optional: release the account at the provider

  emits: ['pr', 'direct'],            // event kinds it records (shown on the admin page)

  // engine/sources.js registry: key prefix -> handler(payload, { key }) returning {} when done, or
  // { retryAt } / { waitingCount } / { failed } to be retried. Prefixes are global: github, direct (GitHub);
  // gmail, calendar, claims, drive, attendance (Google); x (X); linkedin (LinkedIn); unipile (LinkedIn messages).
  sources(ctx) { return { github: async (payload) => ({}) }; },
  reconcile(ctx) { return [['github:scan', {}]]; },   // what a full reconcile pass requests: [[key, payload]]

  jobs: [{ name: 'refresh', everyMinutes: 60, async run(ctx) {} }],   // optional in-process timers

  // Optional push endpoint: POST /hooks/<id> and /hooks/<id>/<sub>. No session and no same-origin check; the
  // connector verifies the sender. body is the raw Buffer (up to 1 MB); path is the sub-path ('' or e.g. 'gmail').
  webhook: { async handle(ctx, req, body, { path }) { return { status: 200, body: { ok: true } }; } },

  feed(ctx) { return null; },         // optional engine publication feed (below), or null when unconfigured
  goals(ctx) { return null; },        // optional raid goals provider { goals(month), numbers(month) } (engine/raids.js), or null;
                                      // the first enabled connector that returns one replaces the goals typed by hand
  enrich(ctx) { return null; },       // optional: async (event) => profile | null for the relevance evaluator

  actions: {                          // optional admin buttons: POST /api/admin/connectors/<id>/actions/<name>
    sendTest: { label: 'Send a test message', async run(ctx, body) { return { ok: true, detail: 'Sent' }; } },
  },

  setupFlow: {                        // optional guided setup (the GitHub App manifest flow)
    label: 'Create a GitHub App',
    async start(ctx, { state, redirectUrl }) { return { url, method: 'POST', fields: { manifest: '...' } }; },
    async complete(ctx, query) { return { settings: { appId: '1' }, secrets: { appPrivateKey: '...' }, detail: '' }; },
  },

  async health(ctx) { return { ok: true, detail: 'Signed in as northwind-labs' }; },   // Test button and status
};
```

Only `id`, `label` and `health` are required.

### Settings fields (`fields.js`)

`field.text({ label, default = '', max = 300, required, placeholder, help, pattern })`,
`field.textarea({ ..., max = 4000 })`, `field.boolean({ label, default = false, help })`,
`field.number({ label, default, min, max, integer, help })`, `field.select({ label, options: [{ value, label }], default })`,
`field.list({ label, default = [], max = 100, item: (v) => problem | null, options?, help, placeholder })` (strings;
one per line in the form, or checkboxes when `options` is given). Each returns a settings def
`{ default, validate, label, input, help, ... }`. A hand-written def works too if it has `default`, `validate`, `label`.

## ctx

The framework builds one context per enabled connector (rebuilt when an admin changes the connector) and passes it to
`sources`, `reconcile`, `jobs`, `webhook`, `feed`, `enrich`, `actions`, `setupFlow` and `health`:

| Field | What it is |
| --- | --- |
| `id`, `connector` | the connector id and object |
| `db`, `keys`, `fetch`, `log`, `now` | database, crypto keys, injected fetch (tests never reach the network), `log(event, details)` (events prefixed with the id), clock |
| `appUrl`, `hookUrl`, `callbackUrl` | public origin, `${appUrl}/hooks/<id>`, `${appUrl}/connect/<id>/callback` |
| `settings`, `secrets` | the connector's settings (short names, current values) and decrypted secrets (short names, `null` when unset) |
| `company` | `{ name, description, timezone, domains }` |
| `store`, `judge` | the engine's Store, and its judge (null without AI keys or outside the engine loop) |
| `players()` | active players `[{ id, name, email, lane, userId, identities }]` |
| `identities(field)` | async: `Map` lowercase handle -> player id, from `players.identities[field]` and identity connections |
| `connections()` | this connector's connections `[{ id, primary, userId, playerId, externalId, label, email, profile, scopes, status, lastSyncAt, lastError }]` (no tokens) |
| `connection(userId, connectionId?)` | the selected account (default: primary) plus `{ accessToken, tokens }`, refreshed first when it expires within a minute; null when not connected. A failed refresh marks it `error` and throws |
| `markConnection(userId, { error, syncedAt }, connectionId?)` | record the selected account’s sync result (default: primary) (shown on the user's dashboard); no error clears the last one |
| `request(key, payload, { receipt })` | ask the engine to run a source (durable, coalesced; `receipt` dedupes webhook deliveries) |
| `wake()` | new awards landed: the engine publishes the LP update now instead of on its next poll (the outreach pipeline calls it) |
| `state.get(name)`, `state.set(name, value)` | small text state in the engine's `sync_state`, key `connector:<id>:<name>` |

Source handlers, jobs and webhooks are wrapped: each run updates the connector's last sync (success) or last error,
and errors go to a recent-errors list on the admin page. Throw for real failures; return `{ retryAt }` for later.

## Feed

`feed(ctx)` returns `{ needsSeed(), seed({ now }), materialize({ now }), drain({ now }), close(), wait() }` (any
subset) or null. The processing loop seeds it before the first score, calls `materialize` inside each publication and
`drain` on every tick. Feeds of several connectors are composed in registry order.

## Per-user connections

Table `connections` (migrations 050, 112) has one primary per user and connector; `external_id` is unique per connector.
Google OAuth also permits extra Gmail-only rows. Pass the selected row's `id` for token reads, refresh and status.
Tokens are encrypted under APP_SECRET with associated data `connection:<connector>:<user_id>` for primary rows
and `connection:google:<user_id>:<external_id>` for extras. Hosted and identity rows have no tokens.

For Google OAuth the personal list includes `accounts` and `canAdd`; `connection` remains the primary or null.
Use `/connect/google?add=1` to add a mailbox and `?connection=<id>` on connect or disconnect to address a single grant.
A signed OAuth state binds the selected row and role. Removing a primary does not promote a Gmail-only row.

| Route | What it does |
| --- | --- |
| `GET /api/me/connections` | enabled connectors with a `user` part, each with this user's connection (no tokens) |
| `GET /connect/<id>` | OAuth: redirect to the provider (state + PKCE verifier in a signed 10-minute cookie). Hosted: `user.link`, then redirect to the provider's login page |
| `GET /connect/<id>/callback` | OAuth: exchange the code, store the tokens, back to `/me` |
| `POST /connect/<id>/notify?state=<signed>` | hosted: the provider's call when an account is linked. No session; the signed state (link lifetime, one hour, plus 15 minutes) names the user. `user.complete` turns the body into the account; a transient failure answers 503 so the provider retries |
| `POST /api/me/connections/<id>` | identity: `{ value }` or `{ fromSignIn: true }` |
| `DELETE /api/me/connections/<id>` | disconnect (drops the tokens; identity: also clears the player's handle; hosted: `user.disconnect` first, a failure goes to the connector's recent errors and never blocks) |

Linking an identity also writes it to the user's player (`players.identities[field]`), so admins see it. A hosted
connection that links a different account than before releases the old one at the provider. Hosted connections have
no tokens: `ctx.connection(userId)` returns them with `accessToken: null`; the connector calls the provider with its
company credentials and the connection's `externalId`.

## Admin

| Route | What it does |
| --- | --- |
| `GET /api/admin/connectors` | every connector: enabled, form schema, values, which secrets are set, status, recent errors, setup info |
| `PATCH /api/admin/connectors/<id>` | `{ enabled?, settings?: { short: value }, secrets?: { short: value or null } }` (audited, never secret values) |
| `POST /api/admin/connectors/<id>/test` | runs `health(ctx)` and stores the result |
| `POST /api/admin/connectors/<id>/actions/<name>` | runs an action (audited) |
| `GET /api/admin/connectors/<id>/setup` | starts `setupFlow`: `{ url, method, fields }` (state in a signed cookie) |
| `GET /connect/<id>/setup` | `setupFlow.complete`: saves the returned settings and secrets, back to the admin page |

Table `connectors` keeps per-connector status (last sync, last error, last health result); `connector_errors` the
recent errors (the last 50 per connector).

## Tests

`server/test/connectors/helpers.js` has `connectorContext({ connector, settings, secrets, fetch, store, ... })`, a ctx
over PGlite without the HTTP app. Never reach the network: inject `fetch` with recorded or hand-written fixtures.
Add your test directory to the server's `npm test` script.

## Migration numbers

framework 050-054, GitHub 055-059, Google 060-069, X and LinkedIn 070-074, Slack 075-079.
