#!/bin/sh
set -eu
if ! command -v uv >/dev/null; then
  if [ -n "${CI:-}" ]; then echo 'CI requires uv' >&2; exit 1; fi
  echo 'Skipping Python checks (uv unavailable)'
  exit 0
fi
cd simulations
uv sync --locked
uv run --no-sync ruff check .
uv run --no-sync ruff format --check .
uv run --no-sync python ../scripts/check-operator-request.py
uv run --no-sync pyright
uv run --no-sync pytest -q --check-scenario-coverage
uv run --no-sync python runner.py registration
