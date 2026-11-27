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
- Any change under `protocol/` needs the owner's approval first (`AGENTS.md`).

## Tests

- Test behavior through the Core API seam: start a real Core with `core/server/testing/harness.ts` and talk to it as fake gateways, Command Interfaces and Plugins over HTTPS and WebSocket.
- Test Protocol only through its validator.
- A test asserts what a client can observe. Tests that read source text, mock away Core, or repeat the implementation are a finding.
- For asynchronous assertions, identify the observable event that proves the claim and capture the state at that event. Ask “Could this test pass if the claimed event happened later?” The [simulator shutdown test](simulations/test_unexpected_disconnect.py) checks for completion while the gateway is still down, before reconnection can make a late completion look correct. To check that a write never appeared in an ordered stream, read through a known later event.

## Design

- Keep abstractions proportional: one caller rarely earns a wrapper, and duplicated logic in one change earns a shared helper.
- Build for low bandwidth only in the tactical layer (ADR-0018).
- Comments explain intent or non-obvious behavior, and change with the code.
