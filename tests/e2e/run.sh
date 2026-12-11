#!/usr/bin/env bash
# Starts the API+site and the app bundle, runs both browser suites, always cleans up.
# Needs: node ≥ 22, python3, `pip install playwright && playwright install chromium`
set -euo pipefail
cd "$(dirname "$0")/../.."
pids=()
cleanup() { for p in "${pids[@]:-}"; do kill "$p" 2>/dev/null || true; done; }
trap cleanup EXIT

export IP_HASH_SECRET=e2e RATE_LIMIT_CREATE_PER_MIN=100 RATE_LIMIT_CREATE_PER_HOUR=1000 RATE_LIMIT_ATTACH_PER_HOUR=100
PORT=8899 ALLOWED_ORIGINS=http://localhost:8901 node server/standalone.mjs >/tmp/es-server.log 2>&1 & pids+=($!)
SITE_URL=http://localhost:8899 node scripts/build-app.mjs
python3 -m http.server 8901 --directory dist/app >/dev/null 2>&1 & pids+=($!)
sleep 2
python3 tests/e2e/web.py
python3 tests/e2e/app.py
python3 tests/e2e/features.py
