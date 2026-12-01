#!/usr/bin/env bash
# The simplest way to run the collection headless (as in qa_academy): install, then run.
# Only Node.js is needed; the API must be up (make stack-up). Pass --admin for the Admin folder.
set -euo pipefail
cd "$(dirname "$0")"
npm ci --no-audit --no-fund
node run.js "$@"
