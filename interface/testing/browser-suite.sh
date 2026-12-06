#!/bin/sh
set -eu
: "${ATLAS_INTERFACE_URL:?Set ATLAS_INTERFACE_URL to a fresh demo URL}"
if [ -z "${ATLAS_TEST_ARTIFACT_DIR:-}" ]; then
  ATLAS_TEST_ARTIFACT_DIR=$(mktemp -d "${TMPDIR:-/tmp}/atlas-browser.XXXXXX")
fi
mkdir -p "$ATLAS_TEST_ARTIFACT_DIR"
export ATLAS_TEST_ARTIFACT_DIR
printf 'Browser artifacts in %s\n' "$ATLAS_TEST_ARTIFACT_DIR"
printf '%s\n' "Commit $(git rev-parse HEAD)" \
  'From the repository root, run npm run check:browser to rerun the suite against a fresh demo.' \
  'To rerun one case, run node --test interface/testing/<file>.spec.mjs from the repository root.' \
  > "$ATLAS_TEST_ARTIFACT_DIR/rerun-browser.txt"
exec node --test --test-concurrency=1 ${ATLAS_BROWSER_SHARD:+"--test-shard=$ATLAS_BROWSER_SHARD"} \
  --test-reporter=spec --test-reporter-destination=stdout \
  --test-reporter=junit --test-reporter-destination="$ATLAS_TEST_ARTIFACT_DIR/browser.xml" testing/*.spec.mjs
