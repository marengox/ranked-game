#!/usr/bin/env bash
# Cold-start Docker Compose E2E smoke test:
# 1. init-env.sh -> docker compose up -d --build --wait
# 2. health, CSP, setup wizard API, encrypted secret, /play/, setup-link
# 3. container recreate (docs/upgrades.md)
# 4. pg_dump -> full volume wipe -> pg_restore -> secret decryption check (docs/backups.md)
set -euo pipefail

cd "$(dirname "$0")/.."
APP_URL="http://127.0.0.1:3000"
DUMP_FILE="$(mktemp -t ranked-compose-e2e.XXXXXX.dump)"
CREATED_ENV=0

cleanup() {
  local code=$?
  if [ "$code" -ne 0 ]; then
    echo "=== compose-e2e failed (exit $code); container status & logs ===" >&2
    docker compose ps >&2 || true
    docker compose logs --tail=100 >&2 || true
  fi
  docker compose down -v --remove-orphans >/dev/null 2>&1 || true
  rm -f "$DUMP_FILE"
  if [ "$CREATED_ENV" -eq 1 ]; then
    rm -f .env
  fi
}
trap cleanup EXIT

if [ -e .env ]; then
  echo "Refusing to run compose-e2e.sh when .env already exists." >&2
  exit 1
fi

echo "==> 1. Generating .env and booting Docker Compose stack"
./scripts/init-env.sh "$APP_URL"
CREATED_ENV=1
docker compose up -d --build --wait

echo "==> 2. Checking /api/health, web SPA CSP, /api/setup/status, /api/branding, /play/"
health="$(curl -fsS "$APP_URL/api/health")"
echo "health: $health"
node -e 'const h = JSON.parse(process.argv[1]); if (!h.ok) process.exit(1);' "$health"

headers="$(curl -fsSI "$APP_URL/")"
echo "$headers" | grep -qi "content-security-policy:.*form-action 'self' https://github.com"

status_json="$(curl -fsS "$APP_URL/api/setup/status")"
node -e 'const s = JSON.parse(process.argv[1]); if (s.complete !== false) process.exit(1);' "$status_json"

curl -fsS "$APP_URL/api/branding" >/dev/null
curl -fsS "$APP_URL/play/" | grep -qi "<!doctype html"

echo "==> 3. Extracting setup link from logs and saving company + encrypted OAuth secret"
token=""
for _ in $(seq 1 20); do
  token="$(docker compose logs app 2>&1 | sed -n 's/.*\/setup?token=\([A-Za-z0-9_-]*\).*/\1/p' | tail -n 1 || true)"
  [ -n "$token" ] && break
  sleep 1
done
if [ -z "$token" ]; then
  echo "Could not find printed setup token in docker compose logs app" >&2
  exit 1
fi

curl -fsS -X POST "$APP_URL/api/setup/check" \
  -H "Content-Type: application/json" -H "Origin: $APP_URL" \
  -d "{\"token\":\"$token\"}" >/dev/null

curl -fsS -X POST "$APP_URL/api/setup/company" \
  -H "Content-Type: application/json" -H "Origin: $APP_URL" \
  -d "{\"token\":\"$token\",\"name\":\"Compose E2E Co\",\"timezone\":\"UTC\",\"description\":\"Docker Compose E2E test company\"}" >/dev/null

curl -fsS -X POST "$APP_URL/api/setup/login" \
  -H "Content-Type: application/json" -H "Origin: $APP_URL" \
  -d "{\"token\":\"$token\",\"provider\":\"google\",\"clientId\":\"compose-e2e-client\",\"clientSecret\":\"compose-e2e-client-secret\"}" >/dev/null

echo "==> 4. Testing container recreate and setup-link CLI (docs/upgrades.md)"
docker compose up -d --force-recreate --wait app
recovery_token="$(docker compose exec -T app npm run setup-link | sed -n 's/.*\/setup?token=\([A-Za-z0-9_-]*\).*/\1/p' | tail -n 1)"
if [ -z "$recovery_token" ]; then
  echo "npm run setup-link did not print a recovery token" >&2
  exit 1
fi

recreate_check="$(curl -fsS -X POST "$APP_URL/api/setup/check" \
  -H "Content-Type: application/json" -H "Origin: $APP_URL" \
  -d "{\"token\":\"$recovery_token\"}")"
node -e '
  const r = JSON.parse(process.argv[1]);
  if (r.company?.name !== "Compose E2E Co" || r.login?.google?.secretSet !== true) {
    console.error("Unexpected setup/check after recreate:", r);
    process.exit(1);
  }
' "$recreate_check"

echo "==> 5. Rehearsing backup, full volume wipe, and restore (docs/backups.md)"
docker compose exec -T db pg_dump -U ranked -Fc ranked > "$DUMP_FILE"
list_lines="$(docker compose exec -T db pg_restore --list < "$DUMP_FILE" | wc -l | tr -d ' ')"
if [ "$list_lines" -lt 10 ]; then
  echo "Unexpectedly small pg_restore --list ($list_lines lines)" >&2
  exit 1
fi

docker compose down -v
docker compose up -d --wait db
docker compose exec -T db pg_restore -U ranked -d ranked \
  --single-transaction --exit-on-error --no-owner < "$DUMP_FILE"

migrations="$(docker compose exec -T db psql -U ranked -d ranked -t -A -c 'SELECT count(*) FROM schema_migrations;')"
echo "Restored schema_migrations count: $migrations"
if [ "$migrations" -lt 10 ]; then
  echo "Expected at least 10 restored migrations, got $migrations" >&2
  exit 1
fi

docker compose up -d --wait app
curl -fsS "$APP_URL/api/health" >/dev/null

restored_token="$(docker compose exec -T app npm run setup-link | sed -n 's/.*\/setup?token=\([A-Za-z0-9_-]*\).*/\1/p' | tail -n 1)"
restored_check="$(curl -fsS -X POST "$APP_URL/api/setup/check" \
  -H "Content-Type: application/json" -H "Origin: $APP_URL" \
  -d "{\"token\":\"$restored_token\"}")"
node -e '
  const r = JSON.parse(process.argv[1]);
  if (r.company?.name !== "Compose E2E Co" || r.login?.google?.secretSet !== true) {
    console.error("Unexpected setup/check after restore:", r);
    process.exit(1);
  }
' "$restored_check"

echo "==> 6. Verifying AES-256-GCM secret decryption after restore"
docker compose exec -T app node --input-type=module -e '
  import { loadConfig } from "./server/src/core/config.js";
  import { openDatabase } from "./server/src/core/db.js";
  import { createKeys } from "./server/src/core/crypto.js";
  import { revealSecret } from "./server/src/core/secrets.js";
  const cfg = loadConfig();
  const db = await openDatabase(cfg.databaseUrl);
  const val = await revealSecret(db, createKeys(cfg.appSecret), "auth.google.clientSecret");
  await db.close();
  if (val !== "compose-e2e-client-secret") {
    console.error("Decrypted secret mismatch");
    process.exit(1);
  }
  console.log("AES-256-GCM decryption verified after full volume wipe + pg_restore.");
'

echo "compose-e2e: ALL CHECKS PASSED"
