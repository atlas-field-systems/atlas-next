# Python in the repo

Research for issue #40. Question: how Python fits into this TypeScript-on-Node monorepo for a new root folder `simulations/` (ADR-0015, ADR-0020, D96, D101, D105).

Status: research only. Every recommendation here is **proposed**. Only the owner decides.

Checked on 2026-11-27. Versions come from the PyPI JSON API (`https://pypi.org/pypi/<name>/json`) on that date. "Tried" means run in a throwaway project against this repo's real `protocol/definitions/`, using uv 0.13.10 on Linux.

## Summary (proposed)

- **Tool:** uv. One `simulations/pyproject.toml`, one committed `simulations/uv.lock`, one `simulations/.python-version` pinned to `3.14`.
- **TUI:** Textual 8.x, tested with `App.run_test()` and `Pilot`. Use snapshot tests sparingly: the plugin is stale (see below).
- **Protocol:** `jsonschema` with an explicit `Draft7Validator` and a `referencing.Registry` of the five `urn:atlas:*` definitions. This matches what Ajv does today.
- **Checks:** ruff (lint and format), pyright (types), pytest (tests). One small script, `scripts/check-python.mjs`, runs them from `npm run check`. It skips locally when uv is missing, the same way the Compose test skips without Docker. CI installs uv and fails if it is missing.
- **Cost:** a cached CI run adds a few seconds. Locally, contributors who touch only TypeScript need nothing new.

## 1. Package and environment tool

### Options

| Tool | Lockfile | Installs Python itself | Notes |
| --- | --- | --- | --- |
| uv 0.13.10 | `uv.lock`, cross-platform | Yes, from `.python-version` | One static binary. Official GitHub Action. |
| Poetry 2.5.2 | `poetry.lock` | No (needs pyenv or similar) | Mature, slower, Python must already be on the machine. |
| PDM 2.29.7 | `pdm.lock` | Yes (via python-build-standalone) | Smaller community than uv or Poetry. |
| pip + venv + `requirements.txt` | Only with pip-tools | No | No project tool; most manual steps. |

### How uv works for this repo

