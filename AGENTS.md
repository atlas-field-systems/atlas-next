# Working on atlas-next

Atlas is civilian field-coordination software. One person in a field watches drones, rovers and sensors in one shared picture and sends them work.

Monorepo: `protocol/` (shared JSON records and their validator), `core/server/` (the
Core server), `core/tui/` (manages Core and Plugins in Docker), `scripts/` (CI
helpers), `docs/` (ADRs, the decision log and the [TUI guide](docs/tui.md)).
Server tests live beside each feature and share `core/server/testing/harness.ts`.
Protocol JSON records live under `protocol/definitions/`, grouped by area.
The spec is GitHub issue #1.

`npm run check` runs types, lint, the text check and tests. CI requires a
reachable Docker daemon and Compose v2. Local runs skip the Compose test
when either is unavailable. When reviewing a diff, apply `CODING_STANDARDS.md`.

[atlas-field-systems/atlas](https://github.com/atlas-field-systems/atlas) is a
reference for examples only. Nothing there is decided for atlas-next until the
owner confirms it here.

## Decisions

- Owner decisions on product and ownership are recorded the moment they are made:
  - Hard-to-reverse tradeoffs: an ADR in `docs/adr/`.
  - Terms: `GLOSSARY.md`.
  - Everything else, plus open questions: `docs/decision-log.md`.
- An agent may propose. Only the owner decides. Mark agent proposals as proposed.
- Prefer a small Protocol, easy to read and check, but not at any cost. Every Protocol change goes to the owner first.
- Base conclusions about intended use on the behavior and context described in the issue.
- Build for low bandwidth only in the edge layer: the Fieldlinks connecting a gateway to its Assets. The operational layer is IP (ADR-0018).

## Working rules

- When delegating implementation or review that uses project terms, include the relevant [glossary](GLOSSARY.md) entries and the ADR or decision that governs the task. For example, a Fieldlink brief should point to [ADR-0018](docs/adr/0018-only-the-edge-layer-is-built-for-low-bandwidth.md).

- Commit as `the-Drunken-coder` with `183743141+the-Drunken-coder@users.noreply.github.com`.
- Never put a personal name or email in any file, commit, or PR. Refer to "the owner".

## Reviewing and landing changes

- Review working changes against `HEAD`, including relevant untracked files. For a PR, review from its merge-base with the target branch. Ask when the intended scope is ambiguous.
- Give reviewers the relevant owner decisions made since the issue was written. Collect each assigned reviewer's final report before summarizing.
- Before an authorized merge, compare the commit reviewed by the required bot with the current PR head. If they differ, request a review of the current head and wait for it and the required checks. Pin the merge to the verified head when the merge tool supports it.
- Before reviewing a broad file move, check open PRs for overlapping edits and agree on a landing order where they overlap.

## Agent skills

### Issue tracker

Issues live in GitHub Issues on atlas-field-systems/atlas-next, via `gh`. See `docs/agents/issue-tracker.md`.

### Triage labels

The five canonical labels, unchanged (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one root `GLOSSARY.md` plus `docs/adr/`, both created lazily. See `docs/agents/domain.md`.
