#!/bin/sh
# Writes .env with fresh random secrets. Refuses to overwrite an existing one.
set -eu
cd "$(dirname "$0")/.."
if [ -e .env ]; then
  echo ".env already exists; not touching it." >&2
  exit 1
fi
rand() { od -An -tx1 -N"$1" /dev/urandom | tr -d ' \n'; }
APP_URL="${1:-http://localhost:3000}"
umask 077
cat > .env <<EOF
APP_URL=$APP_URL
APP_SECRET=$(rand 32)
POSTGRES_PASSWORD=$(rand 24)
EOF
echo "Wrote .env (APP_URL=$APP_URL). Next: docker compose up -d && docker compose logs app | grep -A2 'not set up'"
