#!/usr/bin/env bash
# The CI pipeline on this machine: the same steps as .github/workflows/api-tests.yml, against the
# local dev stack (started here if it isn't running). Never anything but dev.
#
#   scripts/pipeline.sh                      everything but admin
#   INCLUDE=p1 scripts/pipeline.sh           a tag selection (p1, p1ORp2, playlists, playlistsANDhappy)
#   ADMIN=true scripts/pipeline.sh           admin cases too
#   KNOWN_ISSUES=fail scripts/pipeline.sh    the known API differences fail the run
#   PARALLEL=4 (default)                     parallel Newman runs
set -euo pipefail
cd "$(dirname "$0")/.."

INCLUDE="${INCLUDE:-}"
ADMIN="${ADMIN:-false}"
PARALLEL="${PARALLEL:-4}"
export KNOWN_ISSUES="${KNOWN_ISSUES:-xfail}"

step() { printf '\n\033[1;35m▶ %s\033[0m\n' "$*"; }

step "1/7 Install the pinned dependencies (package-lock.json)"
npm ci --no-audit --no-fund

step "2/7 Static checks: lint, collections up to date, design coverage"
make --no-print-directory lint
node scripts/build.js --check
if node scripts/coverage.js >/dev/null; then echo "Every design case has a Postman case."
else rc=$?; [[ $rc == 2 ]] && echo "Design not found next to this repo: coverage check skipped." || exit $rc; fi

step "3/7 Framework self-tests (no API)"
node --test selftest/

step "4/7 Dev stack"
scripts/dev-stack.sh up

step "5/7 API tests (Newman, $PARALLEL parallel runs)"
args=(--parallel "$PARALLEL")
[[ "$ADMIN" == true ]] && args+=(--admin)
[[ -n "$INCLUDE" ]] && args+=(--include "$INCLUDE")
# A failing case must not stop the reports: the quality gate below decides.
set +e
node scripts/run.js "${args[@]}"
status=$?
set -e

step "6/7 Reports"
if command -v npx >/dev/null; then
  npx --yes allure@3 generate reports/allure-results || echo "Allure report skipped (npx failed)"
fi
echo "Allure: reports/allure-report/index.html · htmlextra: reports/html/*.html · JUnit: reports/junit/*.xml"

step "7/7 Quality gate"
if [[ $status == 0 ]]; then echo "✅ passed (summary: reports/summary.md)"; else echo "❌ failed (summary: reports/summary.md)"; fi
exit $status
