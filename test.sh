#!/usr/bin/env bash
# The simplest way to run the suite (as in qa_academy): install, then run everything but admin
# against the local dev stack. Only Node.js is needed; the API must be up (make stack-up).
set -euo pipefail
cd "$(dirname "$0")"
npm ci --no-audit --no-fund
node scripts/run.js "$@"
