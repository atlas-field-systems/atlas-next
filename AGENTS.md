# atlas-next

Atlas is civilian field-coordination software. One person in a field watches drones, rovers and sensors in one shared picture and sends them work.

Use GitHub issue #1 as the spec. Ground intended behavior in the relevant issue. Use `atlas-field-systems/atlas` for examples only (ADR-0001).

Ridgeline (`@ridgeline/map`) is the owner's map library. When Atlas needs a map change, propose it as an issue on `the-Drunken-coder/Ridgeline` and link it from the Atlas issue or PR.

Run `npm run check`. CI requires Docker and Compose v2. The Compose test skips locally if either is unavailable. For server tests, use `core/server/testing/harness.ts`. For TUI work, see `docs/tui.md`. When a change affects what the Command Interface shows or how it responds, also run `npm run check:browser` (needs Chrome and uv).

Commit as `the-Drunken-coder` with `183743141+the-Drunken-coder@users.noreply.github.com`. Never include personal names or emails in files, commits, or PRs. Use "the owner".

## Decisions

- Only the owner decides product and ownership. Mark proposals as proposed.
- Record owner decisions immediately. Use `docs/adr/` for hard-to-reverse tradeoffs, `GLOSSARY.md` for terms, and `docs/decision-log.md` for other decisions and open questions.
- Get owner approval before any Protocol change. Prefer a small, readable, verifiable Protocol.
- Design for low bandwidth only on gateway-to-Asset Fieldlinks. The operational layer runs on IP (ADR-0018).
- When delegated implementation or review uses project terms, include the relevant glossary entries and governing ADR or decision.

## Reviews and merges

- Run at most two review rounds per change. Fix only findings that can happen in a real field operation.
- Apply `CODING_STANDARDS.md`. Review working changes against `HEAD`, including relevant untracked files. Review PRs from the target branch merge base. Ask if scope is unclear.
- Give reviewers relevant owner decisions since the issue was written. Collect every assigned reviewer's final report before summarizing.
- Before reviewing broad file moves, check open PRs for overlap and agree on landing order where needed.
- Before an authorized merge, request a fresh review if the required bot reviewed an older commit. Wait for that bot's review and for required checks to pass on the current head. Pin the merge to the verified head when supported.

## Skills

- Use `gh` for GitHub issues. Read `docs/agents/issue-tracker.md`.
- Triage labels are `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human` and `wontfix`.
- Before marking an issue `ready-for-agent` where clients could reasonably expect different API response shapes, confirm the shape with the owner and put one example response in the issue.
- For lifecycle ownership and transitions, see [Atlas state machines](docs/state-machines.md).
