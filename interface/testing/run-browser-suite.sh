#!/usr/bin/env bash
# Start a fresh demo, wait until it serves the map, then run the browser suite against it.
# CI and local runs both use this script.
set -euo pipefail
cd "$(dirname "$0")/../.."

export ATLAS_INTERFACE_PORT="${ATLAS_INTERFACE_PORT:-4173}"
export ATLAS_INTERFACE_URL="${ATLAS_INTERFACE_URL:-http://127.0.0.1:$ATLAS_INTERFACE_PORT}"
export ATLAS_TEST_ARTIFACT_DIR="${ATLAS_TEST_ARTIFACT_DIR:-$(mktemp -d "${TMPDIR:-/tmp}/atlas-browser.XXXXXX")}"
mkdir -p "$ATLAS_TEST_ARTIFACT_DIR"

setsid uv run --locked --project simulations python interface/testing/demo.py \
  > "$ATLAS_TEST_ARTIFACT_DIR/demo.log" 2>&1 &
demo=$!
trap 'kill -- "-$demo" 2>/dev/null || true; wait "$demo" 2>/dev/null || true' EXIT
deadline=$((SECONDS + 90))
until grep -Fq "$ATLAS_INTERFACE_URL/" "$ATLAS_TEST_ARTIFACT_DIR/demo.log" &&
  curl --fail --silent --max-time 2 "$ATLAS_INTERFACE_URL/map" > /dev/null; do
  if ! kill -0 "$demo" 2>/dev/null || (( SECONDS >= deadline )); then
    cat "$ATLAS_TEST_ARTIFACT_DIR/demo.log"
    exit 1
  fi
  sleep 1
done
npm run test:browser -w interface