- **Install on a fresh clone:** `curl -LsSf https://astral.sh/uv/install.sh | sh`, or `brew install uv`, `winget`, `pipx install uv` ([uv installation docs](https://docs.astral.sh/uv/getting-started/installation/)). A version can be pinned in the URL (`https://astral.sh/uv/0.13.10/install.sh`).
- **Python version:** uv reads `.python-version` in the project and its parents, and "by default, uv will automatically download Python versions if they cannot be found on the system" ([Python versions](https://docs.astral.sh/uv/concepts/python-versions/)). No system Python is needed.
- **Lockfile:** `uv.lock`. `uv sync --locked` and `uv run --locked` fail instead of re-locking when the lockfile is out of date; `uv lock --check` checks it alone ([Syncing and locking](https://docs.astral.sh/uv/concepts/projects/sync/)).
- **From the repo root:** `uv run --project simulations ...` runs inside `simulations/` without `cd` (confirmed in `uv run --help`).
- **CI:** the official action is `astral-sh/setup-uv` (v9.0.0 on the docs page), with `version:` to pin uv and `enable-cache: true` for its cache. The docs recommend `uv python install` (respects the pinned version) then `uv sync --locked ...` then `uv run pytest` ([GitHub Actions guide](https://docs.astral.sh/uv/guides/integration/github/)).

### Tried

- `uv sync --locked` with an empty cache, including downloading CPython: 2.7 s. With a warm cache: 0.16 s. The environment with Textual, jsonschema and all dev tools is 138 MB.
- The lockfile for the full set below is 744 lines.

### Python version

- Current CPython lines available through uv: 3.13.18, 3.14.10, 3.15.2 (3.16 is alpha).
- Textual 8.2.8 declares `>=3.9,<4.0` and lists classifiers up to 3.14. jsonschema 4.26.0 and referencing 0.37.0 need `>=3.10`.
- Tried: the full test set below passed on 3.13 and 3.14.
- **Proposed:** pin `3.14` in `.python-version` and `requires-python = ">=3.14"`. It is the newest line Textual lists. Move to 3.15 once Textual lists it.

## 2. Textual for the Simulator TUI

- **Version:** 8.2.8 (2026-06-30), MIT, marked "Production/Stable", typed (`Typing :: Typed`), runs on Linux, macOS and Windows (PyPI metadata).
- **Fit for a small TUI:** a Scenario picker with a settings form and a run view maps onto stock widgets (lists, inputs, buttons, a log view). It is a bigger dependency than a plain prompt library, but it is the only Python TUI framework here with first-party headless testing.
- **Testing** ([Textual testing guide](https://textual.textualize.io/guide/testing/)):
  - `app.run_test()` runs the app "in headless mode" and returns a `Pilot`.
  - `pilot.press(...)`, `pilot.click(selector)`, `pilot.pause()`; terminal size via `run_test(size=(w, h))`, default 80x24.
  - Async tests use `pytest-asyncio` (`@pytest.mark.asyncio`, or `asyncio_mode = auto`).
  - Snapshot tests use the `pytest-textual-snapshot` plugin and its `snap_compare` fixture. They "always fail on the first run"; accept with `pytest --snapshot-update`. The guide says they "work well in CI on all supported operating systems". Tried: snapshots land in `tests/__snapshots__/` as SVG.
- **Risk found: the snapshot plugin is stale.**
  - Latest `pytest-textual-snapshot` is 1.1.0 (2025-01-23). It pins `syrupy==4.8.0`, and syrupy 4.8.0 requires `pytest<9`.
  - With pytest 9.2.0, uv silently resolved `pytest-textual-snapshot` down to 1.0.0 (2024-07-22), which leaves syrupy unpinned (7.0.3). It worked in a tried test, but it is an old plugin on a fallback resolution.
  - **Proposed:** test the TUI with Pilot assertions on what the user sees (widget text, which screen is open). Add snapshot tests only if layout regressions become a real problem, and pin the plugin if so.
- Tried: a Pilot test (click a button, assert a label changed) and one snapshot test both passed under pytest 9.2.0, pytest-asyncio 1.5.0, Textual 8.2.8.

## 3. Checking Protocol records with `jsonschema`

### What the definitions use

Scanned all 15 files in `protocol/definitions/`:

- **No `$schema` key** in any file. Five files have an `$id`: `urn:atlas:asset-description`, `urn:atlas:setting`, `urn:atlas:observation`, `urn:atlas:command`, `urn:atlas:task-state-report`.
- **Keywords:** `type`, `properties`, `required`, `additionalProperties`, `const`, `enum`, `oneOf`, `if`/`then`, `items` (single schema), `minItems`, `maxItems`, `uniqueItems`, `minLength`, `minimum`, `maximum`, `exclusiveMaximum` (numeric), `pattern` (`\S`), `definitions`, `$ref`, `$id`, `description`. No `format`.
- **`$ref` targets:** local (`#/definitions/position`) and cross-file by URN (`urn:atlas:command`, `urn:atlas:task-state-report#/properties/state`, ...). No `$ref` has sibling keywords.
- **Effective draft: draft-07.** `protocol/index.ts` uses `new Ajv()` from `ajv`, and Ajv's default export is draft-07 ([Ajv: JSON Schema drafts](https://ajv.js.org/json-schema.html)). `definitions` (not `$defs`), numeric `exclusiveMaximum` and `if`/`then` are all draft-07 keywords.

### What `jsonschema` supports

- Drafts 3, 4, 6, 7, 2019-09 and 2020-12 ([Schema validation](https://python-jsonschema.readthedocs.io/en/stable/validate/)).
- **Trap:** "If no $schema property is found, the default validator class is the latest released draft", which is 2020-12, not draft-07 like Ajv. Python code must pick `Draft7Validator` explicitly. (For today's files the two drafts would agree, but drift is likely once someone adds a keyword whose meaning changed, such as `items` with an array.)
- Format checks are off by default in both libraries ("By default, as per the specification, no validation is enforced"), so they agree there too.
- Cross-file `$ref` by URN works through the `referencing` library: build a `Registry` with each `$id`'d schema as a `DRAFT7` resource, and pass `registry=` to the validator ([Referencing](https://python-jsonschema.readthedocs.io/en/stable/referencing/)).

### Tried

About 20 lines of Python: load every file, `Draft7Validator.check_schema` each one, register the five `$id`s, validate. Results:

- All 15 definitions are valid draft-07.
- A Task whose `command` comes from `urn:atlas:command` and whose `state` comes from `urn:atlas:task-state-report#/properties/state` validates, so cross-file refs resolve.
- `if`/`then` works: a `failed` Task without `reason` fails, with `reason` passes. `oneOf` works: `move-to` without coordinates fails.

### Typing note

- pyright type-checks `jsonschema` out of the box (it bundles typeshed's third-party stubs). It flagged passing `object` as the instance, which wants a JSON-like type. That is a real, useful finding, not noise.
- mypy needs `types-jsonschema` installed as a dev dependency, or it errors with `import-untyped`.

### Alternatives

- `fastjsonschema`: compiles schemas to Python for speed. Simulated Assets send few records, so speed does not matter here; `jsonschema` is the reference implementation and has the best `$ref` handling. Not recommended.
- Generating Python types from the definitions (for example with `datamodel-code-generator`) is possible later. It would be a second view of Protocol to keep in sync, so leave it out until a Scenario author asks for it.

**Proposed:** one small module in `simulations/` that validates outgoing and incoming records with `Draft7Validator` plus a `Registry`, read straight from `protocol/definitions/`. No copy of the definitions, no generated code. A test in `simulations/` checks every definition loads, so a Protocol change that breaks Python fails `npm run check`.

## 4. Running Python checks in `npm run check` and CI

### Today

- `npm run check` is one chained command in root `package.json`: `tsc --noEmit && eslint . && node scripts/check-text.mjs && node --test ...`.
- `.github/workflows/check.yml` has one job: checkout, `setup-node` with npm cache, `npm ci`, a step that fails if Docker is missing, then `npm run check`.
- The Compose test skips locally when Docker is unavailable, and CI turns that into a hard requirement with a separate step. This is the pattern to copy.
- `scripts/check-text.mjs` already scans every tracked file, so Python files get the em dash and email checks for free.

### Tools

| Check | Tool | Tried (6 small files) | Notes |
| --- | --- | --- | --- |
| Lint | `ruff check` | 0.03 s | Rust binary, one dev dependency. |
| Format | `ruff format --check` | 0.03 s | Replaces black. Optional; the TS side has no formatter check. |
| Types | `pyright` | 1.3 s | See below. Strict mode available (`typeCheckingMode`). |
| Types (alt) | `mypy --strict` | 1.0 s | Needs stub packages such as `types-jsonschema`. |
| Tests | `pytest` 9.2.0 + `pytest-asyncio` | 2.3 s first run, 0.5 s after | |

**pyright vs mypy:** pyright is itself an npm package (`pyright` 1.1.414, `node >=14`) ([Pyright installation](https://github.com/microsoft/pyright/blob/main/docs/installation.md)). The PyPI `pyright` package is a community wrapper that uses Node from `PATH`, or downloads Node and the npm package at first run ([pyright-python](https://github.com/RobertCraigie/pyright-python)). Two ways to install it here:

- As a dev dependency in `simulations/pyproject.toml` (uses the repo's Node, since Node 24 is already required). Keeps every Python tool in one lockfile. **Proposed.**
- As a root npm devDependency, pinned in `package-lock.json`. Then pass `--pythonpath simulations/.venv/bin/python` so it finds the uv environment. Works, but splits Python tooling across two lockfiles.

mypy works too, but pyright matches the strict-typing stance of the TS side with less setup (bundled stubs) and is what VS Code's Pylance runs.

### Option A: one script inside `npm run check` (proposed)

Add `scripts/check-python.mjs` and append `&& node scripts/check-python.mjs` to `check`. It runs, from the repo root:

```
uv run --project simulations --locked ruff check
uv run --project simulations --locked ruff format --check
uv run --project simulations --locked pyright
uv run --project simulations --locked pytest
```

- If `uv` is not on `PATH`, it prints a skip line and exits 0, like the Compose test.
- CI adds `astral-sh/setup-uv` (pinned uv version, `enable-cache: true`) and a "Verify uv is available" step, mirroring the Docker step, so CI never skips.
- **CI cost:** setup-uv plus a cached `uv sync` is a few seconds; with a cold cache, about 3 s for the download and sync seen locally plus network. The checks themselves add about 3 to 5 s at today's size. One job, so no second checkout or `npm ci`.
- **Local cost:** TS-only contributors install nothing. Python contributors install uv once; uv fetches Python and every tool on the first run.
- **Downside:** in CI the Python checks run after the TS checks, so a Python failure appears a little later.

### Option B: a separate `python` job in `check.yml`

- A parallel job: checkout, setup-uv, `uv run ...` for each check. `npm run check` calls the same script.
- **Upside:** Python and TS failures show as separate checks and run in parallel.
- **Cost:** a second runner and checkout (about 10 to 20 s of runner time, not wall time). Two required checks to keep in branch protection. The Scenario end-to-end tests (D100) need Node, Core and the gateway anyway, so this job would soon need `setup-node` and `npm ci` too, which removes most of its advantage.

### Option C: Python tools installed outside uv

- For example `pipx install ruff`, system Python, a separate `requirements-dev.txt`.
- No lockfile for tools, versions drift between machines and CI. Not recommended.

### Open questions for the owner

- Pin Python 3.14, or wait and start on 3.15?
- Option A (one job, skip locally without uv) or Option B (separate CI job)?
- Should a missing uv locally skip silently, as Docker does, or fail `npm run check`?
- Formatter check (`ruff format --check`) on, given TS has no formatter check?
- Snapshot tests for the Simulator TUI: skip for now, as proposed above?

## Sources

- uv: [installation](https://docs.astral.sh/uv/getting-started/installation/), [Python versions](https://docs.astral.sh/uv/concepts/python-versions/), [syncing and locking](https://docs.astral.sh/uv/concepts/projects/sync/), [GitHub Actions](https://docs.astral.sh/uv/guides/integration/github/)
- Textual: [testing guide](https://textual.textualize.io/guide/testing/), [PyPI](https://pypi.org/project/textual/)
- pytest-textual-snapshot and syrupy metadata: [PyPI](https://pypi.org/project/pytest-textual-snapshot/), [syrupy 4.8.0](https://pypi.org/project/syrupy/4.8.0/)
- jsonschema: [schema validation](https://python-jsonschema.readthedocs.io/en/stable/validate/), [referencing](https://python-jsonschema.readthedocs.io/en/stable/referencing/)
- Ajv: [JSON Schema drafts](https://ajv.js.org/json-schema.html)
- Pyright: [installation](https://github.com/microsoft/pyright/blob/main/docs/installation.md), [configuration](https://github.com/microsoft/pyright/blob/main/docs/configuration.md), [command line](https://github.com/microsoft/pyright/blob/main/docs/command-line.md), [pyright-python](https://github.com/RobertCraigie/pyright-python)
- This repo: root `package.json`, `.github/workflows/check.yml`, `protocol/index.ts`, `protocol/definitions/`, `core/tui/lifecycle.test.ts`, `scripts/check-text.mjs`
