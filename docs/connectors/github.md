# GitHub connector

Scores merged pull requests and direct commits in your GitHub organization. Each merged PR (and each day's direct
commits per person) goes through the relevance gate and the impact scorer, then onto the board.

What it reads: pull requests, their files, commits and linked issues, and the first-parent history of default branches
and of the integration branches you list. Read-only; it never writes to GitHub.

## 1. Choose how Ranked signs in to GitHub

### GitHub App (recommended)

1. Admin > Connectors > GitHub: set **Organization** (e.g. `northwind-labs`) and click **Save**.
2. Click **Create a GitHub App**. GitHub opens with the App filled in: read-only `Contents`, `Pull requests`, `Issues`
   and `Metadata` permissions, `pull_request` and `push` events, and the webhook pointed at
   `https://<your APP_URL>/hooks/github` with a generated secret. Confirm on GitHub.
3. GitHub sends you back; Ranked stores the App ID, private key and webhook secret.
4. Install the App on the organization (GitHub shows **Install App**; or the App's page > Install). Pick all
   repositories or the ones that count.
5. Click **Test**. It should say how many repositories it reads.

The manifest flow needs Ranked to be reachable from your browser only; GitHub's webhooks need `APP_URL` to be public.
Without a public URL, leave the webhook inactive: the periodic sync (every 5 minutes) still picks up merged PRs.

Manual App instead: create a GitHub App in the organization settings (Developer settings > GitHub Apps) with the
permissions and events above and the webhook URL from the connector card, generate a private key, then paste the
**App ID**, the **private key** (PEM) and the **webhook secret** into the connector form. Set **Installation ID** only
if the App is installed on more than one account.

### Fine-grained personal access token

1. GitHub > Settings > Developer settings > Fine-grained tokens: resource owner = your organization, repository
   access = all (or the ones that count), permissions read-only: `Contents`, `Pull requests`, `Metadata`, `Issues`.
2. Connector form: **How Ranked signs in** = token, paste the token, set **Organization**, **Save**, **Test**.
3. Webhook (optional, for instant scoring): organization Settings > Webhooks > Add webhook, payload URL
   `https://<your APP_URL>/hooks/github`, content type `application/json`, a random secret (paste the same into
   **Webhook secret**), events: pull requests and pushes.

## 2. Options

| Setting | What it does |
| --- | --- |
| Organization | The organization (or user account) whose repositories count. |
| Only these repositories | One `owner/name` per line. Empty: every active, non-fork repository. |
| Integration branches | `owner/repo#number` of long-lived integration PRs. Sub-PRs merged into the branch and direct fold-ins on it score on their own; the integration PR itself scores nothing when it finally merges, so nobody scores the same work twice. |
| API URL | Only for GitHub Enterprise Server (`https://<host>/api/v3`). |

## 3. Players link their GitHub login

Each player opens **My account** > Connected accounts > GitHub and types their login, or, if they signed in to Ranked
with GitHub, clicks **Use the GitHub account I sign in with**. A login can belong to one player only. Admins can also
set it on the player (identities `github`).

Commits are also matched by the commit email: the player's email, or `<id>+<login>@users.noreply.github.com`.

## How scoring works

- A merged PR by a linked player is one event. Bots (`[bot]` logins) and unlinked authors are skipped.
- A revert PR (`Reverts owner/repo#12`) or a `git revert` commit takes back the points of the PR it undoes.
- Direct commits to a default branch (no PR) are grouped per person, per repository, per finished day, and the judge
  splits each group into features.
- Webhook deliveries are verified with `X-Hub-Signature-256` and deduplicated by delivery id; the reconcile pass
  catches anything a webhook missed, with two days of overlap.

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| Test: "The GitHub App is not installed on ..." | Install the App on the organization (step 4). |
| Test: HTTP 401 | The token expired or the private key is wrong; replace it. |
| Webhook deliveries fail with 401 in GitHub | The webhook secret in GitHub and in Ranked differ. |
| A player's PRs do not score | Check their linked login on the user dashboard and that the repository is in scope. |
