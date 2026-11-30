#!/usr/bin/env bash
# Sets up Gmail push for Ranked's Google connector in your Google Cloud project: a Pub/Sub topic Gmail may publish to,
# a service account whose OIDC tokens prove that push requests come from your subscription, and a push subscription
# to ${APP_URL}/hooks/google/gmail. Dry run by default (prints the gcloud commands); --apply runs them. Idempotent.
#
#   PROJECT=northwind-ranked APP_URL=https://ranked.northwind.example sh server/scripts/google-pubsub.sh [--apply]
#
# PROJECT must be the project of the API client that calls users.watch: the OAuth client the admin entered (per-user
# OAuth), or the service account's project (domain-wide delegation). Gmail refuses a topic in any other project
# ("Invalid topicName does not match projects/<project>/topics/*").
set -euo pipefail
APPLY=0
case "${1:-}" in
  "") ;;
  --apply) APPLY=1 ;;
  *) echo "Usage: $0 [--apply]" >&2; exit 2 ;;
esac
if (( $# > 1 )); then echo "Usage: $0 [--apply]" >&2; exit 2; fi
if [[ -z "${PROJECT:-}" || -z "${APP_URL:-}" ]]; then echo "Set PROJECT (Google Cloud project id) and APP_URL (public https origin)" >&2; exit 2; fi
BASE="${APP_URL%/}"
TOPIC_NAME="${TOPIC_NAME:-ranked-gmail}"
TOPIC="projects/$PROJECT/topics/$TOPIC_NAME"
ACCOUNT_NAME="${ACCOUNT_NAME:-ranked-gmail-push}"
ACCOUNT="$ACCOUNT_NAME@$PROJECT.iam.gserviceaccount.com"
ENDPOINT="$BASE/hooks/google/gmail"
SUBSCRIPTION="${SUBSCRIPTION:-ranked-gmail}"

run() {
  printf '+ '; printf '%q ' "$@"; printf '\n'
  if (( APPLY )); then "$@"; fi
}
run gcloud services enable pubsub.googleapis.com --project "$PROJECT"
# Ensure the Pub/Sub service agent exists even on a project with no previous subscription.
run gcloud beta services identity create --service=pubsub.googleapis.com --project "$PROJECT"
if (( APPLY )); then
  NUMBER=$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')
else
  echo '+ PROJECT_NUMBER=$(gcloud projects describe '"$PROJECT"' --format="value(projectNumber)")'
  NUMBER='<PROJECT_NUMBER>'
fi
if (( ! APPLY )) || ! gcloud pubsub topics describe "$TOPIC" --project "$PROJECT" >/dev/null 2>&1; then
  if (( ! APPLY )); then echo '# Create only if the topic does not exist.'; fi
  run gcloud pubsub topics create "$TOPIC" --project "$PROJECT"
fi
# Gmail publishes as this Google-owned account.
run gcloud pubsub topics add-iam-policy-binding "$TOPIC" --project "$PROJECT" \
  --member=serviceAccount:gmail-api-push@system.gserviceaccount.com --role=roles/pubsub.publisher
if (( ! APPLY )) || ! gcloud iam service-accounts describe "$ACCOUNT" --project "$PROJECT" >/dev/null 2>&1; then
  if (( ! APPLY )); then echo '# Create only if the service account does not exist.'; fi
  run gcloud iam service-accounts create "$ACCOUNT_NAME" --project "$PROJECT" --display-name="Ranked Gmail push"
fi
# Pub/Sub must mint the push identity's OIDC tokens. Grant on that account, not the whole project.
run gcloud iam service-accounts add-iam-policy-binding "$ACCOUNT" --project "$PROJECT" \
  --member="serviceAccount:service-$NUMBER@gcp-sa-pubsub.iam.gserviceaccount.com" --role=roles/iam.serviceAccountTokenCreator
if (( APPLY )); then
  if gcloud pubsub subscriptions describe "$SUBSCRIPTION" --project "$PROJECT" >/dev/null 2>&1; then
    run gcloud pubsub subscriptions modify-push-config "$SUBSCRIPTION" --project "$PROJECT" \
      --push-endpoint="$ENDPOINT" --push-auth-service-account="$ACCOUNT" --push-auth-token-audience="$ENDPOINT"
  else
    run gcloud pubsub subscriptions create "$SUBSCRIPTION" --project "$PROJECT" --topic="$TOPIC" \
      --push-endpoint="$ENDPOINT" --push-auth-service-account="$ACCOUNT" --push-auth-token-audience="$ENDPOINT"
  fi
else
  echo '# Create if missing; otherwise modify-push-config with the same push flags (without --topic).'
  run gcloud pubsub subscriptions create "$SUBSCRIPTION" --project "$PROJECT" --topic="$TOPIC" \
    --push-endpoint="$ENDPOINT" --push-auth-service-account="$ACCOUNT" --push-auth-token-audience="$ENDPOINT"
fi
cat <<VALUES

In Ranked, Admin > Connectors > Google:
  Push notifications:            on
  Gmail Pub/Sub topic:           $TOPIC
  Pub/Sub push service account:  $ACCOUNT
VALUES
if (( ! APPLY )); then echo 'Dry run only; rerun with --apply to configure Pub/Sub.'; fi
