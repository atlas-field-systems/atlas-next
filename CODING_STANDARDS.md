# Coding standards

Judgement calls a reviewer applies to a diff. Mechanical rules live in `npm run check` (types, lint, text check), so they are not repeated here.

## Names

- Name things with `GLOSSARY.md` terms (Asset, Task, Task queue, Wanted order, Fieldlink, ...). Each term lists words to avoid.
- A new domain concept gets a glossary entry in the same change.

## Truth and the event log

- Core logs every accepted record before changing its in-memory state, so a failed write leaves Core unchanged (ADR-0003).
- What an Asset or gateway reports is stored and logged exactly as sent. Views may filter or combine it; Core never rewrites a reported value or infers one the Asset did not send (ADR-0006, D20, D80).
- Task state only moves forward (D76).

## Protocol records

- A record Core stores or sends matches its Protocol definition exactly. Core-only state, such as the `cancelRequested` request flag, sits beside the record, never inside it.
- For Protocol change approval, follow `AGENTS.md`.

## Tests

- Prefer end-to-end tests as the primary way to test behavior. Use realistic scenarios of medium or high complexity for complex features. Cover cases beyond the simplest success path.
- Have each end-to-end test produce an artifact that records what ran, what happened, and how to reproduce the run.
- Use Playwright MCP to exercise real user flows in the browser.
- Prefer real dependencies whenever practical. Use Testcontainers to start real dependencies for integration tests.
- Test behavior through the Core API seam: start a real Core with `core/server/testing/harness.ts` and talk to it as fake gateways, Command Interfaces and Plugins over HTTPS and WebSocket.
- Test Protocol only through its validator.
- When you need to test a system in isolation, list all the ways it could fail before writing the implementation. Write unit tests before the code they exercise.
- Exercise public APIs and assert outcomes a user or client can observe. Avoid tests that depend on internal code structure, merely restate the implementation, or fail on behavior-preserving edits. Tests that read source text or mock away Core are a finding.
- The gateway's fake Core is allowed only for recovery, the write queue and Task sync (D405).
- Keep tests to setup, actions, and assertions. State expected results directly.
- Before fixing a bug, reproduce it in a failing behavior test. Add a regression test only if the existing behavior tests could pass while the bug still occurs.
- Run mutation tests to find gaps in assertions and property-based tests to find untested inputs and edge cases.
- For asynchronous assertions, identify the observable event that proves the claim and capture the state at that event. Ask “Could this test pass if the claimed event happened later?” The [simulator shutdown test](simulations/test_unexpected_disconnect.py) checks for completion while the gateway is still down, before reconnection can make a late completion look correct. To check that a write never appeared in an ordered stream, read through a known later event.

## Design

- Keep abstractions proportional: one caller rarely earns a wrapper, and duplicated logic in one change earns a shared helper.
- Once a change works, make the implementation as simple as the required behavior and invariants allow. Delete unreachable code, duplicated logic, and code whose work is already done elsewhere. Verify through the affected entry points that the reduced implementation preserves the working version's required behavior and invariants.
- A fallback path (offline, missing or failed data) gives the decided fallback for every input the normal path accepts. Check it against the owning decision, not only the inputs its tests use.
- Build for low bandwidth only in the edge layer (ADR-0018).
- Comments explain intent or non-obvious behavior, and change with the code.
