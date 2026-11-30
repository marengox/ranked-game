#!/bin/sh
# Fails if anything specific to the company Ranked came from leaks into the repository: names, domains, people, accounts.
# Run by CI. Allowed: the copyright holder in LICENSE, the project's own repository/image URL, PLAN.md's porting notes.
set -eu
cd "$(dirname "$0")/.."
PATTERN='marengo|marengox|zenodea|iamgadmarconi|EmilAres|zeno@|gad@|emil@|\bZeno\b|\bGad\b|\bEmil\b|gbrain|openclaw|C0CGBELRX7B'
hits=$(git ls-files -z | grep -zv -e '^scripts/check-clean.sh$' -e '^PLAN.md$' -e '^LICENSE$' -e 'package-lock.json$' \
  | xargs -0 grep -n -I -i -E "$PATTERN" \
  | sed -E 's#(github\.com|ghcr\.io)/marengox/ranked-game##g' \
  | grep -i -E "$PATTERN" || true)
if [ -n "$hits" ]; then
  echo "$hits"
  echo "check-clean: company-specific strings found (above). Replace them with neutral examples." >&2
  exit 1
fi
echo "check-clean: ok"
