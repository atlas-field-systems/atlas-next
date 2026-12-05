#!/bin/sh
set -eu

set -- 'shared/*.test.ts' 'shared/observation-area/*.test.ts' 'fieldlink-codec/**/*.test.ts' 'protocol/**/*.test.ts' 'core/**/*.test.ts' 'gateway/**/*.test.ts' 'interface/testing/*.test.mjs' 'scripts/*.test.mjs'
if [ -n "${ATLAS_TEST_ARTIFACT_DIR:-}" ]; then
  mkdir -p "$ATLAS_TEST_ARTIFACT_DIR"
  printf '%s\n' "Commit $(git rev-parse --verify HEAD 2>/dev/null || printf 'unknown')" \
    'From the repository root, run:' \
    '  npm ci' \
    '  uv run --script fieldlink-codec/fetch-model.py' \
    '  npm run check:node' \
    'To rerun a single file from node.xml, run node --test <repository-relative file>.' \
    > "$ATLAS_TEST_ARTIFACT_DIR/rerun-node.txt"
  set -- --test-reporter=spec --test-reporter-destination=stdout \
    --test-reporter=junit --test-reporter-destination="$ATLAS_TEST_ARTIFACT_DIR/node.xml" "$@"
fi
exec node --test "$@"
