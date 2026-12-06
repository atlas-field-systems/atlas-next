#!/bin/sh
set -eu
if ! command -v uv >/dev/null; then
  if [ -n "${CI:-}" ]; then echo 'CI requires uv' >&2; exit 1; fi
  echo 'Skipping Python checks (uv unavailable)'
  exit 0
fi
set -- --check-scenario-coverage
if [ -n "${ATLAS_TEST_ARTIFACT_DIR:-}" ]; then
  mkdir -p "$ATLAS_TEST_ARTIFACT_DIR"
  ATLAS_TEST_ARTIFACT_DIR=$(cd "$ATLAS_TEST_ARTIFACT_DIR" && pwd -P)
  export ATLAS_TEST_ARTIFACT_DIR
  printf '%s\n' "Commit $(git rev-parse --verify HEAD 2>/dev/null || printf 'unknown')" \
    'From the repository root, run npm ci and npm run check:python.' \
    'To rerun one case from pytest.xml, run uv run pytest <file>::<test> from simulations/.' \
    > "$ATLAS_TEST_ARTIFACT_DIR/rerun-python.txt"
  set -- "$@" -o junit_family=xunit1 "--junitxml=$ATLAS_TEST_ARTIFACT_DIR/pytest.xml"
fi
cd simulations
uv sync --locked
uv run --no-sync ruff check .
uv run --no-sync ruff format --check .
uv run --no-sync python ../scripts/check-operator-request.py
uv run --no-sync pyright
uv run --no-sync pytest -q -n auto "$@"
uv run --no-sync python runner.py registration
