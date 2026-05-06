#!/usr/bin/env bash
# Run Yobbul load tests with k6.
# Usage:
#   ./load-tests/run.sh estimate          # HTTP estimate only
#   ./load-tests/run.sh tracking          # WebSocket tracking only
#   ./load-tests/run.sh combined          # Both scenarios (default)
#   ./load-tests/run.sh combined --json   # Also emit JSON raw results

set -euo pipefail

cd "$(dirname "$0")/.."

SCENARIO="${1:-combined}"
EXTRA_FLAGS="${2:-}"

: "${API_URL:=http://localhost:3002}"
: "${AUTH_URL:=http://localhost:3001}"
: "${TRACKING_URL:=ws://localhost:3003/tracking}"
: "${LOAD_TEST_TOKEN:=}"

mkdir -p load-tests/results

# ── Pre-flight: check k6 is installed ────────────────────────────────────────
if ! command -v k6 &>/dev/null; then
  echo "Error: k6 is not installed."
  echo "Install: https://k6.io/docs/get-started/installation/"
  exit 1
fi

# ── Warn if no JWT is provided ────────────────────────────────────────────────
if [[ -z "$LOAD_TEST_TOKEN" ]]; then
  echo "Warning: LOAD_TEST_TOKEN is not set. Requests will fail if the API requires auth."
  echo "Generate a token: LOAD_TEST_TOKEN=\$(npx ts-node scripts/generate-load-test-token.ts)"
fi

echo ""
echo "Starting load test: $SCENARIO"
echo "  API_URL:      $API_URL"
echo "  TRACKING_URL: $TRACKING_URL"
echo ""

# ── Select test file ──────────────────────────────────────────────────────────
case "$SCENARIO" in
  estimate)  FILE="load-tests/estimate.js" ;;
  tracking)  FILE="load-tests/tracking-ws.js" ;;
  combined)  FILE="load-tests/combined.js" ;;
  *)
    echo "Unknown scenario: $SCENARIO. Choose: estimate | tracking | combined"
    exit 1
    ;;
esac

# ── Run ───────────────────────────────────────────────────────────────────────
k6 run \
  --env API_URL="$API_URL" \
  --env AUTH_URL="$AUTH_URL" \
  --env TRACKING_URL="$TRACKING_URL" \
  --env LOAD_TEST_TOKEN="$LOAD_TEST_TOKEN" \
  $EXTRA_FLAGS \
  "$FILE"

echo ""
echo "Reports written to load-tests/results/"
