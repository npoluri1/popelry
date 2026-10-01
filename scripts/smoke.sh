#!/usr/bin/env bash
#
# End-to-end smoke test for the AI intake flow.
#
# This is what "test it end to end" means without a device: it starts from the
# same HTTP surface the apps call and asserts the behaviour the FSD treats as
# non-negotiable — an emergency halts the flow and routes out, AI is always
# labelled, and a normal request comes back classified.
#
# It needs no Postgres, no Redis and no Docker. With the backend down it checks
# the AI platform alone and reports the backend as skipped.
#
#   make dev-ai     # in one terminal
#   make smoke      # in another
#
# Override the targets with AI_URL / BACKEND_URL.

set -uo pipefail

AI_URL="${AI_URL:-http://localhost:8000}"
BACKEND_URL="${BACKEND_URL:-http://localhost:8080}"

# Fixed temp paths are reused across runs. Clear them up front: a curl that
# fails to connect leaves the file from the previous run in place, and the
# assertions below then read a stale body and report a pass for a service that
# is not running.
rm -f /tmp/popelry-backend-health.json /tmp/popelry-catalog.json

pass=0
fail=0

ok() { printf '  \033[32mPASS\033[0m %s\n' "$1"; pass=$((pass + 1)); }
bad() { printf '  \033[31mFAIL\033[0m %s\n' "$1"; fail=$((fail + 1)); }
skip() { printf '  \033[33mSKIP\033[0m %s\n' "$1"; }

# Substring match via `case`, not `printf | grep -q`. A pipe here can fail on
# SIGPIPE when grep exits early, which reports a passing assertion as a failure.
expect_contains() {
  case "$2" in
    *"$3"*) ok "$1" ;;
    *) bad "$1 (expected to contain: $3)" ;;
  esac
}

post_intake() {
  curl -fsS -X POST "$AI_URL/internal/v1/intake" \
    -H 'Content-Type: application/json' \
    -d "$1" 2>/dev/null || true
}

printf '\nAI platform: %s\n' "$AI_URL"

health="$(curl -fsS "$AI_URL/health" 2>/dev/null || true)"
if [ -z "$health" ]; then
  bad "AI platform is reachable — start it with 'make dev-ai'"
else
  expect_contains "liveness reports ok" "$health" '"status":"ok"'

  # --- Emergency: the flow must halt and route out -------------------------
  emergency="$(post_intake '{"text":"my house is on fire","country_code":"SG","emergency_numbers":{"fire":"995","police":"999"}}')"
  expect_contains "emergency returns EMERGENCY_GUIDANCE" "$emergency" 'EMERGENCY_GUIDANCE'
  expect_contains "emergency halts the flow" "$emergency" '"flow_halted":true'
  expect_contains "emergency is still labelled as AI" "$emergency" '"disclosure":"ai_assistant"'
  expect_contains "emergency carries a local number" "$emergency" '995'

  # --- Normal request: classified, disclosed, revalidated ------------------
  normal="$(post_intake '{"text":"my car is making a strange noise","country_code":"SG"}')"
  expect_contains "intake is always labelled as AI" "$normal" '"disclosure":"ai_assistant"'
  expect_contains "intake returns an intent" "$normal" '"intent":'
  expect_contains "intake reports the provider and latency" "$normal" '"latency_ms":'
  expect_contains "intake result was revalidated server-side" "$normal" '"revalidation_notes":'
fi

printf '\nBackend: %s\n' "$BACKEND_URL"

# Reachability is read from the status code, not from `curl -f`. A backend that
# is up but unhealthy answers 503, and `-f` turns that into an empty body —
# which reads as "not running" and hides the exact failure this test exists to
# catch. 000 means no connection was made at all.
# `curl -w` already prints `000` on a failed connection, and the command exits
# non-zero. A trailing `|| echo '000'` therefore appended a *second* `000`,
# producing `000000`, which never matches the `= "000"` guard below — so a dead
# backend fell through and its health was read from a stale file.
backend_code="$(curl -sS -o /tmp/popelry-backend-health.json -w '%{http_code}' \
  "$BACKEND_URL/actuator/health" 2>/dev/null)"
backend_code="${backend_code:-000}"

if [ "$backend_code" = "000" ]; then
  skip "backend not running (start it with 'make up-apps')"
else
  backend_health="$(cat /tmp/popelry-backend-health.json 2>/dev/null || true)"
  expect_contains "backend health is UP" "$backend_health" '"status":"UP"'

  # The AI platform reads its catalog from here. If this 403s for the AI
  # platform, every classification key is silently discarded.
  catalog_code="$(curl -sS -o /tmp/popelry-catalog.json -w '%{http_code}' \
    -H 'X-Internal-Call: ai-platform' "$BACKEND_URL/internal/catalog/keys" 2>/dev/null)"
  catalog_code="${catalog_code:-000}"
  case "$catalog_code" in
    200) ok "internal catalog is served to the AI platform" ;;
    *) bad "internal catalog returned HTTP $catalog_code for the AI platform" ;;
  esac

  catalog="$(cat /tmp/popelry-catalog.json 2>/dev/null || true)"
  expect_contains "catalog contains the Wave 1 categories" "$catalog" 'AI_TECHNOLOGY'
fi

printf '\n%d passed, %d failed\n\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
